import { CareProgress, ReferralStatus, ReferralTarget, RiskLevel, Role } from "@prisma/client";
import { bangkokCareDate } from "./care-report-period";
import { loadHospitalCareIds, shownReferralStatus } from "./hospital-outcome";
import { prisma } from "./prisma";
import { bangkokMonthKey, monthsInRange, type ReportRange } from "./report-period";
import { STUDENT_CANCELLED_REASON } from "./student-development-request";
import { listSurveyResultsSince } from "./survey-results";

type Screening = { studentId: string; at: Date; riskLevel: RiskLevel };
type Referral = { studentId: string; at: Date; status: ReferralStatus; target: ReferralTarget; /** นักศึกษายกเลิกเอง */ cancelled?: boolean };
type Contact = { studentId: string; at: Date };

/** ขอบเขตของรายงาน ไม่ระบุคือทุกชั้นปีและทุกหลักสูตร */
type ReportScope = { studyYear?: number; program?: string };

type PeriodSource = {
  students: Array<{ id: string; studyYear: number | null; section?: string | null; program?: string | null }>;
  screenings: Screening[];
  referrals: Referral[];
  followUps: Contact[];
  hospitalReferrals: Contact[];
  consultations: Contact[];
  /** ปัญหาการเรียนหรือการฝึกที่เกิดในช่วงนี้ */
  learningIssues: Contact[];
  /** ความก้าวหน้าที่ผู้เชี่ยวชาญประเมินในบันทึกหลังพบ */
  progress: Array<Contact & { progress: CareProgress }>;
  /** หลักฐานว่าได้รับการดูแล at คือวันล่าสุดที่ยังดูแลอยู่ */
  care: Contact[];
};

const emptyCounts = () => ({
  /** คนที่ประเมินในช่วงนี้ แยกตามผลล่าสุดของช่วง */
  screened: 0, normal: 0, medium: 0, high: 0,
  /** เคสที่เปิดในช่วงนี้ ตามสถานะปัจจุบัน */
  opened: 0, waiting: 0, inCare: 0, closed: 0,
  /** จำนวนครั้งที่เกิดในช่วงนี้ */
  followUps: 0, hospitalReferrals: 0, consultations: 0,
  /** คนที่มีปัญหาการเรียนหรือการฝึกในช่วงนี้ คนหนึ่งนับครั้งเดียว */
  learningIssues: 0,
});

export type PeriodCounts = ReturnType<typeof emptyCounts>;

const RISK_FIELD = { NORMAL: "normal", MEDIUM: "medium", HIGH: "high" } as const;
const PROGRESS_FIELD = { BETTER: "better", SAME: "same", WORSE: "worse" } as const;
const STATUS_FIELD = { PENDING: "waiting", ACCEPTED: "inCare", CLOSED: "closed" } as const;

/** ค่าที่ไม่ระบุอยู่ท้ายสุด */
const yearOrder = ({ studyYear }: { studyYear: number | null }): number => studyYear ?? Number.MAX_SAFE_INTEGER;
const compareYear = (left: { studyYear: number | null }, right: { studyYear: number | null }): number => yearOrder(left) - yearOrder(right);
const compareText = (left: string | null, right: string | null): number =>
  left === right ? 0 : left === null ? 1 : right === null ? -1 : left.localeCompare(right, "th", { numeric: true });

/**
 * OKR 08 ร้อยละของนักศึกษาที่มีปัญหาสุขภาพจิตที่ได้รับการดูแล นับเป็นคน
 * มีปัญหา: ผลล่าสุดของช่วงเสี่ยงปานกลางขึ้นไป หรือมีเคสเปิดในช่วง ไม่นับคำขอที่นักศึกษายกเลิกเอง
 * ได้รับการดูแล: มีผู้รับเคส บันทึกการพูดคุยของอาจารย์ หรือบันทึกหลังพบผู้เชี่ยวชาญ ตั้งแต่วันที่พบปัญหาเป็นต้นไป
 */
export function countCareCoverage(latestScreenings: Iterable<Screening>, referrals: readonly Referral[], care: readonly Contact[]) {
  const since = new Map<string, Date>();
  const mark = ({ studentId, at }: Contact) => {
    const current = since.get(studentId);
    if (!current || at < current) since.set(studentId, at);
  };
  for (const screening of latestScreenings) if (screening.riskLevel !== RiskLevel.NORMAL) mark(screening);
  for (const referral of referrals) if (!referral.cancelled) mark(referral);
  const cared = new Set<string>();
  for (const { studentId, at } of care) {
    const start = since.get(studentId);
    // บันทึกบางชนิดมีเพียงวันที่ จึงเทียบเป็นวันตามเวลาไทย
    if (start && bangkokCareDate(at) >= bangkokCareDate(start)) cared.add(studentId);
  }
  return { students: since.size, cared: cared.size };
}

