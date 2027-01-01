import { AlertStatus, ConsultationOfferStatus, ConsultationPreferredChannel, ConsultationRequestStatus, CareProgress, type Prisma } from "@prisma/client";
import { z } from "zod";
import { ADVISOR_FOLLOW_UP_DAYS, closeAdvisorFollowUps } from "./advisor-follow-up";
import { writeAuditLog } from "./audit-log";
import { formatAuditMetadata } from "./audit-metadata";
import { followUpDueFrom } from "./case-follow-up";
import { closeIncomingAlerts, CONVERSATION_CLOSE_NOTE, MatterChangedError } from "./incoming-alerts";
import { prisma } from "./prisma";
import { HELP_REQUEST_SOURCE_TYPE, SCREENING_ALERT_TYPES, SCREENING_CONTACT_TYPES, UNREACHED_CONTACT } from "./screening-follow-up";
import { SCREENING_REVIEW_SOURCE_TYPE } from "./screening-review";

export const CONVERSATION_TOPIC = "บันทึกการพูดคุย";

const matterIds = z.array(z.string().trim().min(1).max(64)).max(50).default([]);

/** สรุปอยู่ในประวัติการดูแลเท่านั้น ข้อความถึงผู้แจ้งและนักศึกษาส่งแยกต่างหาก */
export const createCareRecordSchema = z
  .strictObject({
    contactType: z.enum(SCREENING_CONTACT_TYPES),
    note: z.string().trim().min(1).max(4000),
    /** ไม่ส่งมาเมื่อเป็นการพูดคุยวันนี้ */
    careDate: z.iso.date().optional(),
    closeAlertIds: matterIds,
    closeConsultationIds: matterIds,
    reporterNote: z.string().trim().max(2000).optional(),
    studentNote: z.string().trim().max(2000).optional(),
    /** อาการเทียบกับการคุยครั้งก่อน */
    progress: z.enum(CareProgress).optional(),
    /** ติดตามอีกครั้งในกี่วัน ไม่ส่งมาเมื่อไม่ต้องติดตามแล้ว */
    nextFollowUpDays: z.literal(ADVISOR_FOLLOW_UP_DAYS).optional(),
  })
  .refine(
    (input) => input.contactType !== UNREACHED_CONTACT || !(input.closeAlertIds.length || input.closeConsultationIds.length),
    { message: "ยังติดต่อไม่ได้ จึงปิดเรื่องไม่ได้" },
  )
  .refine((input) => input.contactType !== UNREACHED_CONTACT || (input.progress === undefined && input.nextFollowUpDays === undefined), {
    message: "ยังติดต่อไม่ได้ วันติดตามเดิมจึงไม่เปลี่ยน",
  });

type Actor = { actorUserId: string; studentId: string; ipAddress?: string | null };

/** คำขอที่คุยเสร็จและปิดได้ ต้องตรงกับ canAdvisorCloseCompletedConsultation */
const closableConsultation = {
  OR: [
    { status: { in: [ConsultationRequestStatus.SCHEDULED, ConsultationRequestStatus.AWAITING_OUTCOME] } },
    { status: ConsultationRequestStatus.ACCEPTED, preferredChannel: ConsultationPreferredChannel.MESSAGE },
  ],
} satisfies Prisma.ConsultationRequestWhereInput;

/** ปิดคำขอปรึกษาในธุรกรรม ผู้เรียกต้องแจ้งนักศึกษาหลัง commit */
export async function closeConsultations(
  tx: Prisma.TransactionClient,
  input: Actor & { ids: readonly string[]; studentNote: string | null; now: Date; where?: Prisma.ConsultationRequestWhereInput },
) {
  const ids = [...new Set(input.ids)];
  if (!ids.length) return [];
  const where: Prisma.ConsultationRequestWhereInput = {
    id: { in: ids }, teacherId: input.actorUserId, studentId: input.studentId, AND: [input.where ?? closableConsultation],
  };
  const requests = await tx.consultationRequest.findMany({
    where, select: { id: true, topic: true, alertId: true, student: { select: { id: true, email: true } } },
  });
  const { count } = await tx.consultationRequest.updateMany({
    where, data: { status: ConsultationRequestStatus.CLOSED, advisorNote: input.studentNote, closedAt: input.now },
  });
  if (requests.length !== ids.length || count !== ids.length) throw new MatterChangedError();
  await tx.consultationScheduleOffer.updateMany({
    where: { requestId: { in: ids }, status: ConsultationOfferStatus.PENDING },
    data: { status: ConsultationOfferStatus.CANCELLED },
  });
  await tx.alert.updateMany({
    where: { id: { in: requests.flatMap(({ alertId }) => alertId ?? []) }, recipientUserId: input.actorUserId },
    data: { status: AlertStatus.CLOSED, closedAt: input.now },
  });
  for (const { id } of requests) {
    await writeAuditLog({
      actorUserId: input.actorUserId, action: "advisor.consultation-request.update", entityType: "ConsultationRequest", entityId: id,
      description: formatAuditMetadata({ status: ConsultationRequestStatus.CLOSED }), ipAddress: input.ipAddress,
    }, tx);
  }
  return requests;
}

