import { Prisma, RiskLevel, Role, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { canAccessStudent, getStudentScopeWhere } from "./access-control";
import {
  hasCrisisWellnessSignal,
  loadWellnessSignalsByStudentId,
  type StudentWellnessSignalDto,
} from "./student-wellness-summary";
import { getLatestSurveyResultsForStudents } from "./survey-results";
import { MAX_STUDY_YEAR, MIN_STUDY_YEAR } from "./study-year";
import {
  formatStudentIdForResponse,
  getUserInitials,
  inferStudyYear,
  normalizeLatestRiskLevel,
} from "./user-format";

export type SensitiveStudentCard = {
  id: string;
  studentId: string | null;
  name: string;
  image: string;
  year: string;
  section: string | null;
  email: string | null;
  phone: string | null;
  guardianPhone: string | null;
  riskLevel: ReturnType<typeof normalizeLatestRiskLevel>;
  lastAssessment: Date | string | null;
  careRecordCount: number;
  behaviorRecordCount: number;
  latestScore: number | null;
  latestInstrument: string | null;
  wellnessSignals: StudentWellnessSignalDto[];
  hasCrisisWellnessSignal: boolean;
  /** ต้องติดต่อโดยเร็ว จากแชทเพื่อน AI หรือคำตอบในผลคัดกรองล่าสุด */
  needsContact: boolean;
};

const studentCardSelect = {
  id: true,
  studentId: true,
  studyYear: true,
  section: true,
  email: true,
  phone: true,
  guardianPhone: true,
  name: true,
  studentAssessments: {
    orderBy: [{ assessedAt: "desc" }, { id: "desc" }],
    take: 1,
    select: {
      riskLevel: true,
      assessedAt: true,
      totalScore: true,
      instrument: true,
    },
  },
  _count: {
    select: {
      studentCareRecords: true,
      studentBehaviorRecords: true,
    },
  },
} satisfies Prisma.UserSelect;

const PAGE_SIZE = 10;
const BATCH_SIZE = 250;
const rosterSelect = {
  id: true,
  studentId: true,
  name: true,
  studyYear: true,
  studentAssessments: studentCardSelect.studentAssessments,
  wellnessTrendSummaries: {
    where: { signalCode: "SELF_HARM_CRISIS", resolvedAt: null },
    take: 1,
    select: { id: true },
  },
} satisfies Prisma.UserSelect;
type RosterRow = Prisma.UserGetPayload<{ select: typeof rosterSelect }>;
type RosterStudent = Pick<SensitiveStudentCard,
  "id" | "studentId" | "name" | "year" | "riskLevel" | "lastAssessment" | "latestScore" | "latestInstrument" | "needsContact"
>;

export const executiveStudentRosterQuery = z.object({
  search: z.string().trim().min(2).max(120).optional(),
  page: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(100_000)).default(1),
  year: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(MIN_STUDY_YEAR).max(MAX_STUDY_YEAR)).optional(),
  risk: z.enum(["all", "high", "medium", "normal", "none", "crisis"]).default("all"),
}).strict();

