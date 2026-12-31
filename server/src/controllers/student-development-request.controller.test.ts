import assert from "node:assert/strict";
import { test } from "node:test";
import { HEALTH_DATA_CONSENT_VERSION } from "../lib/health-data-consent";
import { callHandler } from "../test-support/fake-http";
import { useFakePrisma } from "../test-support/fake-prisma";
import { getDevelopmentRequest, submitDevelopmentRequest, withdrawDevelopmentRequest } from "./student-development-request.controller";

const student = { role: "STUDENT" as const, userId: "student" };
const body = { preferredChannel: "ONLINE" };

function setup(t: Parameters<typeof useFakePrisma>[0], options: { granted?: boolean; open?: boolean } = {}) {
  const audits: string[] = [];
  const row = { id: "r", status: "PENDING", createdAt: new Date(0), studentRequestChannel: "ONLINE", acceptedBy: null };
  useFakePrisma(t, {
    healthDataConsent: { findFirst: async () => ({ version: HEALTH_DATA_CONSENT_VERSION, granted: options.granted ?? true, createdAt: new Date() }) },
    user: { findUniqueOrThrow: async () => ({ id: "student", name: "นักศึกษา ตัวอย่าง" }), findMany: async () => [] },
    studentAdvisorAssignment: { findFirst: async () => null },
    caseReferral: {
      findFirst: async ({ where }) => { assert.equal(where.studentId, "student"); return options.open && where.sourceType ? row : null; },
      create: async () => row,
      updateMany: async ({ where }) => ({ count: where.id === "r" ? 1 : 0 }),
    },
    alert: { createMany: async () => ({ count: 0 }), updateMany: async () => ({ count: 0 }) },
    auditLog: { create: async ({ data }) => { audits.push(data.action); return data; } },
  });
  return audits;
}

test("ส่ง ดู และยกเลิกคำขอของตนเอง", async (t) => {
  const audits = setup(t);
  assert.equal((await callHandler(getDevelopmentRequest, student)).body.request, null);
  const sent = await callHandler(submitDevelopmentRequest, { ...student, body });
  assert.deepEqual([sent.status, sent.body.request.canCancel], [201, true]);
  assert.equal((await callHandler(withdrawDevelopmentRequest, { ...student, params: { id: "r" } })).status, 200);
  assert.equal((await callHandler(withdrawDevelopmentRequest, { ...student, params: { id: "other" } })).status, 404);
  assert.deepEqual(audits, ["student.development-request.create", "student.development-request.cancel"]);
});

test("ช่องทางผิด คำขอซ้ำ และยังไม่ยินยอม ไม่ถูกบันทึก", async (t) => {
  assert.equal((await callHandler(submitDevelopmentRequest, { ...student, body: { preferredChannel: "FAX" } })).status, 400);
  assert.equal((await callHandler(withdrawDevelopmentRequest, student)).status, 400);
  const repeated = setup(t, { open: true });
  assert.equal((await callHandler(submitDevelopmentRequest, { ...student, body })).status, 409);
  const denied = setup(t, { granted: false });
  const answer = await callHandler(submitDevelopmentRequest, { ...student, body });
  assert.deepEqual([answer.status, answer.body.code], [403, "HEALTH_DATA_CONSENT_REQUIRED"]);
  assert.deepEqual([...repeated, ...denied], []);
});