/**
 * การพูดคุยที่ติดต่อได้จริงนับเป็นการติดตามผลประเมินที่ค้างอยู่ จึงปิดแจ้งเตือนของผลนั้นทุกสำเนา
 * หากยังติดต่อไม่ได้ ถือเป็นการรับทราบของผู้บันทึกเท่านั้น
 */
async function settleScreeningAlerts(tx: Prisma.TransactionClient, input: Actor & { unreached: boolean; now: Date }) {
  const open: Prisma.AlertWhereInput = {
    type: { in: SCREENING_ALERT_TYPES }, studentId: input.studentId, status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] },
  };
  const results = await tx.alert.findMany({
    where: { ...open, sourceType: SCREENING_REVIEW_SOURCE_TYPE }, distinct: ["sourceId"], select: { sourceId: true },
  });
  await tx.alert.updateMany({
    where: {
      ...open,
      sourceType: { in: [SCREENING_REVIEW_SOURCE_TYPE, HELP_REQUEST_SOURCE_TYPE] },
      sourceId: { in: results.flatMap(({ sourceId }) => sourceId ?? []) },
      ...(input.unreached ? { recipientUserId: input.actorUserId } : {}),
    },
    data: input.unreached
      ? { status: AlertStatus.ACKNOWLEDGED, acknowledgedAt: input.now }
      : { status: AlertStatus.CLOSED, closedAt: input.now },
  });
}

/** บันทึกการพูดคุยหนึ่งครั้งและปิดเรื่องที่เลือกในธุรกรรมเดียว ถ้าเรื่องใดเปลี่ยนไปแล้วจะไม่บันทึกอะไรเลย */
export async function recordConversation(input: Actor & z.infer<typeof createCareRecordSchema>) {
  const now = new Date();
  const unreached = input.contactType === UNREACHED_CONTACT;
  const careDate = input.careDate ? new Date(input.careDate) : now;
  return prisma.$transaction(async (tx) => {
    // ได้คุยแล้วถือว่าติดตามตามกำหนดแล้ว ส่วนครั้งที่ติดต่อไม่ได้ วันติดตามเดิมยังอยู่
    if (!unreached) await closeAdvisorFollowUps(tx, input.studentId, now);
    const record = await tx.careRecord.create({
      data: {
        studentId: input.studentId,
        advisorId: input.actorUserId,
        careDate,
        careType: input.contactType,
        topic: CONVERSATION_TOPIC,
        action: input.note,
        progress: input.progress ?? null,
        // นับจากวันที่บันทึก เพราะบันทึกย้อนหลังแล้วนับจากวันคุย กำหนดอาจผ่านไปแล้ว
        nextDueAt: input.nextFollowUpDays ? followUpDueFrom(now, input.nextFollowUpDays) : null,
      },
      select: { id: true, careDate: true, careType: true, topic: true, action: true, outcome: true, nextDueAt: true },
    });
    await settleScreeningAlerts(tx, { ...input, unreached, now });
    await closeIncomingAlerts(tx, {
      ...input, ids: input.closeAlertIds, note: input.reporterNote || CONVERSATION_CLOSE_NOTE, now,
    });
    const closedConsultations = await closeConsultations(tx, {
      ...input, ids: input.closeConsultationIds, studentNote: input.studentNote || null, now,
    });
    await writeAuditLog({
      actorUserId: input.actorUserId, action: "advisor.care-record.create", entityType: "CareRecord", entityId: record.id,
      description: formatAuditMetadata({
        op: "create_care_record", followUpDays: input.nextFollowUpDays ?? null, alerts: input.closeAlertIds.length, consultations: closedConsultations.length,
      }),
      ipAddress: input.ipAddress,
    }, tx);
    return { record, closedConsultations };
  }, { timeout: 15000 });
}
