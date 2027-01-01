import assert from "node:assert/strict";
import { test } from "node:test";
import { adviseeNextStep, lastTalkText } from "./advisee-next-step";

const base = { id: "x", rank: 1, at: "2026-12-20T00:00:00Z" };
const review = { ...base, kind: "review" as const, review: { riskLevel: "high" as const, urgent: false, followUp: "WAITING" } };

test("งานที่รออาจารย์มาก่อนแผนที่ตั้งไว้เสมอ", () => {
  const step = adviseeNextStep(review, { nextFollowUpDueAt: "2027-01-10T00:00:00Z" }, { appointmentAt: null });
  assert.deepEqual([step.title, step.mine, step.action], ["คุยเรื่องผลประเมินเสี่ยงสูง", true, "TALK"]);
  const alert = (source: "chat" | "teacher") => ({ ...base, kind: "alert" as const, source, alert: { type: "", sourceType: null, priority: "", message: "" } });
  assert.equal(adviseeNextStep(alert("chat"), {}, {}).action, "CRISIS");
  assert.equal(adviseeNextStep(alert("teacher"), {}, {}).action, "TALK");
  assert.equal(adviseeNextStep({ ...base, kind: "consultation", consultation: { status: "PENDING", topic: "" } }, {}, {}).action, "SCHEDULE");
  const handover = adviseeNextStep({ ...base, kind: "handover", message: "ดูการเข้าเรียน" }, {}, {});
  assert.deepEqual([handover.mine, handover.action, handover.hint], [true, "TALK", "ผู้เชี่ยวชาญฝากไว้ว่า ดูการเข้าเรียน"]);
  assert.match(adviseeNextStep({ ...base, kind: "followUp" }, {}, {}).title, /ถึงวันติดตาม/);
});

test("ไม่มีงานค้างจึงบอกแผนถัดไป นัดก่อนวันติดตาม", () => {
  const due = { nextFollowUpDueAt: "2027-01-09T17:00:00Z" };
  assert.match(adviseeNextStep(undefined, due, { appointmentAt: "2027-01-05T03:00:00Z", careTeam: "ทีมสุขภาพจิต" }).title, /รอพบตามนัด/);
  assert.match(adviseeNextStep(undefined, due, {}).title, /ติดตามครั้งถัดไป/);
  assert.equal(adviseeNextStep(undefined, {}, { careTeam: "ทีมสุขภาพจิต" }).title, "รอทีมสุขภาพจิตรับเรื่อง");
  assert.equal(adviseeNextStep(undefined, {}, { careTeam: "ทีมสุขภาพจิต", careAccepted: true }).title, "ทีมสุขภาพจิตกำลังดูแลต่อ");
  assert.equal(adviseeNextStep(undefined, {}, {}).mine, false);
});

test("บอกการคุยล่าสุดพร้อมอาการ", () => {
  assert.equal(lastTalkText({}), "ยังไม่เคยบันทึกการพูดคุย");
  assert.match(lastTalkText({ lastTalkedAt: "2026-12-13T00:00:00Z", lastProgress: "BETTER" }), /^คุยล่าสุด 13 ธ\.ค\. 2569 · อาการดีขึ้น$/);
});
