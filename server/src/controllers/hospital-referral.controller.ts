import type { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { buildCloseReferralAlertWhere } from "../lib/close-referral-alerts";
import { prisma } from "../lib/prisma";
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
  const label = "ส่งต่อโรงพยาบาล";
  try {
    const referral = await prisma.$transaction(async (tx) => {
      const [closed] = await tx.caseReferral.updateManyAndReturn({
        where: { id: referralId, target: "COUNSELING_CENTER", status: "ACCEPTED", acceptedByUserId: specialistId },
        data: { status: "CLOSED", hospitalReferredAt: now, closedReason: label },
        select: { id: true, studentId: true, status: true, hospitalReferredAt: true },
      });
      if (!closed) return null;
      const cancelled = await tx.mentalHealthAppointment.updateMany({
        where: { referralId, status: "SCHEDULED", scheduledAt: { gte: now } },
        data: { status: "CANCELLED", cancelledAt: now },
      });
      await tx.mentalHealthScheduleOffer.updateMany({
        where: { referralId, status: "PENDING" }, data: { status: "CANCELLED" },
      });
      await tx.alert.updateMany({
        where: buildCloseReferralAlertWhere(referralId),
        data: { status: "CLOSED", closedAt: now },
      });
      await tx.alert.create({
        data: {
          recipientUserId: closed.studentId, actorUserId: specialistId, studentId: closed.studentId,
          type: "ADVISOR_FOLLOW_UP", sourceType: "CaseReferral", sourceId: referralId,
          title: label,
          message: cancelled.count ? "ผู้เชี่ยวชาญบันทึกว่าส่งต่อโรงพยาบาลแล้ว และยกเลิกนัดในระบบของเคสนี้" : "ผู้เชี่ยวชาญบันทึกว่าส่งต่อโรงพยาบาลและปิดเคสแล้ว",
        },
      });
      await writeAuditLog({
        actorUserId: specialistId, action: "mental-health.referral.hospital", entityType: "CaseReferral",
        entityId: referralId, description: label, ipAddress: getRequestIpAddress(req),
      }, tx);
      return { id: closed.id, status: closed.status, hospitalReferredAt: closed.hospitalReferredAt };
    });
    if (!referral) {
      res.status(404).json({ message: "ไม่พบเคสที่อยู่ในการดูแลและส่งต่อได้" });
      return;
    }
    res.json({ message: "บันทึกการส่งต่อโรงพยาบาลและปิดเคสแล้ว", referral });
  } catch {
    logger.error("[hospital-referral] case update failed");
    res.status(500).json({ message: "บันทึกการส่งต่อโรงพยาบาลไม่สำเร็จ กรุณาลองใหม่" });
  }
}
