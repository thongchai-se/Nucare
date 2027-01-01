import { CareTeacherKind, ConsultationPreferredChannel, ConsultationRequestStatus, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { writeAuditLog } from "./audit-log";
import { formatAuditMetadata } from "./audit-metadata";
import { buildAdvisorBusySlots, findConsultationScheduleConflict, overlappingSlot, studentHasOverlappingAppointment } from "./consultation-schedule-conflict";

/** หัวข้อของนัดที่อาจารย์เป็นคนเริ่ม นักศึกษาจึงรู้ว่าตัวเองไม่ได้ส่งคำขอ */
export const ADVISOR_APPOINTMENT_TOPIC = "อาจารย์ที่ปรึกษานัดพบ";

export const advisorAppointmentSchema = z.strictObject({
  scheduledAt: z.string().trim().datetime({ offset: true }).transform((value) => new Date(value)),
  scheduleLocation: z.string().trim().min(1).max(2048),
  channel: z.enum([ConsultationPreferredChannel.IN_PERSON, ConsultationPreferredChannel.PHONE, ConsultationPreferredChannel.ONLINE]),
  /** นักศึกษาเห็นข้อความนี้ */
  advisorNote: z.string().trim().max(1200).optional(),
});

const OPEN_STATUSES = [
  ConsultationRequestStatus.PENDING, ConsultationRequestStatus.ACCEPTED, ConsultationRequestStatus.SCHEDULED,
  ConsultationRequestStatus.AWAITING_OUTCOME, ConsultationRequestStatus.CANCEL_REQUESTED,
];

type Result =
  | { ok: true; requestId: string; overlapsOther: boolean }
  | { ok: false; status: 400 | 409; message: string };

/**
 * อาจารย์ที่ปรึกษานัดนักศึกษาก่อน บันทึกเป็นคำขอปรึกษาที่นัดแล้ว จึงเลื่อน ยกเลิก และบันทึกผลได้ด้วยขั้นตอนเดิม
 * ผู้เรียกต้องตรวจว่านักศึกษาอยู่ในที่ปรึกษา และแจ้งนักศึกษาหลัง commit
 */
export async function createAdvisorAppointment(
  db: PrismaClient,
  input: z.output<typeof advisorAppointmentSchema> & { advisorId: string; studentId: string; ipAddress?: string | null },
  now = new Date(),
): Promise<Result> {
  const { advisorId, studentId, scheduledAt } = input;
  if (scheduledAt <= now) return { ok: false, status: 400, message: "เลือกวันและเวลาที่ยังมาไม่ถึง" };
  return db.$transaction(async (tx): Promise<Result> => {
    // ล็อกบัญชีนักศึกษาเหมือนตอนนักศึกษาส่งคำขอ กันคำขอและนัดเกิดพร้อมกัน แล้วล็อกตารางของอาจารย์
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${studentId} FOR UPDATE`;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(1314210626, hashtext(${advisorId}))`;
    const open = await tx.consultationRequest.findFirst({
      where: { studentId, teacherId: advisorId, status: { in: OPEN_STATUSES } }, select: { id: true },
    });
    if (open) return { ok: false, status: 409, message: "นักศึกษาคนนี้มีคำขอหรือนัดกับคุณอยู่แล้ว เปิดได้ที่เมนูคำขอปรึกษา" };
    const scheduled = await tx.consultationRequest.findMany({
      where: { teacherId: advisorId, status: ConsultationRequestStatus.SCHEDULED, scheduledAt: overlappingSlot(scheduledAt) },
      select: { id: true, scheduledAt: true },
    });
    if (findConsultationScheduleConflict(scheduledAt, buildAdvisorBusySlots({ excludeRequestId: "", scheduled, pendingOffers: [] })).conflict) {
      return { ok: false, status: 409, message: "เวลานี้ไม่ว่าง กรุณาเลือกเวลาอื่น" };
    }
    const overlapsOther = await studentHasOverlappingAppointment(tx, studentId, scheduledAt, "");
    const request = await tx.consultationRequest.create({
      data: {
        studentId, teacherId: advisorId, teacherKind: CareTeacherKind.ADVISOR, topic: ADVISOR_APPOINTMENT_TOPIC,
        preferredChannel: input.channel, status: ConsultationRequestStatus.SCHEDULED, acceptedAt: now,
        scheduledAt, scheduleLocation: input.scheduleLocation, advisorNote: input.advisorNote || null,
      },
      select: { id: true },
    });
    await writeAuditLog({
      actorUserId: advisorId, action: "advisor.appointment.create", entityType: "ConsultationRequest", entityId: request.id,
      description: formatAuditMetadata({ status: ConsultationRequestStatus.SCHEDULED }), ipAddress: input.ipAddress,
    }, tx);
    return { ok: true, requestId: request.id, overlapsOther };
  }, { timeout: 15000 });
}
