import {
  ConsultationRequestStatus,
  EmergencyCaseStatus,
  ReferralStatus,
  RiskLevel,
  Role,
  SurveyStatus,
} from "@prisma/client";
import { loadHospitalCareIds, shownReferralStatus } from "./hospital-outcome";
import { prisma } from "./prisma";
import { getGhq28DistressLevel, Ghq28DistressLevel } from "./survey-scoring";
import { getLatestSurveyResultsForStudents, listSurveyResultsSince } from "./survey-results";
import { clampStudyYear } from "./study-year";

export type DistressCounts = {
  NORMAL: number;
  MILD: number;
  MODERATE: number;
  SEVERE: number;
  /** คัดกรองแล้วด้วยแบบอื่นที่ไม่ใช่ GHQ-28 จึงไม่มีระดับความทุกข์ แต่ไม่นับว่ายังไม่ประเมิน */
  otherTool: number;
  unscreened: number;
};

export type RiskCounts = {
  NORMAL: number;
  MEDIUM: number;
  HIGH: number;
  unscreened: number;
};

export type CommonIssueItem = {
  label: string;
  count: number;
  percent: number;
};

export type TrendItem = {
  month: string;
  label: string;
  screened: number;
  highRisk: number;
  referrals: number;
  sos: number;
};

export type SectionStat = {
  section: string;
  totalStudents: number;
  screenedPercent: number;
  highRiskPercent: number;
};

export type ExecutiveOperationsStats = {
  avgConsultationResponseHours: number | null;
  caseClosureRate: number | null;
  openReferrals: number;
  openSos: number;
};

export type StudyYearBucket = {
  studyYear: number | null;
  label: string;
  totalStudents: number;
  screenedCount: number;
  screenedPercent: number;
  distressCounts: DistressCounts;
  riskCounts: RiskCounts;
  highRiskPercent: number;
  avgGhq28Score: number | null;
  commonIssues: CommonIssueItem[];
  trends: TrendItem[];
  sections: SectionStat[];
  /** สถิติปฏิบัติการของบัคเก็ตนี้ (กรองตามชั้นปีแล้ว) */
  operations: ExecutiveOperationsStats;
};

export type ExecutiveDashboardPayload = {
  generatedAt: string;
  activeSurvey: { id: string; title: string } | null;
  overall: StudyYearBucket;
  byStudyYear: StudyYearBucket[];
  operations: ExecutiveOperationsStats;
};

export type StudentScreeningProfile = {
  id: string;
  studyYear: number | null;
  section: string | null;
  isScreened: boolean;
  riskLevel: RiskLevel | null;
  distressLevel: Ghq28DistressLevel | null;
  ghq28Score: number | null;
  screenedAt: Date | null;
};

type ConsultationRecord = {
  topic: string;
  createdAt: Date;
  acceptedAt: Date | null;
  status: ConsultationRequestStatus;
  studentStudyYear: number | null;
};

type ReferralRecord = {
  createdAt: Date;
  status: ReferralStatus;
  studentStudyYear: number | null;
};

type EmergencyRecord = {
  openedAt: Date;
  status: EmergencyCaseStatus;
  studentStudyYear: number | null;
};

type ScreeningEvent = {
  at: Date;
  studentId: string;
  studentStudyYear: number | null;
  riskLevel: RiskLevel;
};

const TREND_MONTH_COUNT = 6;

const COMMON_ISSUE_LABELS = [
  "ปัญหาการเรียน / ฝึกปฏิบัติ",
  "ความสัมพันธ์และครอบครัว",
  "ปัญหาการเงิน",
  "ปัญหาสุขภาพจิต",
  "อื่นๆ",
] as const;

const CONSULTATION_TOPIC_MAP: Record<string, (typeof COMMON_ISSUE_LABELS)[number]> = {
  "การเรียนและผลการเรียน": "ปัญหาการเรียน / ฝึกปฏิบัติ",
  "การฝึกปฏิบัติ/ขึ้นวอร์ด": "ปัญหาการเรียน / ฝึกปฏิบัติ",
  "ความสัมพันธ์และครอบครัว": "ความสัมพันธ์และครอบครัว",
  "ทุนการศึกษาและค่าใช้จ่าย": "ปัญหาการเงิน",
  "สุขภาพใจและความเครียด": "ปัญหาสุขภาพจิต",
  "การปรับตัวในมหาวิทยาลัย": "อื่นๆ",
  "อื่น ๆ": "อื่นๆ",
};

