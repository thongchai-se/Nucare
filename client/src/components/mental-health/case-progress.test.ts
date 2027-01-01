import assert from "node:assert/strict";
import test from "node:test";
import { careLevelText, caseNextStep, caseStage, instrumentText, upcomingWeek } from "./case-progress";
import type { MentalHealthAppointment } from "./types";

const today = "2027-01-01";
const now = new Date("2027-01-01T05:00:00Z");
const fresh = { careSessionCount: 0, careLevel: null, followUpDueAt: null };
const appointment = (changed: Partial<MentalHealthAppointment> = {}): MentalHealthAppointment => ({
  id: "a", referralId: "r", studentId: "s", studentName: "นักศึกษา ก", date: "2027-01-05", time: "09:00", location: "ห้อง 1", note: "", status: "SCHEDULED", ...changed,
});
const kind = (...args: Parameters<typeof caseNextStep> extends [infer Item, infer Slots, ...unknown[]] ? [Item, Slots] : never) => caseNextStep(...args, today, now).kind;

test("บอกขั้นต่อไปของเคสทีละอย่าง ตั้งแต่รับเคสจนพร้อมปิด", () => {
  assert.equal(kind(fresh, {}), "BOOK");
  assert.equal(kind(fresh, { scheduled: appointment() }), "WAIT");
  assert.equal(kind(fresh, { scheduled: appointment({ date: today }) }), "TODAY");
  assert.equal(kind({ ...fresh, careSessionCount: 1 }, {}), "LEVEL");
  const cared = { careSessionCount: 1, careLevel: "ORANGE" as const, followUpDueAt: "2027-01-20T17:00:00Z" };
  assert.equal(kind(cared, {}), "WAIT");
  assert.equal(kind({ ...cared, followUpDueAt: "2026-12-29T17:00:00Z" }, {}), "FOLLOW_UP");
  assert.equal(kind({ careSessionCount: 2, careLevel: "GREEN", followUpDueAt: null }, {}), "CLOSE");
});

test("ผลนัดที่ค้างมาก่อนเรื่องอื่นเสมอ และงานที่รออยู่ไม่นับเป็นงานของผู้ดูแล", () => {
  const overdue = { careSessionCount: 1, careLevel: "RED" as const, followUpDueAt: "2026-12-29T17:00:00Z" };
  assert.equal(kind(overdue, { awaiting: appointment({ status: "AWAITING_OUTCOME" }) }), "OUTCOME");
  assert.equal(caseNextStep(fresh, { scheduled: appointment() }, today, now).mine, false);
  assert.equal(caseNextStep(fresh, {}, today, now).mine, true);
});

test("แถบขั้นตอนตามสถานะจริง", () => {
  assert.deepEqual([fresh, { ...fresh, careSessionCount: 1 }, { ...fresh, careLevel: "RED" as const }, { ...fresh, careLevel: "GREEN" as const }].map(caseStage), [1, 2, 2, 3]);
});

test("สีมีความหมายกำกับ และชื่อแบบประเมินอ่านออก", () => {
  assert.equal(careLevelText("ORANGE"), "ส้ม · ติดตามทุก 1-2 เดือน");
  assert.equal(careLevelText("GREEN"), "เขียว · ดูแลตามปกติ");
  assert.equal(instrumentText("Q9 · คะแนน 21"), "9Q · คะแนน 21");
  assert.equal(instrumentText("GHQ-28"), "GHQ-28");
});

test("นัดใน 7 วันไม่รวมวันที่ผ่านแล้ว วันที่แปด และนัดที่ไม่ยืนยัน", () => {
  const rows = [appointment({ id: "past", date: "2026-12-31" }), appointment({ id: "today", date: today }), appointment({ id: "last", date: "2027-01-07" }),
    appointment({ id: "eighth", date: "2027-01-08" }), appointment({ id: "done", status: "COMPLETED" })];
  assert.deepEqual(upcomingWeek(rows, today).map(({ id }) => id), ["today", "last"]);
});
