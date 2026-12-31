import type { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { logger } from "../lib/logger";
import {
  cancelMeeting, listUpcomingMeetings, scheduleMeeting, scheduleMeetingSchema, type MeetingFailure, type MeetingSuccess,
} from "../lib/student-meeting";

const meetingParamSchema = z.object({ meetingId: z.string().trim().min(1).max(64) }).strict();

/** ตอบผลและเขียน audit เมื่อสำเร็จ ข้อความบอกด้วยเมื่ออีเมลส่งไม่ออก */
async function respond(
  req: Request, res: Response, actorUserId: string,
  result: MeetingSuccess | MeetingFailure, action: "schedule" | "cancel",
): Promise<void> {
  if (!result.ok) {
    res.status(result.status).json({ message: result.message });
    return;
  }
  await writeAuditLog({
    actorUserId,
    action: `student-development.meeting.${action}`,
    entityType: "StudentMeeting",
    entityId: result.meetingId,
    description: formatAuditMetadata({ emailFailed: result.emailFailed }),
    ipAddress: getRequestIpAddress(req),
  });
  const done = action === "schedule" ? "ส่งนัดแล้ว" : "ยกเลิกนัดแล้ว";
  res.status(200).json({
    message: result.emailFailed ? `${done} แต่ส่งอีเมลไม่สำเร็จ` : done,
    emailFailed: result.emailFailed,
  });
}

/** นัดที่ยังมาไม่ถึงของงานพัฒนานักศึกษา */
export async function getStudentMeetings(req: Request, res: Response): Promise<void> {
  const userId = req.user?.userId;
  if (!userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  try {
    res.set("Cache-Control", "private, no-store").status(200).json({ meetings: await listUpcomingMeetings(userId) });
  } catch (error) {
    logger.error("List student meetings error:", error);
    res.status(500).json({ message: "โหลดนัดหมายไม่สำเร็จ" });
  }
}

/** นัดพบหรือเลื่อนนัด */
export async function postStudentMeeting(req: Request, res: Response): Promise<void> {
  const userId = req.user?.userId;
  if (!userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const body = scheduleMeetingSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ message: "กรอกวัน เวลา สถานที่ และช่องทางแจ้งให้ครบ" });
    return;
  }
  try {
    await respond(req, res, userId, await scheduleMeeting(userId, body.data), "schedule");
  } catch (error) {
    logger.error("Schedule student meeting error:", error);
    res.status(500).json({ message: "ส่งนัดไม่สำเร็จ กรุณาลองใหม่" });
  }
}

/** ยกเลิกนัด */
export async function postCancelStudentMeeting(req: Request, res: Response): Promise<void> {
  const userId = req.user?.userId;
  if (!userId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const params = meetingParamSchema.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ message: "Invalid meeting id" });
    return;
  }
  try {
    await respond(req, res, userId, await cancelMeeting(userId, params.data.meetingId), "cancel");
  } catch (error) {
    logger.error("Cancel student meeting error:", error);
    res.status(500).json({ message: "ยกเลิกนัดไม่สำเร็จ กรุณาลองใหม่" });
  }
}
