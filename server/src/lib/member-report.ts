import { Role } from "@prisma/client";
import { prisma } from "./prisma";
import { academicYearOf, loadTermCalendar, type TermCalendar } from "./academic-calendar";
import { bangkokMonthKey, monthsInRange, resolveReportRange } from "./report-period";

type Member = { role: Role; isActive: boolean; studyYear: number | null; program: string | null; createdAt: Date };

/** สรุปจำนวนสมาชิกทั้งหมด สมาชิกใหม่ และนักศึกษาแยกชั้นปีกับหลักสูตร สมาชิกใหม่นับจากวันที่สร้างบัญชี */
export function buildMemberReport(members: Member[], now: Date, calendar: TermCalendar) {
  const academicYear = academicYearOf(calendar, now);
  const range = resolveReportRange({ kind: "year", value: String(academicYear) }, calendar);
  const thisMonth = bangkokMonthKey(now);
  const months = new Map(monthsInRange({ from: range.from, to: now }).map(({ key, label }) => [key, { month: key, label, students: 0, staff: 0 }]));
  const years = new Map<number | null, { studyYear: number | null; total: number; active: number }>();
  const programs = new Map<string | null, { program: string | null; total: number; active: number }>();
  const report = { academicYear, total: members.length, active: 0, students: 0, staff: 0, newThisMonth: 0, newThisYear: 0 };

  for (const { role, isActive, studyYear, program: rawProgram, createdAt } of members) {
    const isStudent = role === Role.STUDENT;
    report[isStudent ? "students" : "staff"] += 1;
    if (isActive) report.active += 1;
    if (isStudent) {
      const year = years.get(studyYear) ?? { studyYear, total: 0, active: 0 };
      year.total += 1;
      const programName = rawProgram?.trim() || null;
      const program = programs.get(programName) ?? { program: programName, total: 0, active: 0 };
      program.total += 1;
      if (isActive) {
        year.active += 1;
        program.active += 1;
      }
      years.set(studyYear, year);
      programs.set(programName, program);
    }
    const month = bangkokMonthKey(createdAt);
    if (month === thisMonth) report.newThisMonth += 1;
    const row = months.get(month);
    // ปีการศึกษาอาจเริ่มกลางเดือน บัญชีที่สร้างก่อนวันเริ่มเป็นของปีก่อน
    if (row && createdAt >= range.from) {
      report.newThisYear += 1;
      row[isStudent ? "students" : "staff"] += 1;
    }
  }

  return {
    ...report,
    byStudyYear: [...years.values()].sort((left, right) => (left.studyYear ?? Infinity) - (right.studyYear ?? Infinity)),
    // คนที่ยังไม่ระบุหลักสูตรอยู่ท้ายเสมอ
    byProgram: [...programs.values()].sort((left, right) =>
      Number(left.program === null) - Number(right.program === null) || (left.program ?? "").localeCompare(right.program ?? "", "th")),
    newByMonth: [...months.values()],
  };
}

export async function loadMemberReport(now = new Date()) {
  const [members, calendar] = await Promise.all([
    prisma.user.findMany({ select: { role: true, isActive: true, studyYear: true, program: true, createdAt: true } }),
    loadTermCalendar(),
  ]);
  return buildMemberReport(members, now, calendar);
}
