import { AlertStatus, Prisma, Role, type RiskLevel } from "@prisma/client";
import { buildUserHasRoleWhere } from "./roles";
import { normalizeRiskLevel } from "./user-format";

export const STUDENT_CARE_ALERT_SOURCE = "StudentCareCoordination";

export const activeCareStudentWhere = { role: Role.STUDENT, isActive: true } as const;

export const careAdvisorAssignment = {
  where: {
    isActive: true,
    advisor: { isActive: true, ...buildUserHasRoleWhere(Role.ADVISOR) },
  },
  orderBy: [{ assignedAt: "desc" }, { id: "desc" }],
  take: 1,
  select: { advisor: { select: { id: true, name: true } } },
} satisfies Prisma.User$studentAssignmentsArgs;

type ScreeningResult = { riskLevel: RiskLevel; date: Date };

/** เลือกระดับจากผลคัดกรองล่าสุดโดยแยกกรณีที่ยังไม่มีผลประเมิน */
export function latestCareScreening(survey?: ScreeningResult, assessment?: ScreeningResult) {
  const latest = survey && (!assessment || survey.date >= assessment.date) ? survey : assessment;
  return latest ? { level: normalizeRiskLevel(latest.riskLevel), date: latest.date } : null;
}

/** จำกัดการเข้าถึงข้อความประสานการดูแลเฉพาะนิสิตที่ยังอยู่ในความดูแลของผู้รับ */
export function careAlertScope(studentIds: string[]): Prisma.AlertWhereInput {
  return {
    OR: [
      { sourceType: null },
      { sourceType: { not: STUDENT_CARE_ALERT_SOURCE } },
      { sourceType: STUDENT_CARE_ALERT_SOURCE, studentId: { in: studentIds } },
    ],
  };
}

/** กันข้อความติดตามซ้ำขณะที่อาจารย์ยังดำเนินการอยู่ */
export const pendingCareReminder = { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] };
