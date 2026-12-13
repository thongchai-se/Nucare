import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Prisma, Role } from "@prisma/client";
import { deleteAccountProfileFiles } from "./account-profile-storage";
import { reviewStudentErasure } from "./student-erasure";
import { uploadOwnerKey } from "./upload-storage";

const reviewer = { actorUserId: "admin-fixture", ipAddress: null };
const id = "student-fixture";

test("approval removes student links and PII, preserves audit actions, and queues hashed profile cleanup", async () => {
  const { tx, events } = mockErasure();
  const key = uploadOwnerKey(id);
  assert.deepEqual(await reviewStudentErasure(tx, "request-fixture", { status: "APPROVED" }, reviewer), {
    outcome: "reviewed", profileCleanupKey: key,
  });
  assert.deepEqual(events.map(([name]) => name), [
    "lock", "decision", "audit-redact", "audit-redact", "traffic-redact", "traffic-redact", "alerts", "evaluations",
    "cookies", "erase-request-identity", "delete-account", "audit-decision",
  ]);
  const [, decision] = events[1];
  assert.equal(decision.data.profileCleanupKey, key);
  assert.deepEqual(events[2][1].data, { actorUserId: null, entityId: null, ipAddress: null, description: "subject_erased" });
  assert.deepEqual(events[3][1].where.OR, [
    { entityId: { in: [id, "student-number"] } },
    { description: { contains: id } },
    { description: { contains: "studentId=student-number" } },
    { entityId: { equals: "student@example.invalid", mode: "insensitive" } },
    { description: { contains: "student@example.invalid", mode: "insensitive" } },
  ]);
  assert.equal(events[3][1].data.ipAddress, null);
  assert.deepEqual(events[4][1].where, { actorUserId: id });
  assert.deepEqual(events[4][1].data, { actorUserId: null, ipAddress: null, userAgent: null, path: "/subject-erased" });
  assert.deepEqual(events[5][1].where.OR, [
    { path: { contains: id, mode: "insensitive" } },
    { path: { contains: "student-number", mode: "insensitive" } },
    { path: { contains: "student@example.invalid", mode: "insensitive" } },
    { path: { contains: "student\\%40example.invalid", mode: "insensitive" } },
  ]);
  assert.deepEqual(events[5][1].data, { path: "/subject-erased" });
  assert.deepEqual(events[9][1].data, { studentId: null, reason: null, reviewReason: null });
  assert.deepEqual(events[10][1].where, { id });
  assert.equal(events[11][1].data.description, "outcome=APPROVED");
  assert.equal(events[11][1].data.actorUserId, reviewer.actorUserId);
});

test("rejecting preserves the account and approval refuses staff roles or stale decisions", async () => {
  const rejected = mockErasure();
  await reviewStudentErasure(rejected.tx, "request-fixture", { status: "REJECTED", reason: "fixture reason" }, reviewer);
  assert.deepEqual(rejected.events.map(([event]) => event), ["lock", "decision", "audit-decision"]);
  assert.equal(rejected.events[1][1].data.reviewReason, "fixture reason");
  assert.equal(rejected.events[2][1].data.description, "outcome=REJECTED");

  const staff = mockErasure({ additionalRoles: [Role.ADMIN] });
  assert.deepEqual(await reviewStudentErasure(staff.tx, "request-fixture", { status: "APPROVED" }, reviewer), { outcome: "ineligible" });
  assert.deepEqual(staff.events.map(([event]) => event), ["lock"]);

  const conflict = mockErasure({ count: 0 });
  assert.deepEqual(await reviewStudentErasure(conflict.tx, "request-fixture", { status: "APPROVED" }, reviewer), { outcome: "conflict" });
  assert.deepEqual(conflict.events.map(([event]) => event), ["lock", "decision"]);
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

type LoggedOptions = {
  data: Record<string, unknown>;
  where: { id?: string; OR: { entityId: string }[] };
};
function mockErasure({ additionalRoles = [], count = 1 }: { additionalRoles?: Role[]; count?: number } = {}) {
  const events: [string, LoggedOptions][] = [];
  const operation = (event: string, result?: unknown) => async (args: LoggedOptions) => {
    events.push([event, args]);
    return result;
  };
  const tx = {
    $queryRaw: operation("lock"),
    user: {
      findUnique: async () => ({ id, role: Role.STUDENT, additionalRoles, employeeId: null, studentId: "student-number", email: "student@example.invalid" }),
      delete: operation("delete-account"),
    },
    erasureRequest: {
      findUnique: async () => ({ studentId: id, status: "PENDING" }),
      updateMany: async (args: LoggedOptions) => {
        events.push([args.where.id ? "decision" : "erase-request-identity", args]);
        return { count };
      },
    },
    auditLog: { updateMany: operation("audit-redact"), create: operation("audit-decision") },
    trafficLog: { updateMany: operation("traffic-redact") },
    alert: { deleteMany: operation("alerts") },
    serviceEvaluationResponse: { deleteMany: operation("evaluations") },
    consentRecord: { findMany: async () => [{ anonymousId: "cookie-fixture" }], deleteMany: operation("cookies") },
  } as unknown as Prisma.TransactionClient;
  return { tx, events };
}