/** แบ่งหน้ารายชื่อนิสิตสำหรับผู้บริหาร และนับทุกระดับความเสี่ยงจากข้อมูลชุดเดียวกัน */
export async function listExecutiveStudentRoster(
  db: PrismaClient,
  userId: string,
  query: z.infer<typeof executiveStudentRosterQuery>,
) {
  const scope = await getStudentScopeWhere(Role.EXECUTIVE, userId);
  const term = query.search?.replace(/[\\%_]/g, "\\$&");
  const text = { contains: term, mode: "insensitive" as const };
  const where: Prisma.UserWhereInput = {
    ...scope,
    studyYear: query.year === MAX_STUDY_YEAR ? { gte: MAX_STUDY_YEAR } : query.year,
    OR: term ? [{ studentId: text }, { name: text }] : undefined,
  };

  return db.$transaction(async (tx) => {
    const counts = { all: 0, high: 0, medium: 0, normal: 0, none: 0, crisis: 0 };
    const students: RosterStudent[] = [];
    let lastPage: RosterStudent[] = [];
    let total = 0;
    let cursor: string | undefined;
    for (;;) {
      const rows: RosterRow[] = await tx.user.findMany({
        where,
        select: rosterSelect,
        orderBy: [{ studentId: "asc" }, { createdAt: "desc" }, { id: "asc" }],
        take: BATCH_SIZE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      const surveyResults = await getLatestSurveyResultsForStudents(rows.map(({ id }) => id), tx);
      for (const row of rows) {
        const survey = surveyResults.get(row.id);
        const assessment = row.studentAssessments[0];
        const riskLevel = normalizeLatestRiskLevel(survey?.riskLevel ?? assessment?.riskLevel);
        const needsContact = row.wellnessTrendSummaries.length > 0 || survey?.urgent === true;
        counts.all += 1;
        counts[riskLevel] += 1;
        if (needsContact) counts.crisis += 1;
        const matches = query.risk === "all" || (query.risk === "crisis" ? needsContact : riskLevel === query.risk);
        if (!matches) continue;

        const page = Math.floor(total / PAGE_SIZE) + 1;
        if (total % PAGE_SIZE === 0) lastPage = [];
        total += 1;
        const student = {
          id: row.id,
          studentId: formatStudentIdForResponse(row.studentId),
          name: row.name,
          year: inferStudyYear(row.studentId, row.studyYear),
          riskLevel,
          lastAssessment: survey?.assessedAt ?? assessment?.assessedAt ?? null,
          latestScore: survey?.totalScore ?? assessment?.totalScore ?? null,
          latestInstrument: survey?.instrument ?? assessment?.instrument ?? null,
          needsContact,
        };
        lastPage.push(student);
        if (page === query.page) students.push(student);
      }
      if (rows.length < BATCH_SIZE) break;
      cursor = rows[rows.length - 1].id;
    }

    const page = Math.min(query.page, Math.max(1, Math.ceil(total / PAGE_SIZE)));
    return { students: page === query.page ? students : lastPage, total, page, pageSize: PAGE_SIZE, counts };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 20_000 });
}

/** โหลดการ์ดนิสิตจาก DB โดยไม่ตรวจสิทธิ์ — เรียกเฉพาะหลัง authorize แล้ว */
export const loadSensitiveStudentCardById = async (
  db: PrismaClient,
  studentUserId: string
): Promise<"not_found" | SensitiveStudentCard> => {
  const student = await db.user.findFirst({
    where: { id: studentUserId, role: Role.STUDENT, isActive: true },
    select: studentCardSelect,
  });

  if (!student) {
    return "not_found";
  }

  const [latestSurveyByStudentId, wellnessByStudentId] = await Promise.all([
    getLatestSurveyResultsForStudents([student.id]),
    loadWellnessSignalsByStudentId(db, [student.id]),
  ]);
  const latestSurvey = latestSurveyByStudentId.get(student.id);
  const latestAssessment = student.studentAssessments[0] ?? null;
  const wellnessSignals = wellnessByStudentId.get(student.id) ?? [];
  const crisisSignal = hasCrisisWellnessSignal(wellnessSignals);

  return {
    id: student.id,
    studentId: formatStudentIdForResponse(student.studentId),
    name: student.name,
    image: getUserInitials(student.name, "นศ"),
    year: inferStudyYear(student.studentId, student.studyYear),
    section: student.section?.trim() || null,
    email: student.email,
    phone: student.phone,
    guardianPhone: student.guardianPhone,
    riskLevel: normalizeLatestRiskLevel(latestSurvey?.riskLevel ?? latestAssessment?.riskLevel),
    lastAssessment: latestSurvey?.assessedAt ?? latestAssessment?.assessedAt ?? null,
    careRecordCount: student._count.studentCareRecords,
    behaviorRecordCount: student._count.studentBehaviorRecords,
    latestScore: latestSurvey?.totalScore ?? latestAssessment?.totalScore ?? null,
    latestInstrument: latestSurvey?.instrument ?? latestAssessment?.instrument ?? null,
    wellnessSignals,
    hasCrisisWellnessSignal: crisisSignal,
    needsContact: crisisSignal || latestSurvey?.urgent === true,
  };
};

/** รายละเอียดนิสิตรายคน (ผลละเอียดอ่อน) หลังผ่าน canAccessStudent */
export const getSensitiveStudentCard = async (
  db: PrismaClient,
  role: Role | Role[],
  userId: string,
  studentUserId: string
): Promise<"forbidden" | "not_found" | SensitiveStudentCard> => {
  const allowed = await canAccessStudent(role, userId, studentUserId);
  if (!allowed) {
    return "forbidden";
  }

  return loadSensitiveStudentCardById(db, studentUserId);
};
