import { AlertStatus, AlertType, ReferralStatus, ReferralTarget, Role, type Prisma } from "@prisma/client";
import { z } from "zod";
import { activeReferralConflictMessage, blockingReferralStatuses } from "./active-referral";
import { writeAuditLog } from "./audit-log";
import { formatAuditMetadata } from "./audit-metadata";
import { resolveReferralSenderKind } from "./care-teacher";
import { recordFollowUp } from "./follow-up-notification";
import { HELD_BY_OTHER_MESSAGE, heldByOtherWhere } from "./student-development-claim";
import { OBSERVATION_SOURCE } from "./observation-notify";
import { prisma } from "./prisma";
import { notifyReferralReceived } from "./referral-reminder";
import { closeCrisisSignals } from "./student-chat/crisis-contact";
import { studentUpdateEmail } from "./student-notification";

/** เคสที่บุคลากรเปิดเองเมื่อนิสิตติดต่อมานอกระบบหรือจากห้องสนทนา */
export const CASE_INTAKE_SOURCE = "StaffIntake";
/** เปิดเคสต่อจากเรื่องที่แชท AI พบ จึงถือว่าจัดการเรื่องเร่งด่วนนั้นแล้ว */
const CRISIS_INTAKE_CHANNEL = "แชท AI แจ้งเตือน";
/** สี่ข้อแรกผู้เปิดเคสเลือกเอง ที่เหลือหน้าเว็บใส่ให้เมื่อเปิดต่อจากเรื่องที่ระบบแจ้ง */
export const INTAKE_CHANNELS = [
  "นักศึกษาเดินมาพบ", "นักศึกษาโทรมา", "นักศึกษาทักออนไลน์", "คนอื่นแจ้งมา",
  "ขอความช่วยเหลือด่วนในระบบ", CRISIS_INTAKE_CHANNEL, "อาจารย์แจ้งข้อสังเกต", "คำขอปรึกษาที่อาจารย์ยังไม่ตอบ",
  "แบบประเมินที่ต้องติดต่อโดยเร็ว",
] as const;
export const CHAT_INTAKE_CHANNEL = "ห้องสนทนา";

const reason = z.string().trim().min(1).max(4000);

export const specialistIntakeSchema = z.strictObject({
  studentId: z.string().trim().min(1).max(64),
  channel: z.enum(INTAKE_CHANNELS),
  reason,
});
export const staffIntakeSchema = specialistIntakeSchema.extend({
  /** รับดูแลเอง หรือส่งให้ทีมสุขภาพจิตรับ */
  destination: z.enum(["SELF", "COUNSELING"]),
  isUrgent: z.boolean().default(false),
}).refine((input) => input.destination === "COUNSELING" || !input.isUrgent);
export const roomIntakeSchema = z.strictObject({ roomId: z.string().trim().min(1).max(64), reason });

export class CaseIntakeError extends Error {
  constructor(readonly status: 404 | 409, message: string) {
    super(message);
  }
}

type IntakeInput = {
  actorUserId: string;
  studentId: string;
  channel: string;
  reason: string;
  target: ReferralTarget;
  /** ผู้เปิดรับดูแลเองทันที ไม่ต้องเข้าคิว */
  acceptSelf: boolean;
  isUrgent?: boolean;
  ipAddress?: string | null;
};

/** ปิดข้อสังเกตของนิสิตที่ส่งถึงผู้เปิดเคส เพราะมีการติดตามจริงแล้ว */
async function closeObservations(tx: Prisma.TransactionClient, actorUserId: string, studentId: string, now: Date) {
  const own = await tx.alert.findMany({
    where: {
      recipientUserId: actorUserId, studentId, sourceType: OBSERVATION_SOURCE, type: AlertType.BEHAVIOR_REPORTED,
      status: { not: AlertStatus.CLOSED },
    },
    select: { sourceId: true },
  });
  if (!own.length) return;
  await tx.alert.updateMany({
    where: {
      sourceType: OBSERVATION_SOURCE, type: AlertType.BEHAVIOR_REPORTED, status: { not: AlertStatus.CLOSED },
      sourceId: { in: own.flatMap(({ sourceId }) => sourceId ?? []) },
    },
    data: { status: AlertStatus.CLOSED, acknowledgedAt: now, closedAt: now, resolutionNote: "เปิดเคสติดตามแล้ว" },
  });
}