export const getStudyYearLabel = (studyYear: number | null): string => {
  if (studyYear === null || !Number.isFinite(studyYear) || studyYear < 1) {
    return "ไม่ระบุ";
  }

  return `ชั้นปีที่ ${clampStudyYear(studyYear)}`;
};

export const normalizeStudyYearKey = (studyYear: number | null): number | null => {
  if (studyYear === null || !Number.isFinite(studyYear) || studyYear < 1) {
    return null;
  }

  return clampStudyYear(studyYear);
};

export const mapConsultationTopicToIssueLabel = (topic: string): (typeof COMMON_ISSUE_LABELS)[number] =>
  CONSULTATION_TOPIC_MAP[topic.trim()] ?? "อื่นๆ";

export const createEmptyDistressCounts = (): DistressCounts => ({
  NORMAL: 0,
  MILD: 0,
  MODERATE: 0,
  SEVERE: 0,
  otherTool: 0,
  unscreened: 0,
});

export const createEmptyRiskCounts = (): RiskCounts => ({
  NORMAL: 0,
  MEDIUM: 0,
  HIGH: 0,
  unscreened: 0,
});

export const mergeStudentScreeningProfile = (input: {
  id: string;
  studyYear: number | null;
  section: string | null;
  surveyResult?: {
    totalScore: number | null;
    riskLevel: RiskLevel;
    assessedAt: Date;
    isGhq28: boolean;
    /** ผล GHQ-28 ล่าสุดของคนที่ทำแบบอื่นต่อ */
    ghq28?: { totalScore: number; symptomScore: number | null; riskLevel: RiskLevel } | null;
  } | null;
  latestAssessment?: {
    riskLevel: RiskLevel;
    assessedAt: Date;
  } | null;
}): StudentScreeningProfile => {
  const { surveyResult, latestAssessment } = input;

  if (surveyResult) {
    // คนที่ GHQ-28 สูงต้องทำแบบอื่นต่อ จึงใช้คะแนน GHQ-28 ของเขาด้วย ไม่เช่นนั้นค่าเฉลี่ยจะเหลือแต่คนที่คะแนนต่ำ
    const ghq28 = surveyResult.isGhq28 ? surveyResult : surveyResult.ghq28 ?? null;
    const distress = ghq28 ? getGhq28DistressLevel(ghq28.totalScore, ghq28.riskLevel)?.level ?? null : null;

    return {
      id: input.id,
      studyYear: input.studyYear,
      section: input.section,
      isScreened: true,
      riskLevel: surveyResult.riskLevel,
      distressLevel: distress,
      // เฉลี่ยแบบเต็ม 28 ให้เทียบกับเกณฑ์ 6 ได้ ผลเก่าที่แปลงไม่ได้ไม่นำมาเฉลี่ย
      ghq28Score: surveyResult.ghq28?.symptomScore ?? null,
      screenedAt: surveyResult.assessedAt,
    };
  }

  if (latestAssessment) {
    return {
      id: input.id,
      studyYear: input.studyYear,
      section: input.section,
      isScreened: true,
      riskLevel: latestAssessment.riskLevel,
      distressLevel: null,
      ghq28Score: null,
      screenedAt: latestAssessment.assessedAt,
    };
  }

  return {
    id: input.id,
    studyYear: input.studyYear,
    section: input.section,
    isScreened: false,
    riskLevel: null,
    distressLevel: null,
    ghq28Score: null,
    screenedAt: null,
  };
};

export const aggregateCommonIssues = (topics: string[]): CommonIssueItem[] => {
  const counts = new Map<string, number>();
  COMMON_ISSUE_LABELS.forEach((label) => counts.set(label, 0));

  topics.forEach((topic) => {
    const label = mapConsultationTopicToIssueLabel(topic);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  });

  const total = topics.length;
  return COMMON_ISSUE_LABELS.map((label) => {
    const count = counts.get(label) ?? 0;
    return {
      label,
      count,
      percent: total === 0 ? 0 : Math.round((count / total) * 100),
    };
  }).filter((item) => item.count > 0 || total === 0);
};

