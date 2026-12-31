import { Prisma, StaffConsultationSide as Side } from "@prisma/client";
import type { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";
import {
  closeStaffConsultation, consultationListQuery, consultationReplySchema, countWaitingConsultations, developmentConsultationSchema,
  findStaffConsultation, listStaffConsultations, openStaffConsultation, replyStaffConsultation, searchConsultationTeachers,
  teacherConsultationSchema, teacherSearchQuery, type ConsultationViewer,
} from "../lib/staff-consultation";

const params = z.strictObject({ consultationId: z.string().trim().min(1).max(64) });
const invalidMessage = "กรุณาเลือกนักศึกษา ผู้รับ และเขียนข้อความไม่เกิน 4,000 ตัวอักษร";

/** ห่อการตรวจผู้ใช้และข้อผิดพลาดที่เหมือนกันทุกเส้นทาง */
const handle = (side: Side, run: (req: Request, res: Response, viewer: ConsultationViewer) => Promise<void>) =>
  async (req: Request, res: Response): Promise<void> => {
    res.setHeader("Cache-Control", "private, no-store");
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }
    try {
      await run(req, res, { side, userId });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        res.status(409).json({ message: "เรื่องนี้เพิ่งเปลี่ยน กรุณาลองใหม่" });
        return;
      }
      logger.error("staff_consultation.request_failed");
      res.status(500).json({ message: "ทำรายการไม่สำเร็จ กรุณาลองใหม่" });
    }
  };

const emailLater = (send: () => Promise<void>) =>
  void send().catch(() => logger.error("staff_consultation.email_failed"));

/** เส้นทางของฝั่งอาจารย์หรืองานพัฒนานักศึกษา สิทธิ์ตามบทบาทตรวจที่ router */
export function makeStaffConsultationHandlers(side: Side) {
  return {
    summary: handle(side, async (_req, res, viewer) => {
      res.json({ waiting: await countWaitingConsultations(viewer) });
    }),
    list: handle(side, async (req, res, viewer) => {
      const query = consultationListQuery.safeParse(req.query);
      if (!query.success) {
        res.status(400).json({ message: "ตัวกรองหรือเลขหน้าไม่ถูกต้อง" });
        return;
      }
      res.json(await listStaffConsultations(viewer, query.data));
    }),
    teachers: handle(side, async (req, res, { userId }) => {
      const query = teacherSearchQuery.safeParse(req.query);
      if (!query.success) {
        res.status(400).json({ message: "คำค้นไม่ถูกต้อง" });
        return;
      }
      res.json({ teachers: await searchConsultationTeachers(userId, query.data) });
    }),
    read: handle(side, async (req, res, viewer) => {
      const parsed = params.safeParse(req.params);
      const consultation = parsed.success ? await findStaffConsultation(viewer, parsed.data.consultationId) : null;
      if (!consultation) {
        res.status(404).json({ message: "ไม่พบเรื่องนี้" });
        return;
      }
      await writeAuditLog({
        actorUserId: viewer.userId, action: "staff-consultation.read", entityType: "StaffConsultation", entityId: consultation.id,
        description: formatAuditMetadata({ side, count: consultation.messages.length }), ipAddress: getRequestIpAddress(req),
      });
      res.json({ consultation });
    }),
    create: handle(side, async (req, res, viewer) => {
      const body = side === Side.TEACHER ? teacherConsultationSchema.safeParse(req.body) : developmentConsultationSchema.safeParse(req.body);
      if (!body.success) {
        res.status(400).json({ message: invalidMessage });
        return;
      }
      const input = { teacherId: viewer.userId, ...body.data };
      const result = await prisma.$transaction((tx) => openStaffConsultation(tx, viewer, input, getRequestIpAddress(req)));
      if (!result.ok) {
        res.status(result.status).json({ message: result.message });
        return;
      }
      emailLater(result.send);
      res.status(201).json({ message: side === Side.TEACHER ? "ส่งเรื่องถึงงานพัฒนานักศึกษาแล้ว" : "ส่งเรื่องถึงอาจารย์แล้ว", id: result.id });
    }),
    reply: handle(side, async (req, res, viewer) => {
      const parsed = params.safeParse(req.params);
      const body = consultationReplySchema.safeParse(req.body);
      if (!parsed.success || !body.success) {
        res.status(400).json({ message: "กรุณาเขียนข้อความไม่เกิน 4,000 ตัวอักษร" });
        return;
      }
      const result = await prisma.$transaction((tx) =>
        replyStaffConsultation(tx, viewer, parsed.data.consultationId, body.data.message, getRequestIpAddress(req)));
      if (!result.ok) {
        res.status(result.status).json({ message: result.message });
        return;
      }
      emailLater(result.send);
      res.status(201).json({ message: "ส่งข้อความแล้ว" });
    }),
    close: handle(side, async (req, res, viewer) => {
      const parsed = params.safeParse(req.params);
      if (!parsed.success) {
        res.status(400).json({ message: "ข้อมูลไม่ถูกต้อง" });
        return;
      }
      const result = await prisma.$transaction((tx) => closeStaffConsultation(tx, viewer, parsed.data.consultationId, getRequestIpAddress(req)));
      if (!result.ok) {
        res.status(result.status).json({ message: result.message });
        return;
      }
      res.json({ message: "ปิดเรื่องแล้ว" });
    }),
  };
}
