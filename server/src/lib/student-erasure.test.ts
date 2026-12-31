import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import { deleteAccountProfileFiles } from "./account-profile-storage";
import { finishErasureProfileCleanup, purgeExpiredStudentAccounts } from "./student-erasure";
import { uploadOwnerKey } from "./upload-storage";

const cutoff = new Date("2024-12-18T00:00:00.000Z");
const id = "student-fixture";

test("expired account deletion removes student links and PII, keeps an anonymous record, and clears the cleanup queue", async () => {
  const { db, events } = mockPurge();
  const key = uploadOwnerKey(id);
  assert.equal(await purgeExpiredStudentAccounts(db, cutoff), 1);
  assert.deepEqual(events.map(([name]) => name), [
    "lock", "recheck", "record", "audit-redact", "audit-redact", "traffic-redact", "traffic-redact", "alerts", "evaluations",
    "cookies", "erase-request-identity", "delete-account", "audit", "cleanup-done", "audit",
  ]);
  const find = (name: string) => events.filter(([event]) => event === name).map(([, args]) => args);
  assert.equal(find("recheck")[0].where.id, id);
  assert.deepEqual(find("recheck")[0].where.deactivatedAt, { lte: cutoff });
  assert.equal(find("record")[0].data.profileCleanupKey, key);
  assert.equal(find("record")[0].data.studentId, undefined);
  const [ownAudit, relatedAudit] = find("audit-redact");
  assert.deepEqual(ownAudit.data, { actorUserId: null, entityId: null, ipAddress: null, description: "subject_erased" });
  assert.deepEqual(relatedAudit.where.OR, [
    { entityId: { in: [id, "student-number"] } },
    { description: { contains: id } },
    { description: { contains: "studentId=student-number" } },
    { entityId: { equals: "student@example.invalid", mode: "insensitive" } },
    { description: { contains: "student@example.invalid", mode: "insensitive" } },
  ]);
  const [ownTraffic, relatedTraffic] = find("traffic-redact");
  assert.deepEqual(ownTraffic.data, { actorUserId: null, ipAddress: null, userAgent: null, path: "/subject-erased" });
  assert.deepEqual(relatedTraffic.where.OR, [
    { path: { contains: id, mode: "insensitive" } },
    { path: { contains: "student-number", mode: "insensitive" } },
    { path: { contains: "student@example.invalid", mode: "insensitive" } },
    { path: { contains: "student\\%40example.invalid", mode: "insensitive" } },
  ]);
  assert.deepEqual(find("delete-account")[0].where, { id });
  assert.deepEqual(find("cleanup-done")[0].data, { profileCleanupKey: null });
});

test("accounts reopened before the lock are kept and one failure does not stop the next account", async () => {
  const reopened = mockPurge({ eligible: () => false });
  assert.equal(await purgeExpiredStudentAccounts(reopened.db, cutoff), 0);
  assert.deepEqual(reopened.events.map(([name]) => name), ["lock", "recheck"]);

  const failing = mockPurge({ ids: ["broken-fixture", id], eligible: (studentId) => {
    if (studentId === "broken-fixture") throw new Error("fixture failure");
    return true;
  } });
  assert.equal(await purgeExpiredStudentAccounts(failing.db, cutoff), 1);
  assert.deepEqual(failing.events.filter(([name]) => name === "delete-account").map(([, args]) => args.where), [{ id }]);
});

test("profile cleanup deletes all owner revisions and refuses paths outside the owner directory", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "nucare-erasure-unit-"));
  const previousRoot = process.env.UPLOADS_DIR;
  process.env.UPLOADS_DIR = root;
  try {
    const key = uploadOwnerKey(id);
    const out = path.join(root, "profiles", key);
    const next = path.join(root, "profiles", uploadOwnerKey("other-fixture"));
    await mkdir(out, { recursive: true });
    await mkdir(next, { recursive: true });
    await writeFile(path.join(out, "profile.json"), "{}");
    await writeFile(path.join(next, "profile.json"), "{}");
    await assert.rejects(deleteAccountProfileFiles("../profiles"), /Invalid profile owner key/);
    await deleteAccountProfileFiles(key);
    await deleteAccountProfileFiles(key);
    await assert.rejects(readFile(path.join(out, "profile.json")), { code: "ENOENT" });
    assert.equal(await readFile(path.join(next, "profile.json"), "utf8"), "{}");
  } finally {
    if (previousRoot === undefined) delete process.env.UPLOADS_DIR;
    else process.env.UPLOADS_DIR = previousRoot;
    await rm(root, { recursive: true, force: true });
  }
});

type LoggedOptions = { data: Record<string, unknown>; where: Record<string, unknown> };
function mockPurge({ ids = [id], eligible = () => true }: { ids?: string[]; eligible?: (studentId: string) => boolean } = {}) {
  const events: [string, LoggedOptions][] = [];
  const operation = (event: string, result?: unknown) => async (args: LoggedOptions) => {
    events.push([event, args]);
    return result;
  };
  let pages = 0;
  const tx = {
    $queryRaw: operation("lock"),
    user: {
      findFirst: async (args: LoggedOptions) => {
        events.push(["recheck", args]);
        const studentId = args.where.id as string;
        return eligible(studentId) ? { id: studentId, studentId: "student-number", email: "student@example.invalid" } : null;
      },
      delete: operation("delete-account"),
    },
    erasureRequest: {
      create: operation("record", { id: "record-fixture" }),
      updateMany: async (args: LoggedOptions) => {
        events.push([args.where.id ? "cleanup-done" : "erase-request-identity", args]);
        return { count: 1 };
      },
    },
    auditLog: { updateMany: operation("audit-redact"), create: operation("audit") },
    trafficLog: { updateMany: operation("traffic-redact") },
    alert: { deleteMany: operation("alerts") },
    serviceEvaluationResponse: { deleteMany: operation("evaluations") },
    consentRecord: { findMany: async () => [{ anonymousId: "cookie-fixture" }], deleteMany: operation("cookies") },
  };
  const db = {
    user: { findMany: async () => pages++ ? [] : ids.map((studentId) => ({ id: studentId })) },
    $transaction: (run: (client: typeof tx) => unknown) => run(tx),
  } as unknown as Pick<PrismaClient, "user" | "$transaction">;
  return { db, events };
}

test("finishErasureProfileCleanup ล้างคิวพร้อม audit และคงคิวไว้เมื่อ key ผิดรูป", async () => {
  const writes: string[] = [];
  let transactions = 0;
  const db = {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      transactions += 1;
      return work({
        erasureRequest: { updateMany: async () => ({ count: 1 }) },
        auditLog: { create: async ({ data }: { data: { action: string } }) => { writes.push(data.action); } },
      });
    },
  } as unknown as PrismaClient;
  assert.equal(await finishErasureProfileCleanup(db, "request-1", uploadOwnerKey("erased-fixture")), true);
  assert.deepEqual(writes, ["system.erasure.profile-cleanup"]);
  assert.equal(await finishErasureProfileCleanup(db, "request-1", "../outside"), false);
  assert.equal(transactions, 1);
});
