import { ErasureRequestStatus, Prisma, Role } from "@prisma/client";
import { writeAuditLog } from "./audit-log";
import { logger } from "./logger";
import { lockPrivacyAccount } from "./health-data-consent";
import { deleteAccountProfileFiles } from "./account-profile-storage";
import { uploadOwnerKey } from "./upload-storage";

type StudentIdentity = { id: string; studentId: string | null; email: string | null };
type Reviewer = { actorUserId: string; ipAddress: string | null };
type Decision = { status: "APPROVED" } | { status: "REJECTED"; reason: string };
type ReviewResult =
  | { outcome: "not-found" | "conflict" | "ineligible" }
  | { outcome: "reviewed"; profileCleanupKey: string | null };

/** ตรวจว่าการลบทั้งบัญชีจะไม่ลบบัญชีที่ยังมีบทบาทบุคลากร */
export function isStudentErasureAccount(account: { role: Role; additionalRoles: Role[]; employeeId: string | null }) {
  return account.role === Role.STUDENT && account.additionalRoles.every((role) => role === Role.STUDENT) && !account.employeeId;
}

const escapeLogSearch = (value: string) => value.replace(/[\\%_]/g, "\\$&");

/** เก็บเหตุการณ์ audit แต่ตัดตัวระบุและคำอธิบายที่โยงถึงนิสิต */
export async function anonymizeStudentAudit(tx: Pick<Prisma.TransactionClient, "auditLog">, student: StudentIdentity) {
  const redacted = { entityId: null, ipAddress: null, description: "subject_erased" };
  await tx.auditLog.updateMany({
    where: { actorUserId: student.id },
    data: { ...redacted, actorUserId: null },
  });
  await tx.auditLog.updateMany({
    where: { OR: [
      { entityId: { in: [student.id, ...(student.studentId ? [student.studentId] : [])] } },
      { description: { contains: escapeLogSearch(student.id) } },
      ...(student.studentId ? [{ description: { contains: "studentId=" + escapeLogSearch(student.studentId) } }] : []),
      ...(student.email ? [
        { entityId: { equals: student.email, mode: "insensitive" as const } },
        { description: { contains: escapeLogSearch(student.email), mode: "insensitive" as const } },
      ] : []),
    ] },
    data: redacted,
  });
}

/** ลบข้อมูลที่ไม่มี cascade และลบบัญชีเพื่อใช้กฎ cascade ของประวัติสุขภาพ */
export async function eraseStudentPersonalData(tx: Prisma.TransactionClient, student: StudentIdentity) {
  await anonymizeStudentAudit(tx, student);
  await tx.trafficLog.updateMany({
    where: { actorUserId: student.id },
    data: { actorUserId: null, ipAddress: null, userAgent: null, path: "/subject-erased" },
  });
  // บัญชีอื่นอาจเคยเรียก URL ที่มีตัวระบุของนิสิต จึงล้างเส้นทางด้วย
  const pathIdentifiers = new Set([
    student.id,
    ...(student.studentId ? [student.studentId] : []),
    ...(student.email ? [student.email, encodeURIComponent(student.email)] : []),
  ]);
  await tx.trafficLog.updateMany({
    where: { OR: [...pathIdentifiers].map((identifier) => ({
      path: { contains: escapeLogSearch(identifier), mode: "insensitive" },
    })) },
    data: { path: "/subject-erased" },
  });
  await tx.alert.deleteMany({ where: { OR: [{ studentId: student.id }, { actorUserId: student.id }] } });
  // แบบประเมินบริการมีคำตอบข้อความเสรี แม้ foreign key ตั้งค่าเป็น NULL ได้
  await tx.serviceEvaluationResponse.deleteMany({ where: { respondentId: student.id } });
  const cookieIds = await tx.consentRecord.findMany({
    where: { userId: student.id }, select: { anonymousId: true }, distinct: ["anonymousId"],
  });
  await tx.consentRecord.deleteMany({
    where: { OR: [{ userId: student.id }, { userId: null, anonymousId: { in: cookieIds.map((item) => item.anonymousId) } }] },
  });
  await tx.erasureRequest.updateMany({
    where: { studentId: student.id },
    data: { studentId: null, reason: null, reviewReason: null },
  });
  await tx.user.delete({ where: { id: student.id } });
}

/** บันทึกผลพร้อม audit ในธุรกรรมเดียว ล็อกบัญชีก่อนแก้คำขอเพื่อป้องกันการอนุมัติซ้ำ */
export async function reviewStudentErasure(
  tx: Prisma.TransactionClient, requestId: string, decision: Decision, reviewer: Reviewer,
): Promise<ReviewResult> {
  const request = await tx.erasureRequest.findUnique({ where: { id: requestId } });
  if (!request) return { outcome: "not-found" };
  if (!request.studentId || request.status !== ErasureRequestStatus.PENDING) {
    return request.status === ErasureRequestStatus.APPROVED && request.profileCleanupKey && decision.status === "APPROVED"
      ? { outcome: "reviewed", profileCleanupKey: request.profileCleanupKey }
      : { outcome: "conflict" };
  }
  if (request.studentId === reviewer.actorUserId) return { outcome: "ineligible" };

  await lockPrivacyAccount(tx, request.studentId);
  const student = await tx.user.findUnique({
    where: { id: request.studentId },
    select: { id: true, role: true, additionalRoles: true, employeeId: true, studentId: true, email: true },
  });
  if (!student) return { outcome: "conflict" };
  if (decision.status === "APPROVED" && !isStudentErasureAccount(student)) return { outcome: "ineligible" };

  const profileCleanupKey = decision.status === "APPROVED" ? uploadOwnerKey(student.id) : null;
  const changed = await tx.erasureRequest.updateMany({
    where: { id: requestId, studentId: student.id, status: ErasureRequestStatus.PENDING },
    data: {
      status: decision.status, reviewerId: reviewer.actorUserId, reviewedAt: new Date(),
      reviewReason: decision.status === "REJECTED" ? decision.reason : null, profileCleanupKey,
    },
  });
  if (!changed.count) return { outcome: "conflict" };

  if (profileCleanupKey) await eraseStudentPersonalData(tx, student);
  await writeAuditLog({
    ...reviewer, action: decision.status === "APPROVED" ? "admin.erasure.approve" : "admin.erasure.reject",
    entityType: "ErasureRequest", entityId: requestId, description: `outcome=${decision.status}`,
  }, tx);
  return { outcome: "reviewed", profileCleanupKey };
}

/** ลบไฟล์หลัง commit และคงคิวไว้เมื่อไฟล์หรือ audit ยังทำไม่สำเร็จ */
export async function finishErasureProfileCleanup(
  db: Pick<import("@prisma/client").PrismaClient, "$transaction">, requestId: string, key: string,
) {
  try {
    await deleteAccountProfileFiles(key);
    await db.$transaction(async (tx) => {
      const result = await tx.erasureRequest.updateMany({
        where: { id: requestId, profileCleanupKey: key },
        data: { profileCleanupKey: null },
      });
      if (result.count) await writeAuditLog({
        action: "system.erasure.profile-cleanup", entityType: "ErasureRequest", entityId: requestId, description: "outcome=DELETED",
      }, tx);
    });
    return true;
  } catch {
    logger.error("student-erasure.profile_cleanup_failed");
    return false;
  }
}
