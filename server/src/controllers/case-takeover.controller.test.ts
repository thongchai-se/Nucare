import assert from "node:assert/strict";
import { test } from "node:test";
import { logger } from "../lib/logger";
import { callHandler } from "../test-support/fake-http";
import { useFakePrisma } from "../test-support/fake-prisma";
import { takeOverCounselingCase } from "./case-takeover.controller";

const person = (id: string) => ({ id, email: `${id}@example.invalid`, isActive: true });
const row = {
  id: "case", studentId: "student", status: "ACCEPTED", advisorId: "advisor", acceptedByUserId: "old", openedToTeamAt: null,
  hospitalReferredAt: null, closedReason: null, student: { ...person("student"), name: "นักศึกษา ตัวอย่าง" }, advisor: person("advisor"), acceptedBy: person("old"),
};
const request = { role: "MENTAL_HEALTH" as const, userId: "new", params: { referralId: "case" }, body: { currentOwnerId: "old" } };

function setup(t: Parameters<typeof useFakePrisma>[0], referral: object | null) {
  const seen = { owner: [] as any[], moved: [] as any[], alerts: [] as any[], audits: [] as any[] };
  useFakePrisma(t, {
    caseReferral: { findFirst: async () => referral, update: async ({ data }) => { seen.owner.push(data); return {}; } },
    mentalHealthAppointment: { updateMany: async ({ data }) => { seen.moved.push(data); return { count: 1 }; } },
    mentalHealthScheduleOffer: { updateMany: async () => ({ count: 0 }) },
    alert: { createMany: async ({ data }) => { seen.alerts.push(...data); return { count: data.length }; } },
    auditLog: { create: async ({ data }) => { seen.audits.push(data); return data; } },
  });
  return seen;
}

test("รับช่วงเคส ยกเลิกนัดเดิม และแจ้งผู้ดูแลเดิม ที่ปรึกษา และนักศึกษา", async (t) => {
  const seen = setup(t, row);
  const result = await callHandler(takeOverCounselingCase, request);
  assert.deepEqual([result.status, result.body.stage], [200, "CARE"]);
  assert.deepEqual(seen.owner, [{ acceptedByUserId: "new" }]);
  assert.equal(seen.moved[0].status, "CANCELLED");
  assert.deepEqual(seen.moved[1], { mentalHealthUserId: "new", referralId: "case" });
  assert.deepEqual(seen.alerts.map(({ recipientUserId }) => recipientUserId), ["old", "advisor", "student"]);
  assert.match(seen.alerts[2].message, /นัดเดิมถูกยกเลิก/);
  assert.equal(seen.audits[0].action, "mental-health.referral.take-over");
});

test("คำขอตรงของนักศึกษาเปิดให้ทีมก่อนเปลี่ยนผู้ดูแล", async (t) => {
  const seen = setup(t, { ...row, advisorId: null, advisor: null });
  assert.equal((await callHandler(takeOverCounselingCase, request)).status, 200);
  assert.ok(seen.owner[0].openedToTeamAt instanceof Date);
});

test("เคสที่เปลี่ยนมือ ปิดแล้ว หรือไม่มีอยู่ ไม่ถูกแก้", async (t) => {
  for (const [referral, status] of [[{ ...row, acceptedByUserId: "third" }, 409], [{ ...row, status: "CLOSED" }, 409], [null, 404]] as const) {
    const seen = setup(t, referral);
    assert.equal((await callHandler(takeOverCounselingCase, request)).status, status);
    assert.deepEqual([...seen.owner, ...seen.alerts, ...seen.audits], []);
  }
  assert.equal((await callHandler(takeOverCounselingCase, { ...request, body: {} })).status, 400);
});

test("ฐานข้อมูลล่มตอบข้อความทั่วไป ไม่เผยรายละเอียด", async (t) => {
  t.mock.method(logger, "error", () => undefined);
  useFakePrisma(t, { caseReferral: { findFirst: async () => { throw new Error("secret detail"); } } });
  const result = await callHandler(takeOverCounselingCase, request);
  assert.equal(result.status, 500);
  assert.equal(JSON.stringify(result.body).includes("secret"), false);
});
