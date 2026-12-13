import { CareTeacherKind, Prisma, Role } from "@prisma/client";
import { buildUserHasRoleWhere } from "./roles";

const activeAdvisee = { isActive: true, student: { role: Role.STUDENT, isActive: true } } satisfies Prisma.StudentAdvisorAssignmentWhereInput;
const staffRole = buildUserHasRoleWhere(Role.ADVISOR);

/** จำกัดการนัดให้เลือกที่ปรึกษาของตนหรืออาจารย์ผู้สอนตามกลุ่มที่ขอ */
export function consultationTeacherWhere(studentId: string, kind: CareTeacherKind): Prisma.UserWhereInput {
  return {
    isActive: true,
    ...staffRole,
    advisorAssignments: kind === CareTeacherKind.INSTRUCTOR
      ? { none: activeAdvisee }
      : { some: { studentId, isActive: true } },
  };
}

/** เก็บประเภทของผู้สร้างเคสตามการมอบหมาย ณ เวลาที่บันทึก */
export async function resolveReferralSenderKind(tx: Prisma.TransactionClient, userId: string): Promise<CareTeacherKind | null> {
  const teacher = await tx.user.findFirst({
    where: { id: userId, ...staffRole },
    select: { advisorAssignments: { where: activeAdvisee, take: 1, select: { id: true } } },
  });
  if (!teacher) return null;
  return teacher.advisorAssignments.length ? CareTeacherKind.ADVISOR : CareTeacherKind.INSTRUCTOR;
}
