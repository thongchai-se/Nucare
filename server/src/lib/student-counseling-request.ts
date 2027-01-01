import { ADVISOR_APPOINTMENT_TOPIC } from "./advisor-appointment";
import { ReferralStatus, ReferralTarget, type Prisma } from "@prisma/client";
import { z } from "zod";
import { ACTIVE_CONSULTATION_STATUSES, activeConsultationConflictMessage } from "./active-consultation";
import {
  ACTIVE_REFERRAL_STATUSES,
  activeReferralConflictMessage,
} from "./active-referral";
import { STUDENT_REQUEST_CHANNELS } from "./consultation-channels";

/** รับรูปแบบนัดเฉพาะคำขอที่ระบุผู้เชี่ยวชาญ และรองรับคำขอคิวเดิม */
export const createCounselingRequestSchema = z.strictObject({
  specialistId: z.string().trim().min(1).max(100).optional(),
  note: z.string().trim().max(2000).optional(),
  preferredChannel: z.enum(STUDENT_REQUEST_CHANNELS).optional(),
}).refine(({ specialistId, preferredChannel }) => !preferredChannel || Boolean(specialistId), {
  path: ["specialistId"],
  message: "กรุณาเลือกผู้เชี่ยวชาญก่อนเลือกรูปแบบนัด",
});

export type StudentCounselingRequestPlan =
  | { action: "reject"; reason: "no_assigned_advisor" | "active_counseling_referral"; message: string }
  | {
      action: "create";
      advisorId: string;
      reason: string;
      isUrgent: boolean;
    };

/** วางแผนคำขอนัดผู้เชี่ยวชาญจากนิสิต — สร้าง CaseReferral ไปทีมสุขภาพจิต */
export function planStudentCounselingRequest(input: {
  assignedAdvisorId: string | null;
  hasActiveCounselingReferral: boolean;
  activeStatus?: ReferralStatus | null;
  note: string | null;
}): StudentCounselingRequestPlan {
  if (input.hasActiveCounselingReferral) {
    return {
      action: "reject",
      reason: "active_counseling_referral",
      message: activeReferralConflictMessage(
        input.activeStatus ?? ReferralStatus.PENDING,
        ReferralTarget.COUNSELING_CENTER
      ),
    };
  }
  if (!input.assignedAdvisorId) {
    return {
      action: "reject",
      reason: "no_assigned_advisor",
      message: "ยังไม่มีอาจารย์ที่ปรึกษาในระบบ กรุณาติดต่องานพัฒนานักศึกษาก่อนขอนัดผู้เชี่ยวชาญ",
    };
  }

  const note = input.note?.trim();
  return {
    action: "create",
    advisorId: input.assignedAdvisorId,
    reason: note
      ? `${STUDENT_COUNSELING_NOTE_PREFIX}${note}`
      : "นักศึกษาขอนัดผู้เชี่ยวชาญสุขภาพจิตผ่านระบบ",
    isUrgent: false,
  };
}

export { ACTIVE_REFERRAL_STATUSES };

export const STUDENT_COUNSELING_SOURCE = "StudentCounselingRequest";
export const STUDENT_COUNSELING_NOTE_PREFIX = "นักศึกษาขอนัดผู้เชี่ยวชาญสุขภาพจิต: ";
export const SELECTED_SPECIALIST_REQUEST_LABEL = "นักศึกษาขอปรึกษาผู้เชี่ยวชาญ";

/** หาเคสอาจารย์ที่ยังเปิดอยู่โดยไม่ขึ้นกับจำนวนรายการในประวัติ */
export function findOpenAdvisorConsultation(
  db: Pick<Prisma.TransactionClient, "consultationRequest">,
  studentId: string
) {
  return db.consultationRequest.findFirst({
    where: { studentId, status: { in: ACTIVE_CONSULTATION_STATUSES } },
    orderBy: { updatedAt: "desc" },
    select: { id: true, status: true },
  });
}

/** เคสที่เหลือเพียงบันทึกผลนัดเดิมไม่กั้นการส่งคำขอใหม่ */
export function blockingCounselingReferralWhere(studentId: string): Prisma.CaseReferralWhereInput {
  return {
    studentId,
    target: ReferralTarget.COUNSELING_CENTER,
    status: { in: ACTIVE_REFERRAL_STATUSES },
    NOT: {
      status: ReferralStatus.ACCEPTED,
      mentalHealthAppointments: {
        some: { status: "AWAITING_OUTCOME" },
        none: { status: "SCHEDULED" },
      },
    },
  };
}

/** ตรวจทั้งสองช่องทางในธุรกรรมเดียว หลังล็อกแถวของนิสิตแล้ว */
export async function findStudentConsultationConflict(
  db: Pick<Prisma.TransactionClient, "caseReferral" | "consultationRequest">,
  studentId: string,
  requestedChannel: "advisor" | "specialist"
) {
  // นัดที่อาจารย์เป็นคนเริ่มต้องไม่กั้นนักศึกษาจากการขอพบผู้เชี่ยวชาญ
  const advisor = requestedChannel === "specialist"
    ? (await db.consultationRequest.findMany({
      where: { studentId, status: { in: ACTIVE_CONSULTATION_STATUSES } }, orderBy: { updatedAt: "desc" }, select: { id: true, status: true, topic: true },
      // หัวข้อถูกเข้ารหัส จึงเทียบหลังอ่าน ไม่ใช่ในเงื่อนไขของฐานข้อมูล
    })).find(({ topic }) => topic !== ADVISOR_APPOINTMENT_TOPIC)
    : await findOpenAdvisorConsultation(db, studentId);
  if (advisor) {
    return {
      message: requestedChannel === "advisor"
        ? activeConsultationConflictMessage(advisor.status)
        : "คุณมีเคสกับอาจารย์ที่ปรึกษาอยู่ กรุณาจบหรือยกเลิกเคสเดิมก่อนส่งคำขอใหม่",
      code: "ACTIVE_CONSULTATION",
      openRequestId: advisor.id,
      openStatus: advisor.status,
    };
  }

  const specialist = await db.caseReferral.findFirst({
    where: blockingCounselingReferralWhere(studentId),
    orderBy: { updatedAt: "desc" },
    select: { id: true, status: true },
  });
  if (!specialist) return null;
  return {
    message: "คุณมีเคสกับผู้เชี่ยวชาญอยู่ กรุณาจบหรือยกเลิกเคสเดิมก่อนส่งคำขอใหม่",
    code: "ACTIVE_COUNSELING_REFERRAL",
    openReferralId: specialist.id,
    openStatus: specialist.status,
  };
}
