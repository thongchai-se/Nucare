import assert from "node:assert/strict";
import { test } from "node:test";
import { PERIOD_FIELDS, periodDates, periodReportDocument, type PeriodCounts, type PeriodReport } from "./period-report";

const counts = Object.fromEntries(PERIOD_FIELDS.map(({ key }, index) => [key, index])) as PeriodCounts;
const report: PeriodReport = {
  generatedAt: "2026-12-31T05:00:00Z", label: "ภาคต้น ปีการศึกษา 2569",
  from: "2026-05-31T17:00:00.000Z", to: "2026-10-31T17:00:00.000Z",
  overall: counts, careCoverage: { students: 4, cared: 3 }, targets: { counselingCenter: 3, studentDevelopment: 1 },
  byStudyYear: [{ studyYear: 1, ...counts }, { studyYear: null, ...counts }],
  months: [
    { month: "2026-06", label: "มิ.ย. 69", screenings: 1, highRisk: 0, referrals: 2, consultations: 0, learningIssues: 1 },
    { month: "2026-07", label: "ก.ค. 69", screenings: 0, highRisk: 0, referrals: 2, consultations: 0, learningIssues: 1 },
  ],
};

test("รายงานมีหัวข้อครบทุกตารางและแสดงวันสุดท้ายของช่วง", () => {
  assert.equal(periodDates(report), "1 มิ.ย. 2569 – 31 ต.ค. 2569");
  const { tables, notes, filename } = periodReportDocument(report, "ทุกชั้นปี");
  assert.equal(filename, "nucare-report-2026-06-01-2026-10-31");
  assert.match(notes[0], /^ทุกชั้นปี · 1 มิ.ย. 2569/);
  assert.deepEqual(tables.map(({ title }) => title), ["สรุป", "แยกชั้นปี", "แยกเดือน"]);
  assert.deepEqual(tables[0].rows[0], ["OKR 08 นักศึกษาที่มีปัญหาสุขภาพจิตที่ได้รับการดูแล", "75%", "3 จาก 4 คน"]);
  assert.deepEqual(tables[1].rows.map((row) => row[0]), ["ปี 1", "ไม่ระบุชั้นปี", "รวม"]);
  for (const { columns, rows } of tables) for (const row of rows) assert.equal(row.length, columns.length);
});

test("แยกหลักสูตรและกลุ่มเมื่อมีข้อมูล และไม่แสดงตารางที่ไม่มีใครระบุ", () => {
  const { tables } = periodReportDocument({
    ...report,
    byProgram: [{ program: "พยาบาลศาสตรบัณฑิต", ...counts }, { program: null, ...counts }],
    byGroup: [{ studyYear: 1, section: "1", ...counts }, { studyYear: 2, section: "1", ...counts }],
  }, "ทุกชั้นปี");
  assert.deepEqual(tables.map(({ title }) => title), ["สรุป", "แยกชั้นปี", "แยกหลักสูตร", "แยกกลุ่ม", "แยกเดือน"]);
  assert.deepEqual(tables[2].rows.map((row) => row[0]), ["พยาบาลศาสตรบัณฑิต", "ไม่ระบุหลักสูตร", "รวม"]);
  assert.deepEqual(tables[3].rows.map((row) => row[0]), ["ปี 1 · เซค 1", "ปี 2 · เซค 1", "รวม"]);
  assert.equal(periodReportDocument({ ...report, byProgram: [{ program: null, ...counts }], byGroup: [] }, "ทุกชั้นปี").tables.length, 3);
});

test("รายงานเดือนเดียวไม่มีตารางแยกเดือน", () => {
  assert.equal(periodReportDocument({ ...report, months: report.months.slice(0, 1) }, "ปี 1").tables.length, 2);
});
