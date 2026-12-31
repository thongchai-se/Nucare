import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Prisma } from "@prisma/client";
import { fakeDb } from "../test-support/fake-prisma";
import { DuplicateAccountError, reviewAccessRequest, type AccessDecision } from "./access-request";

const reviewer = { actorUserId: "admin", ipAddress: null };
const request = { id: "req", ssoIssuer: "issuer", ssoSubject: "subject", email: "person@example.invalid", employeeId: null };
const studentDecision: AccessDecision = { status: "APPROVED", role: "STUDENT", name: "นักศึกษา ตัวอย่าง", studentId: "123456789-0", studyYear: 1, section: "1" };

function setup(options: { found?: object | null; claimed?: number; duplicates?: number } = {}) {
  const claims: any[] = [];
  const users: any[] = [];
  const audits: any[] = [];
  let matched: any;
  const tx = fakeDb<Prisma.TransactionClient>({
    accessRequest: {
      findUnique: async () => options.found === undefined ? request : options.found,
      updateMany: async (args) => { claims.push(args); return { count: options.claimed ?? 1 }; },
    },
    user: {
      count: async (args) => { matched = args.where.OR; return options.duplicates ?? 0; },
      findMany: async () => [{ employeeId: "ADV001" }, { employeeId: "อื่น" }],
      create: async ({ data }) => { users.push(data); return { id: "new" }; },
    },
    auditLog: { create: async ({ data }) => { audits.push(data); return {}; } },
  });
  const review = (decision: AccessDecision) => reviewAccessRequest(tx, "req", decision, "hash", reviewer);
  return { review, claims, users, audits, matched: () => matched };
}

describe("review access request", () => {
  it("AQ-01 อนุมัตินักศึกษาสร้างบัญชีผูกกับบัญชีเดิมและต้องเปลี่ยนรหัสผ่าน", async () => {
    const state = setup();
    assert.deepEqual(await state.review(studentDecision), { outcome: "reviewed", email: request.email });
    assert.deepEqual(state.claims[0].where.status, { not: "APPROVED" });
    assert.ok(state.matched().some((m: any) => m.studentId?.in.includes("1234567890")));
    const [user] = state.users;
    assert.deepEqual([user.role, user.ssoSubject, user.password, user.mustChangePassword], ["STUDENT", "subject", "hash", true]);
    assert.ok(!("employeeId" in user));
    assert.equal(state.audits[0].action, "admin.access-request.approve");
  });

  it("AQ-02 อนุมัติบุคลากรที่ไม่มีรหัสจะออกรหัสถัดไปของบทบาท", async () => {
    const state = setup();
    await state.review({ status: "APPROVED", role: "ADVISOR", name: "อาจารย์ ตัวอย่าง" });
    assert.equal(state.users[0].employeeId, "ADV002");
    assert.ok(!("studentId" in state.users[0]));
  });

  it("AQ-03 ปฏิเสธคำขอได้เฉพาะที่ยังรอ และไม่สร้างบัญชี", async () => {
    const state = setup();
    await state.review({ status: "REJECTED", reason: "ไม่ใช่บุคลากร" });
    assert.equal(state.claims[0].where.status, "PENDING");
    assert.equal(state.claims[0].data.reviewReason, "ไม่ใช่บุคลากร");
    assert.equal(state.users.length, 0);
    assert.equal(state.audits[0].action, "admin.access-request.reject");
  });

  it("AQ-04 ไม่พบ ตัดสินซ้ำ หรือมีบัญชีอยู่แล้ว จะไม่สร้างบัญชี", async () => {
    assert.deepEqual(await setup({ found: null }).review(studentDecision), { outcome: "not-found" });
    const decided = setup({ claimed: 0 });
    assert.deepEqual(await decided.review(studentDecision), { outcome: "conflict" });
    const duplicate = setup({ duplicates: 1 });
    await assert.rejects(duplicate.review(studentDecision), DuplicateAccountError);
    for (const state of [decided, duplicate]) assert.deepEqual([state.users.length, state.audits.length], [0, 0]);
  });
});
