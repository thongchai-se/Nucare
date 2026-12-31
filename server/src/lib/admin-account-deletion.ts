import { Prisma, PrismaClient, Role } from "@prisma/client";
import { writeAuditLog } from "./audit-log";
import { formatAuditMetadata, getAdminUserAuditMetadata } from "./audit-metadata";
import { hasAssignedRole } from "./roles";
import { isLastActiveAdmin, lockActiveAdminChanges } from "./active-admin-lock";
import { anonymizeStudentAudit } from "./student-erasure";

const studentHistory: Prisma.UserWhereInput[] = [
  { studentAssessments: { some: {} } },
  { studentCareRecords: { some: {} } },
  { studentReferrals: { some: {} } },
  { studentBehaviorRecords: { some: {} } },
  { learningIssues: { some: {} } },
  { studentEmergencyCases: { some: {} } },
  { studentSpecializedCareRecords: { some: {} } },
  { studentAssignments: { some: {} } },
  { studentInstructorAssignments: { some: {} } },
  { studentConsultationRequests: { some: {} } },
  { studentStaffConsultations: { some: {} } },
  { mentalHealthAppointmentsAsStudent: { some: {} } },
  { surveyAssignments: { some: {} } },
  { surveyResponses: { some: {} } },
  { wellnessTrendSummaries: { some: {} } },
  { wellnessTrendHits: { some: {} } },
  { studentChatMemories: { some: {} } },
  { ephemeralChatSessionsAsStudent: { some: {} } },
  { healthDataConsents: { some: {} } },
  { erasureRequests: { some: {} } },
];

type DeleteAccountResult =
  | { outcome: "not-found" | "self" | "last-admin" | "has-records" }
  | { outcome: "deleted"; deletedId: string };

/** ใช้กฎเดียวกันทุกเส้นทางลบบัญชี และล็อกแถวผู้ใช้ก่อนตรวจประวัติที่อ้างถึงบัญชี */
export async function deleteAdminManagedAccount(
  db: Pick<PrismaClient, "$transaction">,
  input: { userId: string; actorUserId: string; studentOnly: boolean; ipAddress?: string | null }
): Promise<DeleteAccountResult> {
  const { userId, actorUserId, studentOnly } = input;
  if (actorUserId === userId) {
    return { outcome: "self" };
  }

  return db.$transaction(async (tx): Promise<DeleteAccountResult> => {
    await lockActiveAdminChanges(tx);
    // FOR UPDATE กันธุรกรรมอื่นเพิ่มแถวที่มี foreign key มายังบัญชีนี้ระหว่างตรวจและลบ
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const account = await tx.user.findUnique({
      where: { id: userId },
      select: {
        id: true, role: true, additionalRoles: true, isActive: true, studentId: true, employeeId: true, email: true,
      },
    });
    if (!account || (studentOnly && account.role !== Role.STUDENT)) {
      return { outcome: "not-found" };
    }

    if (await isLastActiveAdmin(tx, account)) {
      return { outcome: "last-admin" };
    }

    const isStudent = hasAssignedRole(account, Role.STUDENT) || account.studentId !== null;
    const history = await tx.user.findFirst({
      where: {
        id: userId,
        OR: isStudent
          ? [...studentHistory, { receivedAlerts: { some: {} } }]
          : studentHistory,
      },
      select: { id: true },
    });
    // Alert.studentId เป็นข้อมูลกำกับเคสและไม่มี foreign key
    const relatedAlert = !history && await tx.alert.findFirst({
      where: { studentId: userId },
      select: { id: true },
    });
    if (history || relatedAlert) {
      return { outcome: "has-records" };
    }

    if (isStudent) await anonymizeStudentAudit(tx, account);
    await tx.user.delete({ where: { id: userId } });
    const audit = getAdminUserAuditMetadata(account.role);
    await writeAuditLog({
      actorUserId,
      action: audit.actionPrefix + ".delete",
      entityType: audit.entityType,
      entityId: isStudent ? null : userId,
      description: formatAuditMetadata({
        op: "delete",
        role: account.role,
        employeeId: account.employeeId,
      }),
      ipAddress: input.ipAddress,
    }, tx);
    return { outcome: "deleted", deletedId: userId };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}