const matchesStudyYearFilter = (
  studyYear: number | null,
  filterStudyYear: number | null | "ALL"
): boolean => {
  if (filterStudyYear === "ALL") {
    return true;
  }

  return normalizeStudyYearKey(studyYear) === filterStudyYear;
};

export const buildTrendMonths = (now: Date = new Date()): { month: string; label: string }[] => {
  const months: { month: string; label: string }[] = [];

  for (let offset = TREND_MONTH_COUNT - 1; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const label = new Intl.DateTimeFormat("th-TH", { month: "short" }).format(date);
    months.push({ month, label });
  }

  return months;
};

const isSameMonth = (value: Date, monthKey: string): boolean => {
  const month = `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}`;
  return month === monthKey;
};

export const buildTrendItems = (input: {
  screeningEvents: ScreeningEvent[];
  referrals: ReferralRecord[];
  emergencies: EmergencyRecord[];
  filterStudyYear?: number | null | "ALL";
  now?: Date;
}): TrendItem[] => {
  const now = input.now ?? new Date();
  const filterStudyYear = input.filterStudyYear ?? "ALL";

  return buildTrendMonths(now).map(({ month, label }) => {
    const screened = input.screeningEvents.filter(
      (event) =>
        isSameMonth(event.at, month) &&
        matchesStudyYearFilter(event.studentStudyYear, filterStudyYear)
    ).length;

    const highRisk = input.screeningEvents.filter(
      (event) =>
        event.riskLevel === RiskLevel.HIGH &&
        isSameMonth(event.at, month) &&
        matchesStudyYearFilter(event.studentStudyYear, filterStudyYear)
    ).length;

    const referrals = input.referrals.filter(
      (referral) =>
        isSameMonth(referral.createdAt, month) &&
        matchesStudyYearFilter(referral.studentStudyYear, filterStudyYear)
    ).length;

    const sos = input.emergencies.filter(
      (emergency) =>
        isSameMonth(emergency.openedAt, month) &&
        matchesStudyYearFilter(emergency.studentStudyYear, filterStudyYear)
    ).length;

    return { month, label, screened, highRisk, referrals, sos };
  });
};

/** สัดส่วนเทียบกับคนที่ประเมินแล้ว คนที่ยังไม่ประเมินต้องไม่ทำให้ความเสี่ยงดูต่ำลง */
const getScreenedShare = (count: number, screenedCount: number): number =>
  screenedCount === 0 ? 0 : Math.round((count / screenedCount) * 100);

export const buildSectionStats = (
  profiles: StudentScreeningProfile[],
  filterStudyYear: number | null | "ALL" = "ALL"
): SectionStat[] => {
  const filtered = profiles.filter((profile) =>
    matchesStudyYearFilter(profile.studyYear, filterStudyYear)
  );

  const sectionMap = new Map<string, StudentScreeningProfile[]>();
  filtered.forEach((profile) => {
    const section = profile.section?.trim() || "ไม่ระบุ";
    const bucket = sectionMap.get(section) ?? [];
    bucket.push(profile);
    sectionMap.set(section, bucket);
  });

  return [...sectionMap.entries()]
    .map(([section, students]) => {
      const screened = students.filter((student) => student.isScreened);
      const highRisk = screened.filter((student) => student.riskLevel === RiskLevel.HIGH);

      return {
        section,
        totalStudents: students.length,
        screenedPercent:
          students.length === 0 ? 0 : Math.round((screened.length / students.length) * 100),
        highRiskPercent:
          getScreenedShare(highRisk.length, screened.length),
      };
    })
    .sort((left, right) => right.totalStudents - left.totalStudents);
};

