import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { followUpDueFrom } from "./case-follow-up";
import { createCareRecordSchema, recordConversation } from "./conversation-record";
import { MatterChangedError } from "./incoming-alerts";

const base = { actorUserId: "advisor", studentId: "student", contactType: "พบตัว" as const, note: "สรุปสมมติ", closeAlertIds: [] as string[], closeConsultationIds: [] as string[] };

function setup(t: TestContext, options: { closed?: number } = {}) {
  const records: any[] = [];
  const alertWrites: any[] = [];
  const audits: any[] = [];
  const consultations: any[] = [];
  const closedFollowUps: any[] = [];
  useFakePrisma(t, {
    careRecord: {
      create: async ({ data }) => { records.push(data); return { id: "record", ...data }; },
      updateMany: async (args) => { closedFollowUps.push(args); return { count: 1 }; },
    },
    alert: {
      findMany: async () => [{ sourceId: "result" }, { sourceId: null }],
      updateMany: async (args) => { alertWrites.push(args); return { count: options.closed ?? 1 }; },
    },
    consultationRequest: {
      findMany: async () => [{ id: "req", alertId: "req-alert", topic: "หัวข้อ", student: { id: "student", email: null } }],
      updateMany: async (args) => { consultations.push(args); return { count: 1 }; },
    },
    consultationScheduleOffer: { updateMany: async () => ({ count: 0 }) },
    auditLog: { create: async ({ data }) => { audits.push(data); return {}; } },
  });
  return { records, alertWrites, audits, consultations, closedFollowUps };
}

describe("record conversation", () => {
  it("CR-01 ติดต่อได้ ปิดแจ้งเตือนผลประเมินทุกสำเนาและเรื่องที่เลือก", async (t) => {
    const state = setup(t);
    const result = await recordConversation({ ...base, careDate: "2026-12-01", closeAlertIds: ["a1"], closeConsultationIds: ["req"] });
    assert.equal(state.records[0].careDate.toISOString(), "2026-12-01T00:00:00.000Z");
    assert.equal(state.records[0].action, "สรุปสมมติ");
    const [settle] = state.alertWrites;
    assert.deepEqual(settle.where.sourceId, { in: ["result"] });
    assert.equal(settle.where.recipientUserId, undefined);
    assert.equal(settle.data.status, "CLOSED");
    assert.ok(state.alertWrites.some((w) => w.data.resolutionNote === "พูดคุยและติดตามแล้ว"));
    assert.equal(state.consultations[0].data.status, "CLOSED");
    assert.equal(result.closedConsultations.length, 1);
    assert.deepEqual(state.audits.map((a) => a.action), ["alerts.close", "advisor.consultation-request.update", "advisor.care-record.create"]);
  });

  it("CR-02 ยังติดต่อไม่ได้ เป็นการรับทราบของผู้บันทึกเท่านั้น", async (t) => {
    const state = setup(t);
    await recordConversation({ ...base, contactType: "ยังติดต่อไม่ได้" });
    assert.equal(state.alertWrites.length, 1);
    assert.equal(state.alertWrites[0].where.recipientUserId, "advisor");
    assert.equal(state.alertWrites[0].data.status, "ACKNOWLEDGED");
    assert.equal(state.consultations.length, 0);
  });

  it("CR-04 ตั้งวันติดตามจากวันที่คุย และปิดวันเดิมเฉพาะเมื่อได้คุยจริง", async (t) => {
    const state = setup(t);
    await recordConversation({ ...base, careDate: "2026-12-01", progress: "BETTER", nextFollowUpDays: 14 });
    assert.deepEqual([state.records[0].progress, state.records[0].nextDueAt.toISOString()], ["BETTER", followUpDueFrom(new Date(), 14).toISOString()]);
    assert.deepEqual(state.closedFollowUps[0].where, { studentId: "student", nextDueAt: { not: null }, nextDoneAt: null });
    await recordConversation({ ...base, contactType: "ยังติดต่อไม่ได้" });
    assert.deepEqual([state.closedFollowUps.length, state.records[1].nextDueAt], [1, null]);
  });

  it("CR-05 รับเฉพาะระยะที่กำหนด และครั้งที่ติดต่อไม่ได้ตั้งวันใหม่ไม่ได้", () => {
    const body = { contactType: "พบตัว", note: "สรุป" };
    const accepts = (changed: object) => createCareRecordSchema.safeParse({ ...body, ...changed }).success;
    assert.deepEqual([{}, { nextFollowUpDays: 30 }, { nextFollowUpDays: 3 }, { contactType: "ยังติดต่อไม่ได้" }, { contactType: "ยังติดต่อไม่ได้", nextFollowUpDays: 7 }].map(accepts), [true, true, false, true, false]);
  });

  it("CR-03 เรื่องที่เลือกถูกปิดไปแล้วจะล้มทั้งรายการ", async (t) => {
    const state = setup(t, { closed: 0 });
    await assert.rejects(recordConversation({ ...base, closeAlertIds: ["a1"] }), MatterChangedError);
    assert.equal(state.audits.length, 0);
  });
});
