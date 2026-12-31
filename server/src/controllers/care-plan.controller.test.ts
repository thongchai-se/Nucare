import assert from "node:assert/strict";
import { test } from "node:test";
import { callHandler } from "../test-support/fake-http";
import { useFakePrisma } from "../test-support/fake-prisma";
import { makeCarePlanHandlers } from "./care-plan.controller";

const { read, save, updateStep } = makeCarePlanHandlers("COUNSELING_CENTER");
const plan = { goal: "เป้าหมาย", steps: [{ title: "ขั้นแรก", owner: "CARER", dueAt: null }] };
const as = (userId: string, extra: object = {}) => ({ role: "MENTAL_HEALTH" as const, userId, params: { referralId: "case", stepId: "step" }, ...extra });

function setup(t: Parameters<typeof useFakePrisma>[0], existing: object[] = []) {
  const audits: string[] = [];
  useFakePrisma(t, {
    caseReferral: {
      findFirst: async ({ where }) => where.acceptedByUserId === "owner" && where.target === "COUNSELING_CENTER" ? { id: "case", carePlanGoal: null, carePlanSteps: [] } : null,
      update: async () => ({}),
    },
    carePlanStep: { findMany: async () => existing, create: async () => ({}), updateMany: async () => ({ count: 1 }) },
    auditLog: { create: async ({ data }) => { audits.push(data.action); return data; } },
  });
  return audits;
}

test("เฉพาะผู้ดูแลเคสอ่านและบันทึกแผนได้ พร้อมเก็บประวัติ", async (t) => {
  const audits = setup(t);
  const seen = await callHandler(read, as("owner"));
  assert.deepEqual([seen.body, seen.headers["cache-control"]], [{ goal: null, steps: [] }, "private, no-store"]);
  assert.equal((await callHandler(read, as("other"))).status, 404);
  assert.equal((await callHandler(save, as("owner", { body: plan }))).status, 200);
  assert.equal((await callHandler(updateStep, as("owner", { body: { done: true } }))).status, 200);
  assert.equal((await callHandler(save, as("other", { body: plan }))).status, 409);
  assert.equal((await callHandler(updateStep, as("other", { body: { done: true } }))).status, 409);
  assert.deepEqual(audits, ["care-plan.save", "care-plan.step"]);
});

test("แผนว่าง กำหนดย้อนหลัง และแผนที่ถูกแก้จากที่อื่นถูกปฏิเสธพร้อมเหตุผล", async (t) => {
  const audits = setup(t);
  const step = plan.steps[0];
  assert.equal((await callHandler(save, as("owner", { body: { goal: "x", steps: [] } }))).status, 400);
  assert.match((await callHandler(save, as("owner", { body: { ...plan, steps: [{ ...step, dueAt: "2020-01-01" }] } }))).body.message, /ไม่ก่อนวันนี้/);
  assert.match((await callHandler(save, as("owner", { body: { ...plan, steps: [{ ...step, id: "gone" }] } }))).body.message, /แก้จากหน้าอื่น/);
  assert.equal((await callHandler(updateStep, as("owner", { body: {} }))).status, 400);
  assert.equal((await callHandler(read, as("owner", { params: {} }))).status, 400);
  assert.deepEqual(audits, []);
});
