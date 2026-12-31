import { ACTIVE_CONSULTATION_STATUSES } from "./active-consultation";
import { Prisma, Role } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { writeAuditLog } from "./audit-log";
import { lockPrivacyAccount } from "./health-data-consent";

const DAY_MS = 86_400_000;
const BATCH_SIZE = 50;

/** ปิดงานเมื่อไม่ตั้งค่า และปฏิเสธค่าคลาดเคลื่อนที่อาจทำให้ลบผิดช่วง */
export function resolveHealthDataRetentionDays(raw: string | undefined) {
  const value = raw?.trim();
  if (!value) return null;
  const days = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(days) || days < 1 || days > 36500) {
    throw new Error("HEALTH_DATA_RETENTION_DAYS must be an integer from 1 to 36500");
  }
  return days;
}

/** ใช้เวลา UTC และเก็บรายการที่เวลาเท่าจุดตัดไว้ */
export function healthRetentionCutoff(days: number, now = new Date()) {
  return new Date(now.getTime() - days * DAY_MS);
}

/** ลบได้เมื่อบัญชีนิสิตปิดมานานพอและข้อมูลดูแลทุกชุดเก่าพ้นจุดตัดแล้ว */
export function inactiveHealthRetentionScope(cutoff: Date): Prisma.UserWhereInput {
  const recent = { updatedAt: { gte: cutoff } };
  return {
    role: Role.STUDENT, additionalRoles: { isEmpty: true }, employeeId: null,
    isActive: false, updatedAt: { lt: cutoff },
    erasureRequests: { none: { status: "PENDING" } },
    openConsultationAsStudent: { is: null },
    ephemeralChatSessionsAsStudent: { none: {} },
    studentConsultationRequests: { none: { OR: [recent, { status: { in: ACTIVE_CONSULTATION_STATUSES } }] } },
    mentalHealthAppointmentsAsStudent: { none: { OR: [recent, { scheduledAt: { gte: cutoff } }, { status: "SCHEDULED" }] } },
    studentReferrals: { none: { OR: [recent, { status: { not: "CLOSED" } }] } },
    studentEmergencyCases: { none: { OR: [recent, { status: { not: "RESOLVED" } }] } },
    studentStaffConsultations: { none: recent },
    studentCareRecords: { none: { OR: [recent, { careDate: { gte: cutoff } }] } },
    studentSpecializedCareRecords: { none: recent },
    surveyResponses: { none: { OR: [recent, { submittedAt: { gte: cutoff } }, { wave: { status: "OPEN" } }] } },
    studentAssessments: { none: { OR: [recent, { assessedAt: { gte: cutoff } }] } },
    studentChatMemories: { none: recent },
    wellnessTrendSummaries: { none: { lastDetectedAt: { gte: cutoff } } },
    wellnessTrendHits: { none: { detectedAt: { gte: cutoff } } },
    crisisContacts: { none: { createdAt: { gte: cutoff } } },
    OR: [
      { studentConsultationRequests: { some: {} } }, { mentalHealthAppointmentsAsStudent: { some: {} } },
      { studentReferrals: { some: {} } }, { studentEmergencyCases: { some: {} } },
      { studentCareRecords: { some: {} } }, { studentSpecializedCareRecords: { some: {} } }, { studentStaffConsultations: { some: {} } },
      { surveyResponses: { some: {} } }, { studentAssessments: { some: {} } },
      { studentChatMemories: { some: {} } }, { wellnessTrendSummaries: { some: {} } }, { wellnessTrendHits: { some: {} } },
    ],
  };
}

/** ตรวจบัญชีซ้ำภายใต้ล็อกก่อนลบทั้งชุด เพื่อรักษาความเชื่อมโยงระหว่างคำตอบ เคส และนัดหมาย */
export async function purgeExpiredStudentHealthData(db: Pick<PrismaClient, "user" | "$transaction">, cutoff: Date) {
  const where = inactiveHealthRetentionScope(cutoff);
  let after: string | undefined;
  let students = 0;
  while (true) {
    const batch: { id: string }[] = await db.user.findMany({
      where: { ...where, id: { gt: after } }, orderBy: { id: "asc" }, select: { id: true }, take: BATCH_SIZE,
    });
    if (!batch.length) return students;
    after = batch[batch.length - 1].id;
    for (const { id: studentId } of batch) {
      const changed = await db.$transaction(async (tx) => {
        await lockPrivacyAccount(tx, studentId);
        if (!await tx.user.findFirst({ where: { ...where, id: studentId }, select: { id: true } })) return false;

        await tx.alert.deleteMany({ where: { studentId, updatedAt: { lt: cutoff }, sourceType: { in: [
          "CaseReferral", "EmergencyCase", "StudentAssessment", "SurveyResponse",
          "StudentWellnessTrend", "CareRecord", "SpecializedCareRecord", "MentalHealthAppointment", "ConsultationRequest",
          "ConsultationFollowUp", "ConsultationNotice", "OverdueWork",
        ] } } });
        await tx.mentalHealthAppointment.deleteMany({ where: { studentId } });
        await tx.specializedCareRecord.deleteMany({ where: { studentId } });
        await tx.caseReferral.deleteMany({ where: { studentId } });
        await tx.emergencyCase.deleteMany({ where: { studentId } });
        await tx.careRecord.deleteMany({ where: { studentId } });
        await tx.staffConsultation.deleteMany({ where: { studentId } });
        await tx.consultationRequest.deleteMany({ where: { studentId } });
        await tx.surveyResponse.deleteMany({ where: { studentId } });
        await tx.surveyAssignment.deleteMany({ where: { studentId, completedAt: { lt: cutoff }, wave: { status: { not: "OPEN" } } } });
        await tx.studentAssessment.deleteMany({ where: { studentId } });
        await tx.studentChatMemory.deleteMany({ where: { studentId } });
        await tx.studentWellnessTrendHit.deleteMany({ where: { studentId } });
        await tx.studentWellnessTrendSummary.deleteMany({ where: { studentId } });
        await tx.crisisContact.deleteMany({ where: { studentId } });
        await writeAuditLog({
          action: "system.health-data-retention.purge", entityType: "HealthDataRetention",
          description: `cutoff=${cutoff.toISOString()} outcome=DELETED`,
        }, tx);
        return true;
      }, { timeout: 30_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (changed) students++;
    }
  }
}