export const buildStudyYearBucket = (input: {
  studyYear: number | null;
  filterStudyYear: number | null | "ALL";
  profiles: StudentScreeningProfile[];
  consultations: ConsultationRecord[];
  referrals: ReferralRecord[];
  emergencies: EmergencyRecord[];
  screeningEvents: ScreeningEvent[];
  now?: Date;
}): StudyYearBucket => {
  const { filterStudyYear } = input;

  const profiles = input.profiles.filter((profile) =>
    matchesStudyYearFilter(profile.studyYear, filterStudyYear)
  );

  const distressCounts = createEmptyDistressCounts();
  const riskCounts = createEmptyRiskCounts();
  let ghq28ScoreTotal = 0;
  let ghq28ScoreCount = 0;

  profiles.forEach((profile) => {
    if (!profile.isScreened) {
      distressCounts.unscreened += 1;
      riskCounts.unscreened += 1;
      return;
    }

    if (profile.distressLevel) {
      distressCounts[profile.distressLevel] += 1;
    } else {
      distressCounts.otherTool += 1;
    }

    if (profile.riskLevel) {
      riskCounts[profile.riskLevel] += 1;
    } else {
      riskCounts.unscreened += 1;
    }

    if (typeof profile.ghq28Score === "number" && Number.isFinite(profile.ghq28Score)) {
      ghq28ScoreTotal += profile.ghq28Score;
      ghq28ScoreCount += 1;
    }
  });

  const screenedCount = profiles.filter((profile) => profile.isScreened).length;
  const highRiskCount = profiles.filter((profile) => profile.riskLevel === RiskLevel.HIGH).length;

  const filteredConsultations = input.consultations.filter((consultation) =>
    matchesStudyYearFilter(consultation.studentStudyYear, filterStudyYear)
  );
  const filteredReferrals = input.referrals.filter((referral) =>
    matchesStudyYearFilter(referral.studentStudyYear, filterStudyYear)
  );
  const filteredEmergencies = input.emergencies.filter((emergency) =>
    matchesStudyYearFilter(emergency.studentStudyYear, filterStudyYear)
  );

  return {
    studyYear: input.studyYear,
    label: filterStudyYear === "ALL" ? "ภาพรวมทั้งคณะ" : getStudyYearLabel(input.studyYear),
    totalStudents: profiles.length,
    screenedCount,
    screenedPercent:
      profiles.length === 0 ? 0 : Math.round((screenedCount / profiles.length) * 100),
    distressCounts,
    riskCounts,
    highRiskPercent:
      getScreenedShare(highRiskCount, screenedCount),
    avgGhq28Score: ghq28ScoreCount === 0 ? null : Math.round(ghq28ScoreTotal / ghq28ScoreCount),
    commonIssues: aggregateCommonIssues(filteredConsultations.map((consultation) => consultation.topic)),
    trends: buildTrendItems({
      screeningEvents: input.screeningEvents,
      referrals: input.referrals,
      emergencies: input.emergencies,
      filterStudyYear,
      now: input.now,
    }),
    sections: buildSectionStats(input.profiles, filterStudyYear),
    operations: buildOperationsStats({
      consultations: filteredConsultations,
      referrals: filteredReferrals,
      emergencies: filteredEmergencies,
    }),
  };
};

export const buildStudyYearBuckets = (input: {
  profiles: StudentScreeningProfile[];
  consultations: ConsultationRecord[];
  referrals: ReferralRecord[];
  emergencies: EmergencyRecord[];
  screeningEvents: ScreeningEvent[];
  now?: Date;
}): { overall: StudyYearBucket; byStudyYear: StudyYearBucket[] } => {
  const studyYears = new Set<number | null>();
  input.profiles.forEach((profile) => {
    studyYears.add(normalizeStudyYearKey(profile.studyYear));
  });

  const orderedYears = [...studyYears].sort((left, right) => {
    if (left === null) {
      return 1;
    }

    if (right === null) {
      return -1;
    }

    return left - right;
  });

  const byStudyYear = orderedYears.map((studyYear) =>
    buildStudyYearBucket({
      studyYear,
      filterStudyYear: studyYear,
      profiles: input.profiles,
      consultations: input.consultations,
      referrals: input.referrals,
      emergencies: input.emergencies,
      screeningEvents: input.screeningEvents,
      now: input.now,
    })
  );

  const overall = buildStudyYearBucket({
    studyYear: null,
    filterStudyYear: "ALL",
    profiles: input.profiles,
    consultations: input.consultations,
    referrals: input.referrals,
    emergencies: input.emergencies,
    screeningEvents: input.screeningEvents,
    now: input.now,
  });

  return { overall, byStudyYear };
};

