import assert from "node:assert/strict";
import { test } from "node:test";
import { CareProgress, ReferralStatus, ReferralTarget, RiskLevel } from "@prisma/client";
import { buildPeriodReport, countCareCoverage, type PeriodCounts } from "./period-report";
import { resolveReportRange } from "./report-period";

const range = resolveReportRange({ kind: "term", value: "2569-1" }, new Map());
const at = (day: string) => new Date(`${day}T05:00:00Z`);
const empty = { students: [], screenings: [], referrals: [], followUps: [], hospitalReferrals: [], consultations: [], learningIssues: [], progress: [], care: [] };

test("PR-01 คนที่ประเมินหลายครั้งนับหนึ่งคนด้วยผลล่าสุด แต่รายเดือนนับทุกครั้ง", () => {
  const report = buildPeriodReport({ ...empty, students: [{ id: "a", studyYear: 1 }], screenings: [
    { studentId: "a", at: at("2026-08-10"), riskLevel: RiskLevel.NORMAL },
    { studentId: "a", at: at("2026-06-10"), riskLevel: RiskLevel.HIGH },
  ] }, range);
  assert.deepEqual([report.overall.screened, report.overall.normal, report.overall.high], [1, 1, 0]);
  assert.deepEqual(report.months.map(({ screenings, highRisk }) => [screenings, highRisk]), [[1, 1], [0, 0], [1, 0], [0, 0], [0, 0]]);
});

test("PR-02 เคสแยกตามสถานะและปลายทาง ยอดแต่ละชั้นปีรวมกันเท่ากับทั้งคณะ", () => {
  const report = buildPeriodReport({
    ...empty,
    students: [{ id: "a", studyYear: 2 }, { id: "b", studyYear: 1 }, { id: "c", studyYear: null }],
    referrals: [
      { studentId: "a", at: at("2026-07-01"), status: ReferralStatus.PENDING, target: ReferralTarget.COUNSELING_CENTER },
      { studentId: "a", at: at("2026-07-02"), status: ReferralStatus.CLOSED, target: ReferralTarget.STUDENT_DEVELOPMENT },
      { studentId: "b", at: at("2026-09-01"), status: ReferralStatus.ACCEPTED, target: ReferralTarget.COUNSELING_CENTER },
    ],
    followUps: [{ studentId: "b", at: at("2026-09-02") }],
    hospitalReferrals: [{ studentId: "b", at: at("2026-09-03") }],
    consultations: [{ studentId: "c", at: at("2026-10-01") }],
  }, range);
  assert.deepEqual(report.byStudyYear.map(({ studyYear }) => studyYear), [1, 2, null]);
  assert.deepEqual(report.targets, { counselingCenter: 2, studentDevelopment: 1 });
  assert.deepEqual([report.overall.opened, report.overall.waiting, report.overall.inCare, report.overall.closed], [3, 1, 1, 1]);
  for (const field of Object.keys(report.overall) as Array<keyof PeriodCounts>) {
    assert.equal(report.byStudyYear.reduce((sum, row) => sum + row[field], 0), report.overall[field], field);
  }
});

test("PR-05 OKR 08 นับคนที่มีปัญหาและได้รับการดูแลหลังพบปัญหา คนละหนึ่งครั้ง", () => {
  const screening = (studentId: string, riskLevel: RiskLevel, day = "2026-06-10") => ({ studentId, at: at(day), riskLevel });
  const referral = (studentId: string, day: string, cancelled = false) =>
    ({ studentId, at: at(day), status: ReferralStatus.PENDING, target: ReferralTarget.COUNSELING_CENTER, cancelled });
  assert.deepEqual(countCareCoverage([], [], [{ studentId: "x", at: at("2026-06-10") }]), { students: 0, cared: 0 });
  const result = countCareCoverage(
    [
      screening("cared", RiskLevel.HIGH), screening("sameDay", RiskLevel.MEDIUM), screening("before", RiskLevel.HIGH),
      screening("none", RiskLevel.MEDIUM), screening("normal", RiskLevel.NORMAL),
    ],
    [referral("cared", "2026-07-01"), referral("caseOnly", "2026-07-01"), referral("cancelled", "2026-07-01", true)],
    [
      { studentId: "cared", at: at("2026-06-20") }, { studentId: "cared", at: at("2026-06-21") },
      // วันที่ดูแลเก็บเป็นต้นวัน จึงเร็วกว่าเวลาที่ส่งแบบประเมินในวันเดียวกัน
      { studentId: "sameDay", at: new Date("2026-06-09T17:00:00Z") },
      { studentId: "before", at: at("2026-06-01") }, { studentId: "normal", at: at("2026-07-01") },
      { studentId: "caseOnly", at: at("2026-07-02") },
    ],
  );
  assert.deepEqual(result, { students: 5, cared: 3 });
});

