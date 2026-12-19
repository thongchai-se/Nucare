import { AlertStatus, AlertType, Role, type Prisma } from "@prisma/client";
import { Request, Response } from "express";
import { z } from "zod";
import { resolveAlertCloseData } from "../lib/alert-close-policy";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { prisma } from "../lib/prisma";
import { redactWelfareReferralAlerts } from "../lib/referral-alert-portal-filter";
import { hasAssignedRole } from "../lib/roles";
import { activeCareStudentWhere, careAlertScope, pendingCareReminder, STUDENT_CARE_ALERT_SOURCE } from "../lib/student-care";
import { logger } from "../lib/logger";
import { acknowledgeStudentUpdates, listUnreadStudentUpdates } from "../lib/student-notification";

const alertParamSchema = z.object({
  alertId: z.string().trim().min(1),
});

/** อ่านขอบเขตการมอบหมายปัจจุบันก่อนให้ผู้รับอ่านหรืออัปเดตข้อความประสานการดูแล */
async function ownAlertWhere(req: Request, userId: string): Promise<Prisma.AlertWhereInput> {
  const assignments = hasAssignedRole(req.user, Role.ADVISOR)
    ? await prisma.studentAdvisorAssignment.findMany({
      where: { advisorId: userId, isActive: true, student: activeCareStudentWhere },
      select: { studentId: true },
    })
    : [];
  return {
    recipientUserId: userId,
    type: { not: AlertType.CHAT_MESSAGE },
    ...careAlertScope(assignments.map(({ studentId }) => studentId)),
  };
}

/** รายการแจ้งเตือนของผู้ใช้ที่ล็อกอิน (สูงสุด 100 รายการล่าสุด) */
export const listMyAlerts = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    const where = await ownAlertWhere(req, userId);
    const [recent, pendingCare] = await Promise.all([
      prisma.alert.findMany({ where, orderBy: { createdAt: "desc" }, take: 100 }),
      prisma.alert.findMany({
        where: { ...where, sourceType: STUDENT_CARE_ALERT_SOURCE, status: pendingCareReminder },
        orderBy: { createdAt: "desc" },
      }),
    ]);
    const recentIds = new Set(recent.map(({ id }) => id));
    const alerts = recent.concat(pendingCare.filter(({ id }) => !recentIds.has(id)));

    res.status(200).json({ alerts: await redactWelfareReferralAlerts(alerts) });
  } catch (error) {
    logger.error("List alerts error:", error);
    res.status(500).json({ message: "Failed to list alerts" });
  }
};

const studentUpdatesSeenSchema = z.strictObject({ seenUntil: z.iso.datetime() });

/** ความคืบหน้าที่นิสิตยังไม่อ่าน พร้อมจำนวนสำหรับป้ายบนเมนู */
export const listStudentUpdates = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }
  try {
    res.json(await listUnreadStudentUpdates(userId));
  } catch {
    logger.error("student_notification.list_failed");
    res.status(500).json({ message: "โหลดการแจ้งเตือนไม่สำเร็จ" });
  }
};

/** รับทราบทุกรายการที่นิสิตเห็นแล้ว */
export const acknowledgeAllStudentUpdates = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }
  const parsed = studentUpdatesSeenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "ข้อมูลไม่ถูกต้อง" });
    return;
  }
  try {
    const acknowledged = await acknowledgeStudentUpdates(userId, new Date(parsed.data.seenUntil));
    res.json({ acknowledged });
  } catch {
    logger.error("student_notification.acknowledge_failed");
    res.status(500).json({ message: "บันทึกว่าอ่านแล้วไม่สำเร็จ" });
  }
};

const closeAlertBodySchema = z
  .object({
    resolutionNote: z.string().trim().min(1).max(2000).optional(),
    /** true = ปิดกระดิ่ง/สัญญาณอย่างเดียว ไม่ถือว่ารับเรื่องติดตาม */
    dismissOnly: z.boolean().optional(),
  })
  .strict();

/**
 * อัปเดตสถานะแจ้งเตือนของผู้รับเองเท่านั้น (กัน IDOR)
 * คืนจำนวนแถวที่อัปเดต หรือ 404 ถ้าไม่ใช่ของผู้ใช้
 */