/** สรุปตัวชี้วัดปฏิบัติการจากรายการเคสที่กรองแล้ว */
export const buildOperationsStats = (input: {
  consultations: Array<{ status: ConsultationRequestStatus; createdAt: Date; acceptedAt: Date | null }>;
  referrals: Array<{ status: ReferralStatus }>;
  emergencies: Array<{ status: EmergencyCaseStatus }>;
}): ExecutiveOperationsStats => {
  const acceptedConsultations = input.consultations.filter(
    (consultation) => consultation.acceptedAt !== null
  );

  const responseHours = acceptedConsultations
    .map((consultation) => {
      if (!consultation.acceptedAt) {
        return null;
      }

      const diffMs = consultation.acceptedAt.getTime() - consultation.createdAt.getTime();
      return diffMs >= 0 ? diffMs / (1000 * 60 * 60) : null;
    })
    .filter((value): value is number => value !== null);

  const avgConsultationResponseHours =
    responseHours.length === 0
      ? null
      : Math.round((responseHours.reduce((sum, value) => sum + value, 0) / responseHours.length) * 10) /
        10;

  const closedReferrals = input.referrals.filter(
    (referral) => referral.status === ReferralStatus.CLOSED
  ).length;
  const closedConsultations = input.consultations.filter(
    (consultation) => consultation.status === ConsultationRequestStatus.CLOSED
  ).length;
  const resolvedEmergencies = input.emergencies.filter(
    (emergency) => emergency.status === EmergencyCaseStatus.RESOLVED
  ).length;

  const totalCases = input.referrals.length + input.consultations.length + input.emergencies.length;
  const closedCases = closedReferrals + closedConsultations + resolvedEmergencies;

  return {
    avgConsultationResponseHours,
    caseClosureRate: totalCases === 0 ? null : Math.round((closedCases / totalCases) * 100),
    openReferrals: input.referrals.filter((referral) => referral.status !== ReferralStatus.CLOSED)
      .length,
    openSos: input.emergencies.filter((emergency) => emergency.status !== EmergencyCaseStatus.RESOLVED)
      .length,
  };
};

/** ขอบเขตย้อนหลังสำหรับเคส/นัดบนแดชบอร์ดผู้บริหาร — ลด payload บนเซิร์ฟเวอร์จำกัด */
const EXECUTIVE_CASE_LOOKBACK_MS = 730 * 24 * 60 * 60 * 1000;

/**
 * โหลดผลคัดกรองล่าสุดของนักศึกษาที่ใช้งานอยู่ทุกคน เป็นแหล่งเดียวของตัวเลขกลุ่มเสี่ยง
 * ที่ผู้บริหาร แอดมิน และงานพัฒนานักศึกษาใช้ร่วมกัน เพื่อให้ทุกหน้าตรงกัน
 * ใช้ผลล่าสุดของแต่ละคนเสมอ ตัวเลขจึงไม่หายเมื่อปิดรอบหรือเปิดแบบอื่น
 */