/** รวมตัวเลขของช่วงที่เลือกแบบไม่ระบุตัวตน ทุกแถวเป็นจำนวน จึงรวมกันได้เท่ากับยอดรวม ระบุขอบเขตเพื่อนับเฉพาะชั้นปีหรือหลักสูตรนั้น */
export function buildPeriodReport(all: PeriodSource, range: Pick<ReportRange, "from" | "to">, scope: ReportScope = {}) {
  const studentOf = new Map(all.students.map((student) => [student.id, student]));
  const inScope = <Item extends { studentId: string }>(items: Item[]) =>
    items.filter(({ studentId }) => {
      const student = studentOf.get(studentId);
      return (scope.studyYear === undefined || student?.studyYear === scope.studyYear)
        && (scope.program === undefined || student?.program === scope.program);
    });
  const source = {
    screenings: inScope(all.screenings), referrals: inScope(all.referrals), followUps: inScope(all.followUps),
    hospitalReferrals: inScope(all.hospitalReferrals), consultations: inScope(all.consultations),
    learningIssues: inScope(all.learningIssues), progress: inScope(all.progress), care: inScope(all.care),
  };
  const overall = emptyCounts();
  const years = new Map<number | null, { studyYear: number | null } & PeriodCounts>();
  const programs = new Map<string | null, { program: string | null } & PeriodCounts>();
  const groups = new Map<string, { studyYear: number | null; section: string | null } & PeriodCounts>();
  const months = new Map(monthsInRange(range).map(({ key, label }) =>
    [key, { month: key, label, screenings: 0, highRisk: 0, referrals: 0, consultations: 0, learningIssues: 0 }]));
  const progress = { better: 0, same: 0, worse: 0 };
  const targets = { counselingCenter: 0, studentDevelopment: 0 };

  const count = (studentId: string, fields: Array<keyof PeriodCounts>) => {
    const student = studentOf.get(studentId);
    const studyYear = student?.studyYear ?? null;
    const program = student?.program?.trim() || null;
    const section = student?.section?.trim() || null;
    // กลุ่ม 1 ของแต่ละชั้นปีเป็นคนละกลุ่มกัน
    const groupKey = `${studyYear ?? ""}|${section ?? ""}`;
    const rows = [
      years.get(studyYear) ?? { studyYear, ...emptyCounts() },
      programs.get(program) ?? { program, ...emptyCounts() },
      groups.get(groupKey) ?? { studyYear, section, ...emptyCounts() },
    ] as const;
    years.set(studyYear, rows[0]);
    programs.set(program, rows[1]);
    groups.set(groupKey, rows[2]);
    for (const field of fields) {
      for (const row of rows) row[field] += 1;
      overall[field] += 1;
    }
  };

  const latest = new Map<string, Screening>();
  for (const item of source.screenings) {
    const month = months.get(bangkokMonthKey(item.at));
    if (month) {
      month.screenings += 1;
      if (item.riskLevel === RiskLevel.HIGH) month.highRisk += 1;
    }
    const previous = latest.get(item.studentId);
    if (!previous || item.at > previous.at) latest.set(item.studentId, item);
  }
  for (const { studentId, riskLevel } of latest.values()) count(studentId, ["screened", RISK_FIELD[riskLevel]]);

  for (const { studentId, at, status, target } of source.referrals) {
    count(studentId, ["opened", STATUS_FIELD[status]]);
    targets[target === ReferralTarget.COUNSELING_CENTER ? "counselingCenter" : "studentDevelopment"] += 1;
    const month = months.get(bangkokMonthKey(at));
    if (month) month.referrals += 1;
  }
  for (const { studentId } of source.followUps) count(studentId, ["followUps"]);
  for (const { studentId } of source.hospitalReferrals) count(studentId, ["hospitalReferrals"]);
  for (const { studentId, at } of source.consultations) {
    count(studentId, ["consultations"]);
    const month = months.get(bangkokMonthKey(at));
    if (month) month.consultations += 1;
  }
  for (const { at } of source.learningIssues) {
    const month = months.get(bangkokMonthKey(at));
    if (month) month.learningIssues += 1;
  }
  for (const studentId of new Set(source.learningIssues.map((issue) => issue.studentId))) count(studentId, ["learningIssues"]);

  // คนหนึ่งนับครั้งเดียวตามผลล่าสุดของช่วง
  const latestProgress = new Map<string, PeriodSource["progress"][number]>();
  for (const item of source.progress) {
    const previous = latestProgress.get(item.studentId);
    if (!previous || item.at >= previous.at) latestProgress.set(item.studentId, item);
  }
  for (const item of latestProgress.values()) progress[PROGRESS_FIELD[item.progress]] += 1;

  return {
    overall,
    careCoverage: countCareCoverage(latest.values(), source.referrals, source.care),
    targets,
    progress,
    byStudyYear: [...years.values()].sort(compareYear),
    byProgram: [...programs.values()].sort((left, right) => compareText(left.program, right.program)),
    byGroup: [...groups.values()].sort((left, right) => compareYear(left, right) || compareText(left.section, right.section)),
    months: [...months.values()],
  };
}

