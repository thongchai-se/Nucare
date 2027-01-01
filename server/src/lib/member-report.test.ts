import assert from "node:assert/strict";
import { test } from "node:test";
import { Role } from "@prisma/client";
import { buildMemberReport } from "./member-report";

const now = new Date("2026-08-15T05:00:00Z");
const member = (role: Role, createdAt: string, studyYear: number | null = null, isActive = true, program: string | null = null) =>
  ({ role, isActive, studyYear, program, createdAt: new Date(createdAt) });

test("MR-01 นับสมาชิกทั้งหมด สมาชิกใหม่ และแยกชั้นปี", () => {
  const report = buildMemberReport([
    member(Role.STUDENT, "2026-08-01T05:00:00Z", 1),
    member(Role.STUDENT, "2026-06-20T05:00:00Z", 1, false),
    member(Role.STUDENT, "2025-06-20T05:00:00Z", 2),
    member(Role.STUDENT, "2025-06-20T05:00:00Z"),
    member(Role.ADVISOR, "2026-07-31T17:30:00Z"),
  ], now, new Map());
  assert.deepEqual(
    [report.total, report.active, report.students, report.staff, report.newThisMonth, report.newThisYear, report.academicYear],
    [5, 4, 4, 1, 2, 3, 2569],
  );
  assert.deepEqual(report.byStudyYear, [
    { studyYear: 1, total: 2, active: 1 }, { studyYear: 2, total: 1, active: 1 }, { studyYear: null, total: 1, active: 1 },
  ]);
  assert.deepEqual(report.newByMonth.map(({ month, students, staff }) => [month, students, staff]),
    [["2026-06", 1, 0], ["2026-07", 0, 0], ["2026-08", 1, 1]]);
});

test("MR-04 แยกหลักสูตรเฉพาะนักศึกษา ชื่อที่มีช่องว่างเกินเป็นหลักสูตรเดียวกัน และคนที่ไม่ระบุอยู่ท้าย", () => {
  const report = buildMemberReport([
    member(Role.STUDENT, "2026-08-01T05:00:00Z", 1),
    member(Role.STUDENT, "2026-08-01T05:00:00Z", 1, true, "พยาบาลศาสตรบัณฑิต"),
    member(Role.STUDENT, "2026-08-01T05:00:00Z", 2, false, " พยาบาลศาสตรบัณฑิต "),
    member(Role.STUDENT, "2026-08-01T05:00:00Z", 2, true, "  "),
    member(Role.ADVISOR, "2026-08-01T05:00:00Z", null, true, "พยาบาลศาสตรบัณฑิต"),
  ], now, new Map());
  assert.deepEqual(report.byProgram, [
    { program: "พยาบาลศาสตรบัณฑิต", total: 2, active: 1 }, { program: null, total: 2, active: 2 },
  ]);
});

test("MR-02 ไม่มีสมาชิกได้ศูนย์", () => {
  const report = buildMemberReport([], now, new Map());
  assert.equal(report.total + report.newThisMonth + report.newThisYear, 0);
  assert.deepEqual(report.byStudyYear, []);
});

test("MR-03 ปีการศึกษาที่เริ่มกลางเดือนไม่นับบัญชีที่สร้างก่อนวันเริ่ม", () => {
  const calendar = new Map([[2569, { first: "2026-06-22", second: "2026-11-16", summer: "2027-04-19" }]]);
  const report = buildMemberReport([
    member(Role.STUDENT, "2026-06-21T16:59:59Z", 1),
    member(Role.STUDENT, "2026-06-21T17:00:00Z", 1),
  ], now, calendar);
  assert.equal(report.newThisYear, 1);
  assert.deepEqual(report.newByMonth.map(({ month, students }) => [month, students]), [["2026-06", 1], ["2026-07", 0], ["2026-08", 0]]);
});
