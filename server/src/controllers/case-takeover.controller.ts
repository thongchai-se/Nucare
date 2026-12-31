import { AlertType, ReferralStatus, ReferralTarget, type Prisma } from "@prisma/client";
import type { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { decideTakeover } from "../lib/case-takeover";
import { recordFollowUp, referralProgressEmail } from "../lib/follow-up-notification";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";
import { studentUpdateEmail } from "../lib/student-notification";

const params = z.strictObject({ referralId: z.string().trim().min(1).max(64) });
const payload = z.strictObject({ currentOwnerId: z.string().trim().min(1).max(64).nullable() });

/** ยกเลิกนัดของผู้ดูแลเดิมที่ยังไม่ถึง และย้ายนัดที่รอบันทึกผลให้ผู้รับช่วง */
async function moveAppointments(
  tx: Prisma.TransactionClient,
  referral: { id: string; studentId: string; acceptedByUserId: string | null },
  newOwnerId: string,
  now: Date,
): Promise<number> {
  const ofCase: Prisma.MentalHealthAppointmentWhereInput = {
    studentId: referral.studentId,
    OR: [
      { referralId: referral.id },
      ...(referral.acceptedByUserId ? [{ referralId: null, mentalHealthUserId: referral.acceptedByUserId }] : []),
    ],
  };
  const cancelled = await tx.mentalHealthAppointment.updateMany({
    where: { ...ofCase, status: "SCHEDULED", scheduledAt: { gte: now } },
    data: { status: "CANCELLED", cancelledAt: now },
  });
  await tx.mentalHealthAppointment.updateMany({
    where: { ...ofCase, status: { in: ["SCHEDULED", "AWAITING_OUTCOME"] } },
    data: { mentalHealthUserId: newOwnerId, referralId: referral.id },
  });
  await tx.mentalHealthScheduleOffer.updateMany({
    where: { referralId: referral.id, status: "PENDING" }, data: { status: "CANCELLED" },
  });
  return cancelled.count;
}

/** รับช่วงเคสจากเพื่อนร่วมทีม ล็อกเคสก่อนตัดสินใจ แล้วแจ้งผู้ดูแลเดิม อาจารย์ และนิสิต */
export async function takeOverCounselingCase(req: Request, res: Response): Promise<void> {
  const userId = req.user?.userId;
  if (!userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const parsed = params.safeParse(req.params);
  const body = payload.safeParse(req.body);
  if (!parsed.success || !body.success) {
    res.status(400).json({ message: "ข้อมูลเคสไม่ถูกต้อง" });
    return;
  }

  const { referralId } = parsed.data;
  const now = new Date();
  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "CaseReferral" WHERE id = ${referralId} FOR UPDATE`;
      const person = { select: { id: true, email: true, isActive: true } } as const;
      const referral = await tx.caseReferral.findFirst({
        where: { id: referralId, target: ReferralTarget.COUNSELING_CENTER },
        select: {
          id: true, studentId: true, status: true, advisorId: true, acceptedByUserId: true, openedToTeamAt: true,
          hospitalReferredAt: true, closedReason: true,
          student: { select: { id: true, email: true, name: true, isActive: true } },
          advisor: person,
          acceptedBy: person,
        },
      });
      if (!referral) return { status: 404, message: "ไม่พบเคสนี้" } as const;
      const decision = decideTakeover(referral, body.data.currentOwnerId, userId);
      if (!decision.ok) return { status: 409, message: decision.message } as const;

      await tx.caseReferral.update({
        where: { id: referral.id },
        data: {
          acceptedByUserId: userId,
          // คำขอตรงของนิสิตผูกกับผู้ที่เลือกไว้ ต้องเปิดให้ทีมก่อนผู้รับช่วงจึงมีสิทธิ์
          ...(referral.advisorId ? {} : { openedToTeamAt: referral.openedToTeamAt ?? now }),
        },
      });
      const inCare = referral.status === ReferralStatus.ACCEPTED;
      const cancelledCount = inCare ? await moveAppointments(tx, referral, userId, now) : 0;

      const alert = {
        actorUserId: userId, studentId: referral.studentId, type: AlertType.ADVISOR_FOLLOW_UP,
        sourceType: "CaseReferral", sourceId: referral.id,
      };
      const active = <T extends { isActive: boolean }>(user: T | null) => user?.isActive ? [user] : [];
      const sends = [
        await recordFollowUp(tx, active(referral.acceptedBy), {
          ...alert, title: "มีผู้รับช่วงเคสของคุณแล้ว", message: `${referral.student.name} · ผู้เชี่ยวชาญในทีมรับช่วงดูแลต่อ`,
        }, referralProgressEmail),
        await recordFollowUp(tx, referral.advisorId === referral.acceptedByUserId || referral.advisorId === userId ? [] : active(referral.advisor), {
          ...alert, title: "เปลี่ยนผู้เชี่ยวชาญที่ดูแลเรื่องที่คุณส่งต่อ", message: `${referral.student.name} · มีผู้รับช่วงดูแลต่อแล้ว`,
        }, referralProgressEmail),
        ...(inCare ? [await recordFollowUp(tx, active(referral.student), {
          ...alert,
          title: "เปลี่ยนผู้เชี่ยวชาญที่ดูแลคุณ",
          message: cancelledCount
            ? "นัดเดิมถูกยกเลิก ผู้เชี่ยวชาญคนใหม่จะนัดคุณอีกครั้ง"
            : "ผู้เชี่ยวชาญคนใหม่จะติดต่อนัดหมายกับคุณ",
        }, studentUpdateEmail())] : []),
      ];
      await writeAuditLog({
        actorUserId: userId, action: "mental-health.referral.take-over", entityType: "CaseReferral", entityId: referral.id,
        description: formatAuditMetadata({ previousOwner: referral.acceptedByUserId, cancelledAppointments: cancelledCount }),
        ipAddress: getRequestIpAddress(req),
      }, tx);
      return { status: 200, sends, stage: inCare ? "CARE" : "HOSPITAL" } as const;
    });

    if (result.status !== 200) {
      res.status(result.status).json({ message: result.message });
      return;
    }
    void Promise.all(result.sends.map((send) => send())).catch(() => logger.error("case_takeover.email_failed"));
    res.json({ message: "รับช่วงเคสแล้ว", referralId, stage: result.stage });
  } catch {
    logger.error("case_takeover.failed");
    res.status(500).json({ message: "รับช่วงเคสไม่สำเร็จ กรุณาลองใหม่" });
  }
}