/** โหลดเหตุการณ์ในช่วงที่เลือก ช่วงที่ยังไม่จบแสดงถึงเดือนปัจจุบัน รวมนักศึกษาที่จบหรือปิดบัญชีแล้ว รายงานย้อนหลังจึงไม่ลดลง */
export async function loadPeriodReport(range: ReportRange, { studyYear, program }: ReportScope = {}, now = new Date()) {
  const within = { gte: range.from, lt: range.to };
  const end = now < range.to ? now : range.to;
  const hospitalCare = await loadHospitalCareIds();
  const [students, surveys, assessments, referrals, followUps, hospitalReferrals, consultations, learningIssues, sessions, careRecords, acceptedCases] = await Promise.all([
    prisma.user.findMany({ where: { role: Role.STUDENT }, select: { id: true, studyYear: true, section: true, program: true } }),
    listSurveyResultsSince(range.from, range.to),
    prisma.studentAssessment.findMany({ where: { assessedAt: within }, select: { studentId: true, assessedAt: true, riskLevel: true } }),
    prisma.caseReferral.findMany({
      where: { createdAt: within }, select: { id: true, studentId: true, createdAt: true, status: true, target: true, acceptedByUserId: true, closedReason: true },
    }),
    prisma.caseFollowUp.findMany({ where: { createdAt: within }, select: { createdAt: true, referral: { select: { studentId: true } } } }),
    prisma.caseReferral.findMany({ where: { hospitalReferredAt: within }, select: { studentId: true, hospitalReferredAt: true } }),
    prisma.consultationRequest.findMany({ where: { createdAt: within }, select: { studentId: true, createdAt: true } }),
    prisma.learningIssue.findMany({ where: { occurredAt: within }, select: { studentId: true, occurredAt: true } }),
    prisma.specializedCareRecord.findMany({
      where: { sessionDate: within }, select: { studentId: true, sessionDate: true, progress: true },
      orderBy: [{ sessionDate: "asc" }, { createdAt: "asc" }],
    }),
    prisma.careRecord.findMany({ where: { careDate: within }, select: { studentId: true, careDate: true } }),
    // เคสที่รับไว้ก่อนช่วงนี้และยังดูแลอยู่ในช่วงนับด้วย
    prisma.caseReferral.findMany({
      where: {
        acceptedByUserId: { not: null }, createdAt: { lt: range.to },
        OR: [
          { status: ReferralStatus.ACCEPTED }, { id: { in: [...hospitalCare] } },
          { status: ReferralStatus.CLOSED, updatedAt: { gte: range.from } },
        ],
      },
      select: { id: true, studentId: true, status: true, updatedAt: true },
    }),
  ]);
  return {
    generatedAt: now.toISOString(),
    label: range.label,
    from: range.from.toISOString(),
    to: range.to.toISOString(),
    /** หลักสูตรทั้งหมดในระบบ ใช้เป็นตัวเลือกของรายงาน */
    programs: [...new Set(students.flatMap((student) => student.program ?? []))].sort(compareText),
    ...buildPeriodReport({
      students,
      screenings: [
        ...surveys.map(({ studentId, submittedAt, riskLevel }) => ({ studentId, at: submittedAt, riskLevel })),
        ...assessments.map(({ studentId, assessedAt, riskLevel }) => ({ studentId, at: assessedAt, riskLevel })),
      ],
      referrals: referrals.map(({ id, studentId, createdAt, status, target, acceptedByUserId, closedReason }) => ({
        studentId, at: createdAt, status: shownReferralStatus({ id, status }, hospitalCare), target,
        cancelled: status === ReferralStatus.CLOSED && !acceptedByUserId && Boolean(closedReason?.startsWith(STUDENT_CANCELLED_REASON)),
      })),
      followUps: followUps.map(({ createdAt, referral }) => ({ studentId: referral.studentId, at: createdAt })),
      hospitalReferrals: hospitalReferrals.map(({ studentId, hospitalReferredAt }) => ({ studentId, at: hospitalReferredAt! })),
      consultations: consultations.map(({ studentId, createdAt }) => ({ studentId, at: createdAt })),
      learningIssues: learningIssues.map(({ studentId, occurredAt }) => ({ studentId, at: occurredAt })),
      progress: sessions.flatMap(({ studentId, sessionDate, progress }) => progress ? [{ studentId, at: sessionDate, progress }] : []),
      care: [
        ...sessions.map(({ studentId, sessionDate }) => ({ studentId, at: sessionDate })),
        ...careRecords.map(({ studentId, careDate }) => ({ studentId, at: careDate })),
        ...acceptedCases.map((row) => ({
          studentId: row.studentId, at: shownReferralStatus(row, hospitalCare) === ReferralStatus.ACCEPTED ? end : row.updatedAt,
        })),
      ],
    }, { from: range.from, to: end }, { studyYear, program }),
  };
}
