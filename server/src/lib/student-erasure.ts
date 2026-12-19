import type { Prisma, PrismaClient } from "@prisma/client";
import { accountRetentionCutoff, expiredStudentAccountWhere } from "./account-retention";
import { writeAuditLog } from "./audit-log";
import { logger } from "./logger";
import { lockPrivacyAccount } from "./health-data-consent";
import { deleteAccountProfileFiles } from "./account-profile-storage";
import { uploadOwnerKey } from "./upload-storage";

type StudentIdentity = { id: string; studentId: string | null; email: string | null };
const BATCH_SIZE = 50;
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

/** ลบบัญชีนักศึกษาที่ปิดครบกำหนด โดยตรวจเงื่อนไขซ้ำหลังล็อกเพื่อกันการเปิดบัญชีหรือเพิ่มเคสระหว่างทาง */
export async function purgeExpiredStudentAccounts(
  db: Pick<PrismaClient, "user" | "$transaction">, cutoff = accountRetentionCutoff(),
): Promise<number> {
  const where = expiredStudentAccountWhere(cutoff);
  let after: string | undefined;
  let deleted = 0;
  while (true) {
    const batch: { id: string }[] = await db.user.findMany({
      where: { ...where, id: { gt: after } }, orderBy: { id: "asc" }, select: { id: true }, take: BATCH_SIZE,
    });
    if (!batch.length) return deleted;
    after = batch[batch.length - 1].id;
    for (const { id } of batch) {
      try {
        const cleanup = await db.$transaction(async (tx) => {
          await lockPrivacyAccount(tx, id);
          const student = await tx.user.findFirst({
            where: { ...where, id }, select: { id: true, studentId: true, email: true },
          });
          if (!student) return null;
          const key = uploadOwnerKey(id);
          // แถวนี้ไม่มีตัวระบุนักศึกษา ใช้เป็นหลักฐานการลบและคิวลบไฟล์โปรไฟล์
          const record = await tx.erasureRequest.create({
            data: { status: "APPROVED", reviewedAt: new Date(), profileCleanupKey: key }, select: { id: true },
          });
          await eraseStudentPersonalData(tx, student);
          await writeAuditLog({
            action: "system.account-retention.delete", entityType: "ErasureRequest", entityId: record.id,
            description: `cutoff=${cutoff.toISOString()} outcome=DELETED`,
          }, tx);
          return { recordId: record.id, key };
        }, { timeout: 30_000 });
        if (!cleanup) continue;
        deleted += 1;
        await finishErasureProfileCleanup(db, cleanup.recordId, cleanup.key);
      } catch {
        // บัญชีที่ลบไม่สำเร็จต้องไม่ขวางบัญชีอื่น และจะลองใหม่ในรอบถัดไป
        logger.error("account-retention.delete_failed");
      }
    }
  }
}

/** ลบไฟล์หลัง commit และคงคิวไว้เมื่อไฟล์หรือ audit ยังทำไม่สำเร็จ */
export async function finishErasureProfileCleanup(
  db: Pick<PrismaClient, "$transaction">, requestId: string, key: string,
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
