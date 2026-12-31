import type { ReferralTarget } from "@prisma/client";
import type { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { caseFollowUpSchema, recordCaseFollowUp } from "../lib/case-follow-up";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";

const params = z.strictObject({ referralId: z.string().trim().min(1).max(64) });
const HISTORY_LIMIT = 50;

/** ประวัติการติดตามของเคส อ่านได้เฉพาะผู้ดูแลเคสปัจจุบัน */
export const makeListCaseFollowUps = (target: ReferralTarget) => async (req: Request, res: Response): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const actorUserId = req.user?.userId;
  const parsed = params.safeParse(req.params);
  if (!actorUserId || !parsed.success) {
    res.status(actorUserId ? 400 : 401).json({ message: "ข้อมูลเคสไม่ถูกต้อง" });
    return;
  }
  try {
    const referral = await prisma.caseReferral.findFirst({
      where: { id: parsed.data.referralId, target, acceptedByUserId: actorUserId },
      select: {
        followUps: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: HISTORY_LIMIT,
          select: {
            id: true, careLevel: true, contactType: true, symptoms: true, issue: true, outcome: true, note: true, nextDueAt: true, createdAt: true,
            recordedBy: { select: { name: true } },
          },
        },
      },
    });
    if (!referral) {
      res.status(404).json({ message: "ไม่พบเคสที่คุณดูแล" });
      return;
    }
    res.json({ items: referral.followUps.map(({ recordedBy, ...item }) => ({ ...item, recordedByName: recordedBy?.name ?? null })) });
  } catch {
    logger.error("case_follow_up.list_failed");
    res.status(500).json({ message: "โหลดประวัติการติดตามไม่สำเร็จ" });
  }
};

/** บันทึกผลการติดตาม สี และรอบถัดไป เฉพาะผู้ดูแลเคส */
export const makeCreateCaseFollowUp = (target: ReferralTarget) => async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  if (!actorUserId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const parsed = params.safeParse(req.params);
  const body = caseFollowUpSchema.safeParse(req.body);
  if (!parsed.success || !body.success) {
    const issue = body.error?.issues.find(({ code }) => code === "custom");
    res.status(400).json({ message: issue?.message ?? "กรุณาเลือกสี รอบติดตาม ช่องทาง และบันทึกผลลัพธ์" });
    return;
  }
  try {
    const followUp = await prisma.$transaction(async (tx) => {
      const created = await recordCaseFollowUp(tx, { referralId: parsed.data.referralId, target, actorUserId }, body.data);
      if (created) await writeAuditLog({
        actorUserId, action: "case-follow-up.create", entityType: "CaseReferral", entityId: parsed.data.referralId,
        description: formatAuditMetadata({ careLevel: created.careLevel, followUpDays: body.data.followUpDays }),
        ipAddress: getRequestIpAddress(req),
      }, tx);
      return created;
    });
    if (!followUp) {
      res.status(409).json({ message: "บันทึกได้เฉพาะเคสที่คุณดูแลและยังไม่ปิด กรุณารีเฟรชรายการ" });
      return;
    }
    res.status(201).json({ message: "บันทึกการติดตามแล้ว", followUp });
  } catch {
    logger.error("case_follow_up.create_failed");
    res.status(500).json({ message: "บันทึกการติดตามไม่สำเร็จ กรุณาลองใหม่" });
  }
};
