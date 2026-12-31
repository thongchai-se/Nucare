import assert from "node:assert/strict";
import { test } from "node:test";
import { monthsInRange, reportPeriodOptions, reportPeriodSchema, resolveReportRange } from "./report-period";

const unset = new Map();
/** ปีที่ภาคไม่ตรงกับค่าเริ่มต้น */
const calendar = new Map([[2569, { first: "2026-06-22", second: "2026-11-16", summer: "2027-04-19" }]]);

const range = (kind: "month" | "term" | "year", value: string) => {
  const { from, to, label } = resolveReportRange({ kind, value }, unset);
  return [from.toISOString(), to.toISOString(), label];
};

test("RP-01 ช่วงรายงานเริ่มและจบตามเวลาไทย", () => {
  assert.deepEqual(range("month", "2026-12"), ["2026-11-30T17:00:00.000Z", "2026-12-31T17:00:00.000Z", "ธันวาคม 2569"]);
  assert.deepEqual(range("year", "2569"), ["2026-05-31T17:00:00.000Z", "2027-05-31T17:00:00.000Z", "ปีการศึกษา 2569"]);
});

test("RP-02 สามภาคต่อกันพอดีและรวมเท่ากับปีการศึกษา ทั้งปีที่ตั้งวันเองและปีที่ใช้ค่าเริ่มต้น", () => {
  for (const source of [unset, calendar]) {
    const terms = ["2569-1", "2569-2", "2569-3"].map((value) => resolveReportRange({ kind: "term", value }, source));
    const year = resolveReportRange({ kind: "year", value: "2569" }, source);
    assert.deepEqual(terms.map(({ from }) => from), [year.from, terms[0].to, terms[1].to]);
    assert.deepEqual(terms[2].to, year.to);
    assert.equal(monthsInRange(year).length, 12);
  }
  assert.equal(monthsInRange(resolveReportRange({ kind: "term", value: "2569-2" }, unset)).map(({ key }) => key).join(), "2026-11,2026-12,2027-01,2027-02,2027-03");
});

test("RP-03 ภาคใช้วันที่ผู้ดูแลระบบตั้ง และปีก่อนหน้าจบเมื่อปีที่ตั้งเริ่ม", () => {
  const second = resolveReportRange({ kind: "term", value: "2569-2" }, calendar);
  assert.deepEqual([second.from.toISOString(), second.to.toISOString()], ["2026-11-15T17:00:00.000Z", "2027-04-18T17:00:00.000Z"]);
  assert.equal(resolveReportRange({ kind: "year", value: "2568" }, calendar).to.toISOString(), "2026-06-21T17:00:00.000Z");
});

test("RP-04 ปฏิเสธช่วงที่ไม่ถูกต้องและค่าที่ไม่รู้จัก", () => {
  for (const input of [
    { kind: "month", value: "2026-13" }, { kind: "term", value: "2569-4" }, { kind: "year", value: "2026" },
    { kind: "week", value: "1" }, { kind: "year" }, { kind: "year", value: "2569", studentId: "x" }, { kind: "year", value: "2569", studyYear: "8" },
  ]) assert.equal(reportPeriodSchema.safeParse(input).success, false, JSON.stringify(input));
  assert.deepEqual(reportPeriodSchema.parse({ kind: "term", value: "2569-1", studyYear: "3" }), { kind: "term", value: "2569-1", studyYear: 3 });
});

test("RP-05 ตัวเลือกเริ่มที่ช่วงปัจจุบันและไม่มีภาคที่ยังไม่เริ่ม", () => {
  const { month, term, year } = reportPeriodOptions(unset, new Date("2026-12-31T05:00:00Z"));
  assert.deepEqual([month[0], month[12].value], [{ value: "2026-12", label: "ธันวาคม 2569" }, "2025-12"]);
  assert.deepEqual(term.slice(0, 3).map(({ label }) => label), ["ภาคปลาย 2569", "ภาคต้น 2569", "ภาคฤดูร้อน 2568"]);
  assert.deepEqual(year.map(({ value }) => value), ["2569", "2568", "2567", "2566"]);
});

test("RP-06 ภาคปัจจุบันเปลี่ยนตามวันที่ตั้งไว้ตามเวลาไทย", () => {
  const current = (iso: string) => reportPeriodOptions(calendar, new Date(iso)).term[0].value;
  assert.equal(current("2026-06-21T16:59:59Z"), "2568-3");
  assert.equal(current("2026-06-21T17:00:00Z"), "2569-1");
  assert.equal(current("2026-11-15T17:00:00Z"), "2569-2");
  assert.equal(current("2027-04-18T17:00:00Z"), "2569-3");
  assert.equal(current("2027-05-31T17:00:00Z"), "2570-1");
});
