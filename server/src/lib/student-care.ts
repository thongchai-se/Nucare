import { AlertStatus, Prisma, Role, type RiskLevel } from "@prisma/client";
import { buildUserHasRoleWhere } from "./roles";
import { normalizeRiskLevel } from "./user-format";

export const STUDENT_CARE_ALERT_SOURCE = "StudentCareCoordination";

export const activeCareStudentWhere = { role: Role.STUDENT, isActive: true } as const;

/** ถ้ามีการมอบหมายที่ยังใช้อยู่มากกว่าหนึ่งรายการ ทุกหน้าต้องแสดงอาจารย์ที่มอบหมายล่าสุดคนเดียวกัน */
export const latestAdvisorAssignmentOrder = [
  { assignedAt: "desc" },
  { id: "desc" },
] satisfies Prisma.StudentAdvisorAssignmentOrderByWithRelationInput[];

export const careAdvisorAssignment = {
  where: {
    isActive: true,
    advisor: { isActive: true, ...buildUserHasRoleWhere(Role.ADVISOR) },
  },
  orderBy: latestAdvisorAssignmentOrder,
  take: 1,
  select: { advisor: { select: { id: true, name: true } } },
} satisfies Prisma.User$studentAssignmentsArgs;

/** ที่ปรึกษาปัจจุบันทุกคน ใช้เมื่อต้องบอกว่าใครจะเห็นข้อความ */
export const allCareAdvisors = { where: careAdvisorAssignment.where, select: careAdvisorAssignment.select } satisfies Prisma.User$studentAssignmentsArgs;

type ScreeningProfile = { id: string; isScreened: boolean; riskLevel: RiskLevel | null; screenedAt: Date | null };

/** ระดับจากผลคัดกรองต่อคน คนที่ยังไม่มีผลจะไม่อยู่ในผลลัพธ์ */
export function summarizeCareScreening(profiles: readonly ScreeningProfile[]) {
  return new Map(profiles.flatMap(({ id, isScreened, riskLevel, screenedAt }) =>
    isScreened && riskLevel ? [[id, { level: normalizeRiskLevel(riskLevel), date: screenedAt }] as const] : []));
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
