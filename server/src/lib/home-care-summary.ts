import { ReferralStatus, RiskLevel, Role } from "@prisma/client";
import { ACTIVE_REFERRAL_STATUSES } from "./active-referral";
import {
  countProfileRiskLevels,
  getStudyYearLabel,
  loadStudentScreeningProfiles,
  normalizeStudyYearKey,
  type RiskCounts,
  type StudentScreeningProfile,
} from "./executive-analytics";
import { academicYearOf, loadTermCalendar } from "./academic-calendar";
import { loadPeriodReport } from "./period-report";
import { loadHospitalCareIds, shownReferralStatus } from "./hospital-outcome";
import { prisma } from "./prisma";
import { resolveReportRange } from "./report-period";

type OpenReferral = { studentId: string; status: ReferralStatus };

export type HomeCareSummary = {
  totalStudents: number;
  /** ผลล่าสุดเสี่ยงปานกลางขึ้นไป หรือมีเคสส่งต่อที่ยังไม่ปิด นับคนละหนึ่งครั้ง */
  needsCare: number;
  /** มีทีมรับเคสแล้วและยังไม่ปิด นับคนละหนึ่งครั้ง จึงไม่เกิน needsCare */
  inCare: number;
  /** จำนวนเคสส่งต่อที่ยังไม่ปิด หนึ่งคนมีได้มากกว่าหนึ่งเคส */
  openReferrals: number;
  risk: RiskCounts;
  byStudyYear: Array<{ studyYear: number | null; label: string; totalStudents: number; risk: RiskCounts }>;
};

/** สรุปตัวเลขหน้าแรกของผู้บริหารจากนักศึกษาที่ใช้งานอยู่ ไม่มีชื่อหรือรหัสรายบุคคล */
export function buildHomeCareSummary(
  profiles: StudentScreeningProfile[],
  referrals: readonly OpenReferral[],
): HomeCareSummary {
  const needsCare = new Set<string>();
  const byYear = new Map<number | null, StudentScreeningProfile[]>();
  const activeIds = new Set<string>();
  for (const profile of profiles) {
    activeIds.add(profile.id);
    if (profile.riskLevel === RiskLevel.MEDIUM || profile.riskLevel === RiskLevel.HIGH) needsCare.add(profile.id);
    const year = normalizeStudyYearKey(profile.studyYear);
    const group = byYear.get(year);
    if (group) group.push(profile);
    else byYear.set(year, [profile]);
  }

  const inCare = new Set<string>();
  let openReferrals = 0;
  for (const { studentId, status } of referrals) {
    if (!activeIds.has(studentId) || !ACTIVE_REFERRAL_STATUSES.includes(status)) continue;
    openReferrals += 1;
    needsCare.add(studentId);
    if (status === ReferralStatus.ACCEPTED) inCare.add(studentId);
  }

  return {
    totalStudents: profiles.length,
    needsCare: needsCare.size,
    inCare: inCare.size,
    openReferrals,
    risk: countProfileRiskLevels(profiles),
    // ชั้นปีที่ไม่ระบุอยู่ท้ายสุด
    byStudyYear: [...byYear]
      .sort(([left], [right]) => (left ?? Infinity) - (right ?? Infinity))
      .map(([studyYear, group]) => ({
        studyYear, label: getStudyYearLabel(studyYear), totalStudents: group.length, risk: countProfileRiskLevels(group),
      })),
  };
}

/** โหลดผลคัดกรองล่าสุดจากแหล่งเดียวกับแดชบอร์ดผู้บริหาร เพื่อให้ตัวเลขสองหน้าตรงกัน */
export async function loadHomeCareSummary(now = new Date()) {
  const calendar = await loadTermCalendar();
  const year = resolveReportRange({ kind: "year", value: String(academicYearOf(calendar, now)) }, calendar);
  const hospitalCare = await loadHospitalCareIds();
  const [{ profiles }, referrals, { careCoverage }] = await Promise.all([
    loadStudentScreeningProfiles(),
    prisma.caseReferral.findMany({
      where: {
        OR: [{ status: { in: ACTIVE_REFERRAL_STATUSES } }, { id: { in: [...hospitalCare] } }],
        student: { role: Role.STUDENT, isActive: true },
      },
      select: { id: true, studentId: true, status: true },
    }),
    // ตัวชี้วัดปีการศึกษานี้ใช้การคำนวณเดียวกับรายงานตามช่วงเวลา
    loadPeriodReport(year, {}, now),
  ]);
  return { ...buildHomeCareSummary(profiles, referrals.map((row) => ({ studentId: row.studentId, status: shownReferralStatus(row, hospitalCare) }))), careCoverage: { ...careCoverage, label: year.label } };
}
