import { ReferralTarget } from "@prisma/client";
import type { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress } from "../lib/audit-log";
import { searchStudentsForObservation } from "../lib/behavior-observation";
import {
  CaseIntakeError, openCase, openCaseFromRoom, roomIntakeSchema, specialistIntakeSchema, staffIntakeSchema,
} from "../lib/case-intake";
import { logger } from "../lib/logger";

const searchQuery = z.strictObject({ search: z.string().trim().max(100).default("") });

/** ตรวจผู้ใช้และข้อมูลเข้า แล้วแปลงข้อผิดพลาดที่รู้จักเป็นคำตอบ โดยไม่ log รายละเอียดเคส */
function intakeHandler<Schema extends z.ZodType>(
  schema: Schema,
  create: (input: z.output<Schema>, actor: { actorUserId: string; ipAddress: string | null }) => Promise<{ id: string }>,
) {
  return async (req: Request, res: Response): Promise<void> => {
    if (!req.user?.userId) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "กรุณาเลือกช่องทางและระบุเหตุผล" });
      return;
    }
    try {
      const referral = await create(parsed.data, { actorUserId: req.user.userId, ipAddress: getRequestIpAddress(req) });
      res.status(201).json({ message: "เปิดเคสแล้ว", referralId: referral.id });
    } catch (error) {
      if (error instanceof CaseIntakeError) {
        res.status(error.status).json({ message: error.message });
        return;
      }
      logger.error("case_intake.failed");
      res.status(500).json({ message: "เปิดเคสไม่สำเร็จ กรุณาลองใหม่" });
    }
  };
}

/** ผู้เชี่ยวชาญเปิดเคสและรับดูแลเองทันที */
export const createSpecialistIntake = intakeHandler(specialistIntakeSchema, (input, actor) =>
  openCase({ ...input, ...actor, target: ReferralTarget.COUNSELING_CENTER, acceptSelf: true }));

/** เจ้าหน้าที่เปิดเคสแล้วดูแลเอง หรือส่งให้ทีมสุขภาพจิต */
export const createStaffIntake = intakeHandler(staffIntakeSchema, ({ destination, ...input }, actor) =>
  openCase({
    ...input, ...actor, acceptSelf: destination === "SELF",
    target: destination === "SELF" ? ReferralTarget.STUDENT_DEVELOPMENT : ReferralTarget.COUNSELING_CENTER,
  }));

/** เปิดเคสติดตามต่อจากห้องสนทนา */
export const createRoomIntake = intakeHandler(roomIntakeSchema, (input, actor) => openCaseFromRoom({ ...input, ...actor }));

/** ค้นหานักศึกษาเพื่อเปิดเคส ต้องพิมพ์อย่างน้อยสองตัวอักษรและไม่ส่งข้อมูลสุขภาพ */
export async function searchIntakeStudents(req: Request, res: Response): Promise<void> {
  const parsed = searchQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "คำค้นไม่ถูกต้อง" });
    return;
  }
  try {
    res.json({ students: await searchStudentsForObservation(parsed.data.search) });
  } catch {
    logger.error("case_intake.search_failed");
    res.status(500).json({ message: "ค้นหานักศึกษาไม่สำเร็จ กรุณาลองใหม่" });
  }
}