const updateOwnAlertStatus = async (
  userId: string,
  scope: Prisma.AlertWhereInput,
  alertId: string,
  status: AlertStatus,
  auditAction: string,
  auditDescription: string,
  ipAddress: string | null,
  extraData: {
    acknowledgedAt?: Date;
    closedAt?: Date;
    resolutionNote?: string;
  } = {}
): Promise<"ok" | "not_found"> => {
  const alert = await prisma.alert.updateMany({
    where: {
      id: alertId,
      AND: [
        scope,
        {
          OR: [
            { sourceType: null },
            { sourceType: { not: STUDENT_CARE_ALERT_SOURCE } },
            { status: status === AlertStatus.ACKNOWLEDGED ? AlertStatus.OPEN : AlertStatus.ACKNOWLEDGED },
          ],
        },
      ],
    },
    data: {
      status,
      ...(extraData.acknowledgedAt ? { acknowledgedAt: extraData.acknowledgedAt } : {}),
      ...(extraData.closedAt ? { closedAt: extraData.closedAt } : {}),
      ...(extraData.resolutionNote !== undefined ? { resolutionNote: extraData.resolutionNote } : {}),
    },
  });

  if (alert.count === 0) {
    return "not_found";
  }

  await writeAuditLog({
    actorUserId: userId,
    action: auditAction,
    entityType: "Alert",
    entityId: alertId,
    description: auditDescription,
    ipAddress,
  });

  return "ok";
};

/** รับทราบแจ้งเตือน (OPEN → ACKNOWLEDGED) สำหรับผู้รับเท่านั้น */
export const acknowledgeAlert = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = alertParamSchema.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid alert id" });
    return;
  }

  try {
    const now = new Date();
    const result = await updateOwnAlertStatus(
      userId,
      await ownAlertWhere(req, userId),
      parsed.data.alertId,
      AlertStatus.ACKNOWLEDGED,
      "alerts.acknowledge",
      "รับทราบการแจ้งเตือน",
      getRequestIpAddress(req),
      { acknowledgedAt: now }
    );

    if (result === "not_found") {
      res.status(404).json({ message: "Alert not found" });
      return;
    }

    res.status(200).json({ message: "รับทราบแจ้งเตือนแล้ว" });
  } catch (error) {
    logger.error("Acknowledge alert error:", error);
    res.status(500).json({ message: "Failed to acknowledge alert" });
  }
};

/** ปิดแจ้งเตือนหลังติดตามเสร็จ (→ CLOSED) พร้อมเหตุผลถ้ามี */
export const closeAlert = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = alertParamSchema.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid alert id" });
    return;
  }

  const parsedBody = closeAlertBodySchema.safeParse(req.body ?? {});
  if (!parsedBody.success) {
    res.status(400).json({ message: "Invalid payload", errors: parsedBody.error.flatten() });
    return;
  }

  try {
    const scope = await ownAlertWhere(req, userId);
    const existing = await prisma.alert.findFirst({
      where: {
        id: parsed.data.alertId,
        ...scope,
      },
      select: { id: true, acknowledgedAt: true, sourceType: true },
    });
    if (!existing) {
      res.status(404).json({ message: "Alert not found" });
      return;
    }

    const closeData = resolveAlertCloseData({
      mode: parsedBody.data.dismissOnly && existing.sourceType !== STUDENT_CARE_ALERT_SOURCE
        ? "dismiss_signal" : "follow_up",
      alreadyAcknowledged: Boolean(existing.acknowledgedAt),
      resolutionNote: parsedBody.data.resolutionNote,
      now: new Date(),
    });

    if (!closeData.allowed) {
      res.status(409).json({ message: closeData.message, code: closeData.code });
      return;
    }

    const result = await updateOwnAlertStatus(
      userId,
      scope,
      parsed.data.alertId,
      AlertStatus.CLOSED,
      closeData.auditAction,
      closeData.auditDescription,
      getRequestIpAddress(req),
      {
        closedAt: closeData.closedAt,
        ...(closeData.acknowledgedAt ? { acknowledgedAt: closeData.acknowledgedAt } : {}),
        ...(closeData.resolutionNote ? { resolutionNote: closeData.resolutionNote } : {}),
      }
    );

    if (result === "not_found") {
      res.status(404).json({ message: "Alert not found" });
      return;
    }

    res.status(200).json({
      message:
        parsedBody.data.dismissOnly
          ? "ปิดการแจ้งเตือนแล้ว สัญญาณยังอยู่ในประวัตินักศึกษา"
          : "ปิดการแจ้งเตือนแล้ว",
    });
  } catch (error) {
    logger.error("Close alert error:", error);
    res.status(500).json({ message: "Failed to close alert" });
  }
};
