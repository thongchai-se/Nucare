import assert from "node:assert/strict";
import { test } from "node:test";
import { Role, type Prisma } from "@prisma/client";
import { privacyRequestInput, privacyReviewInput, reviewPrivacyRequest, submitPrivacyRequest } from "./student-privacy-request";
import { uploadOwnerKey } from "./upload-storage";

const id = "student-fixture";
const reviewer = { actorUserId: "admin-fixture", ipAddress: null };
const student = { actorUserId: id, ipAddress: null };

test("the request schema refuses unknown kinds, blank or oversized text and extra fields", () => {
  assert.equal(privacyRequestInput.safeParse({ kind: "correction", reason: "ชื่อสะกดผิด" }).success, true);
  for (const bad of [
    { kind: "export", reason: "x" }, { kind: "erasure", reason: "   " }, { kind: "erasure", reason: "x".repeat(501) },
    { kind: "erasure", reason: "x", studentId: "someone-else" },
  ]) assert.equal(privacyRequestInput.safeParse(bad).success, false);
  assert.equal(privacyReviewInput.safeParse({ status: "REJECTED" }).success, false);
  assert.equal(privacyReviewInput.safeParse({ status: "APPROVED", reason: "x" }).success, false);
});

test("submitting locks the account, allows one pending request per kind and never logs the text", async () => {
  for (const kind of ["correction", "erasure"] as const) {
    const created = fixture();
    const result = await submitPrivacyRequest(created.tx, kind, "ข้อความส่วนตัว", student);
    assert.equal(result.outcome, "created");
    assert.deepEqual(created.names(), ["lock", `create:${kind}`, "audit"]);
    assert.doesNotMatch(JSON.stringify(created.args("audit")), /ข้อความส่วนตัว/);

    const duplicate = fixture({ pending: 1 });
    assert.equal((await submitPrivacyRequest(duplicate.tx, kind, "x", student)).outcome, "conflict");
    assert.deepEqual(duplicate.names(), ["lock"]);
  }
});

test("staff accounts cannot ask for whole-account deletion but may still ask for a correction", async () => {
  assert.equal((await submitPrivacyRequest(fixture({ additionalRoles: [Role.ADMIN] }).tx, "erasure", "x", student)).outcome, "ineligible");
  assert.equal((await submitPrivacyRequest(fixture({ additionalRoles: [Role.ADMIN] }).tx, "correction", "x", student)).outcome, "created");
});

test("approving a deletion erases the account and queues the profile files", async () => {
  const { tx, names } = fixture();
  const result = await reviewPrivacyRequest(tx, "erasure", "request", { status: "APPROVED" }, reviewer);
  assert.ok(result.outcome === "reviewed");
  assert.equal(result.profileCleanupKey, uploadOwnerKey(id));
  assert.ok(names().includes("delete-account"));
});

test("a deletion is refused while care is still open, for staff accounts, for yourself and when already decided", async () => {
  const approve = (input: Parameters<typeof fixture>[0], actor = reviewer) => {
    const mock = fixture(input);
    return reviewPrivacyRequest(mock.tx, "erasure", "request", { status: "APPROVED" }, actor)
      .then(({ outcome }) => ({ outcome, deleted: mock.names().includes("delete-account") }));
  };
  assert.deepEqual(await approve({ openCare: true }), { outcome: "open-care", deleted: false });
  assert.deepEqual(await approve({ additionalRoles: [Role.ADVISOR] }), { outcome: "ineligible", deleted: false });
  assert.deepEqual(await approve({}, student), { outcome: "ineligible", deleted: false });
  assert.deepEqual(await approve({ status: "APPROVED" }), { outcome: "conflict", deleted: false });
  assert.deepEqual(await approve({ changed: 0 }), { outcome: "conflict", deleted: false });
});

test("rejecting or completing a correction keeps the account", async () => {
  const rejected = fixture({ openCare: true });
  await reviewPrivacyRequest(rejected.tx, "erasure", "request", { status: "REJECTED", reason: "มีเคสค้าง" }, reviewer);
  assert.deepEqual(rejected.names(), ["lock", "decide:erasure", "audit"]);

  const completed = fixture({ openCare: true });
  const result = await reviewPrivacyRequest(completed.tx, "correction", "request", { status: "APPROVED" }, reviewer);
  assert.equal(result.outcome, "reviewed");
  assert.deepEqual(completed.names(), ["lock", "decide:correction", "audit"]);
});

function fixture({ additionalRoles = [], pending = 0, status = "PENDING", openCare = false, changed = 1 }: {
  additionalRoles?: Role[]; pending?: number; status?: string; openCare?: boolean; changed?: number;
} = {}) {
  const events: [string, unknown][] = [];
  const log = (name: string, result?: unknown) => async (args: unknown) => { events.push([name, args]); return result; };
  const requests = (kind: string) => ({
    count: async () => pending,
    create: log(`create:${kind}`, { id: "request" }),
    findUnique: async () => ({ studentId: id, status }),
    updateMany: async (args: { where: { id?: string } }) => {
      if (args.where.id) events.push([`decide:${kind}`, args]);
      return { count: changed };
    },
  });
  const tx = {
    $queryRaw: log("lock"),
    user: {
      findUnique: async () => ({ id, role: Role.STUDENT, additionalRoles, employeeId: null, studentId: null, email: null }),
      count: async () => openCare ? 0 : 1,
      delete: log("delete-account"),
    },
    erasureRequest: requests("erasure"),
    dataCorrectionRequest: requests("correction"),
    auditLog: { updateMany: async () => undefined, create: log("audit") },
    trafficLog: { updateMany: async () => undefined },
    alert: { deleteMany: async () => undefined },
    serviceEvaluationResponse: { deleteMany: async () => undefined },
    consentRecord: { findMany: async () => [], deleteMany: async () => undefined },
  } as unknown as Prisma.TransactionClient;
  return { tx, names: () => events.map(([name]) => name), args: (name: string) => events.filter(([event]) => event === name).map(([, args]) => args) };
}