test("PR-04 เลือกชั้นปีแล้วนับเฉพาะชั้นปีนั้นทั้งยอดรวม ปลายทาง และรายเดือน", () => {
  const report = buildPeriodReport({ ...empty, students: [{ id: "a", studyYear: 1 }, { id: "b", studyYear: 2 }],
    screenings: [
      { studentId: "a", at: at("2026-06-10"), riskLevel: RiskLevel.HIGH },
      { studentId: "b", at: at("2026-06-10"), riskLevel: RiskLevel.HIGH },
    ],
    referrals: [{ studentId: "b", at: at("2026-07-01"), status: ReferralStatus.PENDING, target: ReferralTarget.COUNSELING_CENTER }],
  }, range, { studyYear: 1 });
  assert.deepEqual([report.overall.screened, report.overall.opened, report.targets.counselingCenter], [1, 0, 0]);
  assert.equal(report.months[0].screenings, 1);
  assert.deepEqual(report.byStudyYear.map((row) => row.studyYear), [1]);
});

test("PR-03 ช่วงที่ไม่มีข้อมูลเป็นศูนย์ทั้งหมดและยังมีครบทุกเดือน", () => {
  const report = buildPeriodReport(empty, range);
  assert.ok(Object.values(report.overall).every((value) => value === 0));
  assert.equal(report.months.length, 5);
  assert.deepEqual(report.byStudyYear, []);
});

test("PR-06 ความก้าวหน้านับคนละครั้งตามบันทึกล่าสุดของช่วง และกรองชั้นปีได้", () => {
  const source = { ...empty, students: [{ id: "a", studyYear: 1 }, { id: "b", studyYear: 2 }], progress: [
    { studentId: "a", at: at("2026-06-10"), progress: CareProgress.WORSE },
    { studentId: "a", at: at("2026-07-10"), progress: CareProgress.BETTER },
    { studentId: "b", at: at("2026-07-11"), progress: CareProgress.SAME },
  ] };
  assert.deepEqual(buildPeriodReport(source, range).progress, { better: 1, same: 1, worse: 0 });
  assert.deepEqual(buildPeriodReport(source, range, { studyYear: 1 }).progress, { better: 1, same: 0, worse: 0 });
});

test("PR-05 ปัญหาการเรียนนับเป็นคนในยอดรวม แต่นับทุกครั้งในรายเดือน", () => {
  const report = buildPeriodReport({ ...empty, students: [{ id: "a", studyYear: 1 }, { id: "b", studyYear: 2 }], learningIssues: [
    { studentId: "a", at: at("2026-06-10") }, { studentId: "a", at: at("2026-07-10") }, { studentId: "b", at: at("2026-07-11") },
  ] }, range);
  assert.equal(report.overall.learningIssues, 2);
  assert.deepEqual(report.byStudyYear.map(({ studyYear, learningIssues }) => [studyYear, learningIssues]), [[1, 1], [2, 1]]);
  assert.deepEqual(report.months.map(({ learningIssues }) => learningIssues), [1, 2, 0, 0, 0]);
});

test("PR-07 แยกหลักสูตรและกลุ่มได้ ยอดรวมเท่ากัน และเลือกหลักสูตรพร้อมชั้นปีได้", () => {
  const source = { ...empty, students: [
    { id: "a", studyYear: 1, section: "1", program: "พยาบาลศาสตรบัณฑิต" },
    { id: "b", studyYear: 2, section: "1", program: "พยาบาลศาสตรบัณฑิต" },
    { id: "c", studyYear: 1, section: "10", program: "หลักสูตรเฉพาะทาง" },
    { id: "d", studyYear: 1, section: "2", program: null },
  ], screenings: ["a", "b", "c", "d"].map((studentId) => ({ studentId, at: at("2026-06-10"), riskLevel: RiskLevel.HIGH })) };
  const report = buildPeriodReport(source, range);
  assert.deepEqual(report.byProgram.map(({ program, high }) => [program, high]), [["พยาบาลศาสตรบัณฑิต", 2], ["หลักสูตรเฉพาะทาง", 1], [null, 1]]);
  assert.deepEqual(report.byGroup.map(({ studyYear, section }) => [studyYear, section]), [[1, "1"], [1, "2"], [1, "10"], [2, "1"]]);
  for (const rows of [report.byProgram, report.byGroup]) assert.equal(rows.reduce((sum, row) => sum + row.screened, 0), report.overall.screened);
  assert.equal(buildPeriodReport(source, range, { program: "พยาบาลศาสตรบัณฑิต" }).overall.screened, 2);
  assert.equal(buildPeriodReport(source, range, { program: "พยาบาลศาสตรบัณฑิต", studyYear: 2 }).overall.screened, 1);
});