export const loadStudentScreeningProfiles = async (now: Date = new Date()) => {
  const caseSince = new Date(now.getTime() - EXECUTIVE_CASE_LOOKBACK_MS);

  const [students, assessments] = await Promise.all([
      prisma.user.findMany({
        where: {
          role: Role.STUDENT,
          isActive: true,
        },
        select: {
          id: true,
          studyYear: true,
          section: true,
        },
        orderBy: [{ studyYear: "asc" }, { createdAt: "asc" }],
      }),
      prisma.studentAssessment.findMany({
        where: { assessedAt: { gte: caseSince } },
        orderBy: [{ assessedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        select: {
          studentId: true,
          riskLevel: true,
          assessedAt: true,
        },
      }),
  ]);
  const latestSurveyByStudentId = await getLatestSurveyResultsForStudents(students.map(({ id }) => id));

  const latestAssessmentByStudentId = new Map<
    string,
    { riskLevel: RiskLevel; assessedAt: Date }
  >();
  assessments.forEach((assessment) => {
    if (!latestAssessmentByStudentId.has(assessment.studentId)) {
      latestAssessmentByStudentId.set(assessment.studentId, {
        riskLevel: assessment.riskLevel,
        assessedAt: assessment.assessedAt,
      });
    }
  });

  const profiles = students.map((student) =>
    mergeStudentScreeningProfile({
      id: student.id,
      studyYear: student.studyYear,
      section: student.section,
      surveyResult: latestSurveyByStudentId.get(student.id) ?? null,
      latestAssessment: latestAssessmentByStudentId.get(student.id) ?? null,
    })
  );

  return { students, assessments, profiles };
};

/** นับระดับความเสี่ยงจากโปรไฟล์คัดกรอง (คนที่ยังไม่คัดกรองนับแยก) */
export const countProfileRiskLevels = (profiles: StudentScreeningProfile[]): RiskCounts => {
  const counts = createEmptyRiskCounts();
  for (const profile of profiles) {
    if (profile.isScreened && profile.riskLevel) {
      counts[profile.riskLevel] += 1;
    } else {
      counts.unscreened += 1;
    }
  }
  return counts;
};

export const buildExecutiveDashboardStats = async (): Promise<ExecutiveDashboardPayload> => {
  const now = new Date();
  const caseSince = new Date(now.getTime() - EXECUTIVE_CASE_LOOKBACK_MS);

  const [screening, surveyResults, activeSurvey, hospitalCare, consultations, referrals, emergencies] = await Promise.all([
      loadStudentScreeningProfiles(now),
      listSurveyResultsSince(new Date(now.getFullYear(), now.getMonth() - (TREND_MONTH_COUNT - 1), 1)),
      prisma.survey.findFirst({
        where: {
          status: SurveyStatus.PUBLISHED,
          isActive: true,
          OR: [{ startsAt: null }, { startsAt: { lte: now } }],
          AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] }],
        },
        orderBy: [{ startsAt: "desc" }, { updatedAt: "desc" }],
        select: { id: true, title: true },
      }),
      loadHospitalCareIds(),
      prisma.consultationRequest.findMany({
        where: { createdAt: { gte: caseSince } },
        select: {
          topic: true,
          createdAt: true,
          acceptedAt: true,
          status: true,
          student: {
            select: {
              studyYear: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.caseReferral.findMany({
        where: { createdAt: { gte: caseSince } },
        select: {
          id: true,
          createdAt: true,
          status: true,
          student: {
            select: {
              studyYear: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.emergencyCase.findMany({
        where: { openedAt: { gte: caseSince } },
        select: {
          openedAt: true,
          status: true,
          student: {
            select: {
              studyYear: true,
            },
          },
        },
        orderBy: { openedAt: "desc" },
      }),
  ]);
  const { students, assessments, profiles } = screening;

  const studentStudyYearById = new Map(
    students.map((student) => [student.id, normalizeStudyYearKey(student.studyYear)])
  );

  const screeningEvents: ScreeningEvent[] = [];

  // นับทุกครั้งที่ประเมินเพื่อกราฟแนวโน้มรายเดือน (ไม่ตัดเหลือแค่ล่าสุด)
  assessments.forEach((assessment) => {
    screeningEvents.push({
      at: assessment.assessedAt,
      studentId: assessment.studentId,
      studentStudyYear: studentStudyYearById.get(assessment.studentId) ?? null,
      riskLevel: assessment.riskLevel,
    });
  });

  surveyResults.forEach((result) => {
    screeningEvents.push({
      at: result.submittedAt,
      studentId: result.studentId,
      studentStudyYear: studentStudyYearById.get(result.studentId) ?? null,
      riskLevel: result.riskLevel,
    });
  });

  const consultationRecords: ConsultationRecord[] = consultations.map((consultation) => ({
    topic: consultation.topic,
    createdAt: consultation.createdAt,
    acceptedAt: consultation.acceptedAt,
    status: consultation.status,
    studentStudyYear: normalizeStudyYearKey(consultation.student.studyYear),
  }));

  const referralRecords: ReferralRecord[] = referrals.map((referral) => ({
    createdAt: referral.createdAt,
    status: shownReferralStatus(referral, hospitalCare),
    studentStudyYear: normalizeStudyYearKey(referral.student.studyYear),
  }));

  const emergencyRecords: EmergencyRecord[] = emergencies.map((emergency) => ({
    openedAt: emergency.openedAt,
    status: emergency.status,
    studentStudyYear: normalizeStudyYearKey(emergency.student.studyYear),
  }));

  const { overall, byStudyYear } = buildStudyYearBuckets({
    profiles,
    consultations: consultationRecords,
    referrals: referralRecords,
    emergencies: emergencyRecords,
    screeningEvents,
    now,
  });

  return {
    generatedAt: now.toISOString(),
    activeSurvey,
    overall,
    byStudyYear,
    operations: overall.operations,
  };
};