/** สร้างเคสในธุรกรรม ล็อกบัญชีนิสิตเพื่อกันเคสซ้ำจากการกดพร้อมกัน */
export async function createIntakeCase(tx: Prisma.TransactionClient, input: IntakeInput, now = new Date()) {
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${input.studentId} FOR UPDATE`;
  const student = await tx.user.findFirst({
    where: { id: input.studentId, role: Role.STUDENT, isActive: true }, select: { id: true, email: true },
  });
  if (!student) throw new CaseIntakeError(404, "ไม่พบนักศึกษาที่เปิดใช้งาน");
  const open = await tx.caseReferral.findFirst({
    where: { studentId: student.id, target: input.target, status: { in: blockingReferralStatuses(input.target) } },
    select: { status: true },
  });
  if (open) throw new CaseIntakeError(409, activeReferralConflictMessage(open.status, input.target));
  if (input.target === ReferralTarget.STUDENT_DEVELOPMENT
    && await tx.caseReferral.findFirst({ where: heldByOtherWhere(student.id, input.actorUserId), select: { id: true } })) {
    throw new CaseIntakeError(409, HELD_BY_OTHER_MESSAGE);
  }

  const referral = await tx.caseReferral.create({
    data: {
      studentId: student.id,
      // ผู้เปิดเคสเป็นต้นทาง จึงติดตามความคืบหน้าได้ และนิสิตยกเลิกแทนไม่ได้
      advisorId: input.actorUserId,
      senderTeacherKind: await resolveReferralSenderKind(tx, input.actorUserId),
      target: input.target,
      reason: `${input.channel} · ${input.reason}`,
      isUrgent: input.isUrgent ?? false,
      sourceType: CASE_INTAKE_SOURCE,
      ...(input.acceptSelf ? { status: ReferralStatus.ACCEPTED, acceptedByUserId: input.actorUserId } : {}),
    },
    select: { id: true, studentId: true, target: true, reason: true, isUrgent: true, status: true },
  });
  await closeObservations(tx, input.actorUserId, student.id, now);
  await closeCrisisSignals(tx, {
    studentId: student.id, actorUserId: input.actorUserId, target: input.target, fromCrisis: input.channel === CRISIS_INTAKE_CHANNEL, now,
  });
  const sendStudent = await recordFollowUp(tx, input.acceptSelf ? [student] : [], {
    actorUserId: input.actorUserId, studentId: student.id, type: AlertType.ADVISOR_FOLLOW_UP,
    sourceType: "CaseReferral", sourceId: referral.id,
    title: input.target === ReferralTarget.COUNSELING_CENTER ? "ผู้เชี่ยวชาญรับดูแลคุณแล้ว" : "งานพัฒนานักศึกษารับดูแลคุณแล้ว",
    message: "เปิดเรื่องไว้ในระบบแล้ว เพื่อให้ติดตามและนัดหมายต่อได้",
  }, studentUpdateEmail());
  await writeAuditLog({
    actorUserId: input.actorUserId, action: "case-intake.create", entityType: "CaseReferral", entityId: referral.id,
    description: formatAuditMetadata({ target: input.target, channel: input.channel }), ipAddress: input.ipAddress,
  }, tx);
  return { referral, sendStudent };
}

/** เปิดเคสแล้วส่งแจ้งเตือนหลัง commit เคสที่ส่งให้ทีมอื่นเข้าคิวและเตือนซ้ำเหมือนการส่งต่อทั่วไป */
export async function openCase(input: IntakeInput): Promise<{ id: string }> {
  const { referral, sendStudent } = await prisma.$transaction((tx) => createIntakeCase(tx, input));
  void sendStudent().catch(() => undefined);
  if (!input.acceptSelf) await notifyReferralReceived(referral, input.actorUserId);
  return { id: referral.id };
}

/** เปิดเคสจากห้องสนทนาที่ระบุตัวตนและผู้เชี่ยวชาญคนนี้กำลังคุยอยู่ ไม่คัดลอกข้อความในห้อง */
export async function openCaseFromRoom(input: { actorUserId: string; roomId: string; reason: string; ipAddress?: string | null }) {
  const room = await prisma.openConsultationRoom.findFirst({
    where: {
      id: input.roomId, specialistId: input.actorUserId, mode: "IDENTIFIED", closingBy: null, expiresAt: { gt: new Date() },
    },
    select: { studentId: true },
  });
  if (!room) throw new CaseIntakeError(404, "ห้องนี้ปิดแล้ว หรือนักศึกษายังไม่เปิดเผยตัวตน");
  return openCase({
    actorUserId: input.actorUserId, studentId: room.studentId, channel: CHAT_INTAKE_CHANNEL, reason: input.reason,
    target: ReferralTarget.COUNSELING_CENTER, acceptSelf: true, ipAddress: input.ipAddress,
  });
}
