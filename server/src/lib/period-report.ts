import { CareProgress, ReferralStatus, ReferralTarget, RiskLevel, Role } from "@prisma/client";
import { prisma } from "./prisma";
import { bangkokMonthKey, monthsInRange, type ReportRange } from "./report-period";
import { listSurveyResultsSince } from "./survey-results";

type Screening = { studentId: string; at: Date; riskLevel: RiskLevel };
type Referral = { studentId: string; at: Date; status: ReferralStatus; target: ReferralTarget };
type Contact = { studentId: string; at: Date };

type PeriodSource = {
  students: Array<{ id: string; studyYear: number | null }>;
  screenings: Screening[];
  referrals: Referral[];
  followUps: Contact[];
  hospitalReferrals: Contact[];
  consultations: Contact[];
  /** ปัญหาการเรียนหรือการฝึกที่เกิดในช่วงนี้ */
  learningIssues: Contact[];
  /** ความก้าวหน้าที่ผู้เชี่ยวชาญประเมินในบันทึกหลังพบ */
  progress: Array<Contact & { progress: CareProgress }>;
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

/** รวมตัวเลขของช่วงที่เลือกแบบไม่ระบุตัวตน ทุกแถวเป็นจำนวน จึงรวมกันได้เท่ากับยอดรวม ระบุชั้นปีเพื่อนับเฉพาะชั้นปีนั้น */
export function buildPeriodReport(all: PeriodSource, range: Pick<ReportRange, "from" | "to">, studyYear?: number) {
  const yearOf = new Map(all.students.map((student) => [student.id, student.studyYear]));
  const inScope = <Item extends { studentId: string }>(items: Item[]) =>
    studyYear === undefined ? items : items.filter(({ studentId }) => yearOf.get(studentId) === studyYear);
  const source = {
    screenings: inScope(all.screenings), referrals: inScope(all.referrals), followUps: inScope(all.followUps),
    hospitalReferrals: inScope(all.hospitalReferrals), consultations: inScope(all.consultations),
    learningIssues: inScope(all.learningIssues), progress: inScope(all.progress),
  };
  const overall = emptyCounts();
  const years = new Map<number | null, PeriodCounts>();
  const months = new Map(monthsInRange(range).map(({ key, label }) =>
    [key, { month: key, label, screenings: 0, highRisk: 0, referrals: 0, consultations: 0, learningIssues: 0 }]));
  const progress = { better: 0, same: 0, worse: 0 };
  const targets = { counselingCenter: 0, studentDevelopment: 0 };

  const count = (studentId: string, fields: Array<keyof PeriodCounts>) => {
    const year = yearOf.get(studentId) ?? null;
    const row = years.get(year) ?? emptyCounts();
    years.set(year, row);
    for (const field of fields) {
      row[field] += 1;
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
    targets,
    progress,
    byStudyYear: [...years]
      .map(([year, counts]) => ({ studyYear: year, ...counts }))
      .sort((left, right) => (left.studyYear ?? Infinity) - (right.studyYear ?? Infinity)),
    months: [...months.values()],
  };
}

/** โหลดเหตุการณ์ในช่วงที่เลือก ช่วงที่ยังไม่จบแสดงถึงเดือนปัจจุบัน รวมนักศึกษาที่จบหรือปิดบัญชีแล้ว รายงานย้อนหลังจึงไม่ลดลง */
export async function loadPeriodReport(range: ReportRange, studyYear?: number, now = new Date()) {
  const within = { gte: range.from, lt: range.to };
  const [students, surveys, assessments, referrals, followUps, hospitalReferrals, consultations, learningIssues, progress] = await Promise.all([
    prisma.user.findMany({ where: { role: Role.STUDENT }, select: { id: true, studyYear: true } }),
    listSurveyResultsSince(range.from, range.to),
    prisma.studentAssessment.findMany({ where: { assessedAt: within }, select: { studentId: true, assessedAt: true, riskLevel: true } }),
    prisma.caseReferral.findMany({ where: { createdAt: within }, select: { studentId: true, createdAt: true, status: true, target: true } }),
    prisma.caseFollowUp.findMany({ where: { createdAt: within }, select: { createdAt: true, referral: { select: { studentId: true } } } }),
    prisma.caseReferral.findMany({ where: { hospitalReferredAt: within }, select: { studentId: true, hospitalReferredAt: true } }),
    prisma.consultationRequest.findMany({ where: { createdAt: within }, select: { studentId: true, createdAt: true } }),
    prisma.learningIssue.findMany({ where: { occurredAt: within }, select: { studentId: true, occurredAt: true } }),
    prisma.specializedCareRecord.findMany({
      where: { sessionDate: within, progress: { not: null } }, select: { studentId: true, sessionDate: true, progress: true },
      orderBy: [{ sessionDate: "asc" }, { createdAt: "asc" }],
    }),
  ]);
  return {
    generatedAt: now.toISOString(),
    label: range.label,
    from: range.from.toISOString(),
    to: range.to.toISOString(),
    ...buildPeriodReport({
      students,
      screenings: [
        ...surveys.map(({ studentId, submittedAt, riskLevel }) => ({ studentId, at: submittedAt, riskLevel })),
        ...assessments.map(({ studentId, assessedAt, riskLevel }) => ({ studentId, at: assessedAt, riskLevel })),
      ],
      referrals: referrals.map(({ createdAt, ...referral }) => ({ ...referral, at: createdAt })),
      followUps: followUps.map(({ createdAt, referral }) => ({ studentId: referral.studentId, at: createdAt })),
      hospitalReferrals: hospitalReferrals.map(({ studentId, hospitalReferredAt }) => ({ studentId, at: hospitalReferredAt! })),
      consultations: consultations.map(({ studentId, createdAt }) => ({ studentId, at: createdAt })),
      learningIssues: learningIssues.map(({ studentId, occurredAt }) => ({ studentId, at: occurredAt })),
      progress: progress.map((record) => ({ studentId: record.studentId, at: record.sessionDate, progress: record.progress! })),
    }, { from: range.from, to: now < range.to ? now : range.to }, studyYear),
  };
}
