import { Role } from "@prisma/client";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { resolveEmailProviderKind } from "../lib/email";
import {
  countEmailBlastRecipients, deliverEmailBlast, emailBlastAudienceSchema, emailBlastInput, isEmailBlastStalled, reserveEmailBlast,
} from "../lib/email-blast";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";
import { privacyHandler } from "./student-privacy.controller";

const PAGE_SIZE = 10;
const listQuery = z.strictObject({ page: z.coerce.number().int().min(1).max(10_000).default(1) });
const recipientQuery = z.strictObject({ audience: emailBlastAudienceSchema });
const canDeliver = () => ["smtp", "http"].includes(resolveEmailProviderKind());

const view = {
  id: true, subject: true, body: true, audience: true, status: true, recipientCount: true, sentCount: true, failedCount: true,
  createdAt: true, updatedAt: true, actor: { select: { name: true } },
} as const;

/** ประวัติอีเมลประกาศ เรียงจากล่าสุด */
export const listEmailBlasts = privacyHandler(Role.ADMIN, async (req, res) => {
  const query = listQuery.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ message: "เลขหน้าไม่ถูกต้อง" });
    return;
  }
  const { page } = query.data;
  const [rows, total] = await Promise.all([
    prisma.emailBlast.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, select: view,
    }),
    prisma.emailBlast.count(),
  ]);
  res.json({
    emailEnabled: canDeliver(), total, page, pageSize: PAGE_SIZE,
    blasts: rows.map(({ actor, ...blast }) => ({
      ...blast, status: isEmailBlastStalled(blast) ? "STALLED" : blast.status, actorName: actor?.name ?? null,
    })),
  });
});

/** จำนวนผู้รับของกลุ่มที่เลือก ใช้ยืนยันก่อนส่ง */
export const previewEmailBlast = privacyHandler(Role.ADMIN, async (req, res) => {
  const query = recipientQuery.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ message: "กลุ่มผู้รับไม่ถูกต้อง" });
    return;
  }
  res.json(await countEmailBlastRecipients(prisma, query.data.audience));
});

/** สร้างรอบส่งแล้วตอบกลับทันที การส่งจริงทำต่อเบื้องหลังและดูความคืบหน้าได้จากประวัติ */
export const createEmailBlast = privacyHandler(Role.ADMIN, async (req, res, actorUserId) => {
  const input = emailBlastInput.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ message: "กรุณาเลือกผู้รับ ใส่หัวข้อไม่เกิน 150 ตัวอักษร และข้อความไม่เกิน 5,000 ตัวอักษร" });
    return;
  }
  if (!canDeliver()) {
    res.status(503).json({ message: "ระบบยังไม่ได้ตั้งค่าอีเมล จึงส่งไม่ได้" });
    return;
  }
  const result = await prisma.$transaction(async (tx) => {
    const reserved = await reserveEmailBlast(tx, input.data, actorUserId);
    if (reserved.outcome === "reserved") {
      await writeAuditLog({
        actorUserId, action: "admin.email-blast.send", entityType: "EmailBlast", entityId: reserved.blast.id,
        description: formatAuditMetadata({ audience: input.data.audience, recipients: reserved.recipients.length }),
        ipAddress: getRequestIpAddress(req),
      }, tx);
    }
    return reserved;
  }, { timeout: 15_000 });
  if (result.outcome === "busy") {
    res.status(409).json({ message: "มีอีเมลประกาศที่กำลังส่งอยู่ กรุณารอให้เสร็จก่อน" });
    return;
  }
  if (result.outcome === "empty") {
    res.status(400).json({ message: "กลุ่มนี้ไม่มีผู้รับที่มีอีเมล" });
    return;
  }
  void deliverEmailBlast(prisma, result.blast, result.recipients).catch(() => logger.error("email_blast.delivery_failed"));
  res.status(202).json({ id: result.blast.id, recipientCount: result.recipients.length });
});
