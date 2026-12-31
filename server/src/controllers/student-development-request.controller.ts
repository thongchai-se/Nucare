import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { sendHealthDataConsentError } from "../lib/health-data-consent";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";
import {
  cancelDevelopmentRequest, createDevelopmentRequest, developmentRequestSchema, findOpenDevelopmentRequest,
} from "../lib/student-development-request";

const paramsSchema = z.object({ id: z.string().trim().min(1).max(100) });

/** คำขอถึงงานพัฒนานักศึกษาที่ยังไม่จบของนักศึกษาที่เข้าสู่ระบบ */
export const getDevelopmentRequest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.set("Cache-Control", "private, no-store").json({ request: await findOpenDevelopmentRequest(prisma, req.user!.userId) });
  } catch (error) {
    next(error);
  }
};

/** นักศึกษาขอนัดงานพัฒนานักศึกษาโดยตรง (TOR 6.1) */
export const submitDevelopmentRequest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const parsed = developmentRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "กรุณาตรวจสอบข้อมูลคำขอ" });
    return;
  }
  const studentId = req.user!.userId;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const outcome = await createDevelopmentRequest(tx, studentId, parsed.data);
      if (outcome.kind !== "conflict") await writeAuditLog({
        actorUserId: studentId, action: "student.development-request.create", entityType: "CaseReferral", entityId: outcome.referralId,
        description: formatAuditMetadata({ op: outcome.kind }), ipAddress: getRequestIpAddress(req),
      }, tx);
      return outcome;
    }, { timeout: 15000 });
    if (result.kind === "conflict") {
      res.status(409).json({ message: "คุณมีคำขอถึงงานพัฒนานักศึกษาอยู่แล้ว" });
      return;
    }
    for (const send of result.sends) void send().catch(() => logger.error("development_request.email_failed"));
    res.status(201).json({ request: result.kind === "created" ? result.request : null });
  } catch (error) {
    if (sendHealthDataConsentError(error, res)) return;
    next(error);
  }
};

/** นักศึกษายกเลิกคำขอของตนเองก่อนมีผู้รับเรื่อง */
export const withdrawDevelopmentRequest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const params = paramsSchema.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ message: "ข้อมูลคำขอไม่ถูกต้อง" });
    return;
  }
  const studentId = req.user!.userId;
  try {
    const cancelled = await prisma.$transaction(async (tx) => {
      const done = await cancelDevelopmentRequest(tx, studentId, params.data.id);
      if (done) await writeAuditLog({
        actorUserId: studentId, action: "student.development-request.cancel", entityType: "CaseReferral", entityId: params.data.id,
        description: formatAuditMetadata({ op: "cancel" }), ipAddress: getRequestIpAddress(req),
      }, tx);
      return done;
    });
    if (!cancelled) {
      res.status(404).json({ message: "ยกเลิกไม่ได้ เพราะเจ้าหน้าที่รับเรื่องแล้วหรือคำขอสิ้นสุดแล้ว" });
      return;
    }
    res.json({ message: "ยกเลิกคำขอแล้ว" });
  } catch (error) {
    next(error);
  }
};
