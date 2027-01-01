import type { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { emailCareHandover } from "../lib/care-handover";
import { followUpDueFrom } from "../lib/case-follow-up";
import { recordFollowUp, referralProgressEmail } from "../lib/follow-up-notification";
import {
  HOSPITAL_FOLLOW_UP_DAYS, HOSPITAL_OUTCOME_LABEL, HOSPITAL_OUTCOMES, HOSPITAL_PENDING_LABEL, hospitalReferredWhere, needsHospitalFollowUp,
} from "../lib/hospital-outcome";
import { buildCloseReferralAlertWhere } from "../lib/close-referral-alerts";
import { cancelOpenAppointments } from "../lib/mental-health-appointments";
import { prisma } from "../lib/prisma";
import { DEFAULT_ADVISOR_MESSAGE } from "../lib/referral-roadmap";
import { sendStudentUpdateEmail } from "../lib/student-notification";
import { logger } from "../lib/logger";

const params = z.strictObject({ referralId: z.string().trim().min(1).max(64) });
const payload = z.strictObject({});

/** ปิดเคสของผู้รับ ลดนัดค้าง และบันทึกผลส่งโรงพยาบาลในธุรกรรมเดียว */
export async function referCounselingCaseToHospital(req: Request, res: Response): Promise<void> {
  const specialistId = req.user?.userId;
  if (!specialistId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const parsed = params.safeParse(req.params);
  if (!parsed.success || !payload.safeParse(req.body).success) {
    res.status(400).json({ message: "ข้อมูลเคสไม่ถูกต้อง" });
    return;
  }

  const { referralId } = parsed.data;
  const now = new Date();
  const label = HOSPITAL_PENDING_LABEL;
  try {
    const referral = await prisma.$transaction(async (tx) => {
      const [closed] = await tx.caseReferral.updateManyAndReturn({
        where: { id: referralId, target: "COUNSELING_CENTER", status: "ACCEPTED", acceptedByUserId: specialistId },
        data: { status: "CLOSED", hospitalReferredAt: now, closedReason: label, followUpDueAt: null },
        select: { id: true, status: true, hospitalReferredAt: true,
          student: { select: { id: true, name: true, email: true } },
          advisor: { select: { id: true, email: true, isActive: true } },
        },
      });
      if (!closed) return null;
      const cancelled = await cancelOpenAppointments(tx, referralId, now);
      await tx.alert.updateMany({
        where: buildCloseReferralAlertWhere(referralId),
        data: { status: "CLOSED", closedAt: now },
      });
      await tx.alert.create({
        data: {
          recipientUserId: closed.student.id, actorUserId: specialistId, studentId: closed.student.id,
          type: "ADVISOR_FOLLOW_UP", sourceType: "CaseReferral", sourceId: referralId,
          title: label,
          message: cancelled ? "ผู้เชี่ยวชาญบันทึกว่าส่งต่อโรงพยาบาลแล้ว และยกเลิกนัดในระบบของเคสนี้" : "ผู้เชี่ยวชาญบันทึกว่าส่งต่อโรงพยาบาลและปิดเคสแล้ว",
        },
      });
      const sendAdvisor = await recordFollowUp(tx, closed.advisor?.isActive && closed.advisor.id !== specialistId ? [closed.advisor] : [], {
        actorUserId: specialistId, studentId: closed.student.id, type: "ADVISOR_FOLLOW_UP",
        sourceType: "CaseReferral", sourceId: referralId,
        title: "ส่งต่อนักศึกษาไปโรงพยาบาลแล้ว",
        message: `${closed.student.name} · ผู้เชี่ยวชาญจะบันทึกผลให้ทราบภายหลัง`,
      }, referralProgressEmail);
      await writeAuditLog({
        actorUserId: specialistId, action: "mental-health.referral.hospital", entityType: "CaseReferral",
        entityId: referralId, description: label, ipAddress: getRequestIpAddress(req),
      }, tx);
      return { ...closed, sendAdvisor };
    });
    if (!referral) {
      res.status(404).json({ message: "ไม่พบเคสที่อยู่ในการดูแลและส่งต่อได้" });
      return;
    }
    sendStudentUpdateEmail(referral.student.email);
    void referral.sendAdvisor().catch(() => logger.error("hospital_referral.email_failed"));
    const result = { id: referral.id, status: referral.status, hospitalReferredAt: referral.hospitalReferredAt };
    res.json({ message: "บันทึกการส่งต่อโรงพยาบาลและปิดเคสแล้ว", referral: result });
  } catch {
    logger.error("[hospital-referral] case update failed");
    res.status(500).json({ message: "บันทึกการส่งต่อโรงพยาบาลไม่สำเร็จ กรุณาลองใหม่" });
  }
}

const noteDate = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric" });
const outcomePayload = z.strictObject({
  outcome: z.enum(HOSPITAL_OUTCOMES),
  note: z.string().trim().max(2000).optional(),
  /** ฝากถึงผู้ที่ดูแลต่อ ใช้เฉพาะเมื่อยุติการติดตาม */
  advisorMessage: z.string().trim().max(1000).optional(),
}).refine(({ outcome, advisorMessage }) => outcome === "STOPPED" || !advisorMessage).refine(({ outcome, note }) => outcome !== "STOPPED" || Boolean(note), "กรุณาระบุเหตุผลที่ยุติการติดตาม");

/** บันทึกผลหลังส่งโรงพยาบาลหรือการติดตามรายสัปดาห์ แจ้งอาจารย์เฉพาะผล ไม่ส่งบันทึกภายใน */
export async function recordHospitalOutcome(req: Request, res: Response): Promise<void> {
  const specialistId = req.user?.userId;
  if (!specialistId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const parsed = params.safeParse(req.params);
  const body = outcomePayload.safeParse(req.body);
  if (!parsed.success || !body.success) {
    res.status(400).json({ message: body.error?.issues.find(({ code }) => code === "custom")?.message ?? "ข้อมูลผลโรงพยาบาลไม่ถูกต้อง" });
    return;
  }
  const { referralId } = parsed.data;
  const { outcome, note, advisorMessage } = body.data;
  const stopped = outcome === "STOPPED";
  const label = HOSPITAL_OUTCOME_LABEL[outcome];
  const now = new Date();
  try {
    const saved = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "CaseReferral" WHERE id = ${referralId} FOR UPDATE`;
      const referral = await tx.caseReferral.findFirst({
        where: { id: referralId, ...hospitalReferredWhere, acceptedByUserId: specialistId },
        select: {
          closedReason: true, staffNote: true,
          student: { select: { id: true, name: true } },
          advisor: { select: { id: true, email: true, isActive: true } },
        },
      });
      if (!referral || !needsHospitalFollowUp(referral.closedReason)) return null;
      await tx.caseReferral.update({
        where: { id: referralId }, data: {
          closedReason: label,
          ...(stopped ? { advisorMessage: advisorMessage || null } : {}),
          followUpDueAt: outcome === "ARRIVED" ? followUpDueFrom(now, HOSPITAL_FOLLOW_UP_DAYS) : null,
          // เก็บบันทึกของทุกครั้ง ครั้งล่าสุดอยู่บน
          ...(note ? { staffNote: [`${noteDate.format(now)} · ${note}`, referral.staffNote].filter(Boolean).join("\n") } : {}),
        },
      });
      // ผลเดิมซ้ำไม่ต้องแจ้งอาจารย์อีก
      const send = await recordFollowUp(tx, referral.advisor?.isActive && referral.closedReason !== label ? [referral.advisor] : [], {
        actorUserId: specialistId, studentId: referral.student.id, type: "ADVISOR_FOLLOW_UP",
        sourceType: "CaseReferral", sourceId: referralId,
        title: "ผลการส่งต่อโรงพยาบาล", message: `${referral.student.name} · ${label}${stopped ? ` · ${advisorMessage || DEFAULT_ADVISOR_MESSAGE}` : ""}`,
      }, referralProgressEmail);
      await writeAuditLog({
        actorUserId: specialistId, action: "mental-health.referral.hospital-outcome", entityType: "CaseReferral",
        entityId: referralId, description: formatAuditMetadata({ outcome, hasNote: Boolean(note) }), ipAddress: getRequestIpAddress(req),
      }, tx);
      return { send, studentId: referral.student.id, senderId: referral.advisor?.id };
    });
    if (!saved) {
      res.status(404).json({ message: "ไม่พบเคสที่รอบันทึกผลจากโรงพยาบาล" });
      return;
    }
    void saved.send().catch(() => logger.error("hospital_outcome.email_failed"));
    if (stopped) void emailCareHandover(saved.studentId, [specialistId, saved.senderId]).catch(() => logger.error("care_handover.email_failed"));
    res.json({ message: "บันทึกผลจากโรงพยาบาลแล้ว", outcome });
  } catch {
    logger.error("hospital_outcome.failed");
    res.status(500).json({ message: "บันทึกผลไม่สำเร็จ กรุณาลองใหม่" });
  }
}
