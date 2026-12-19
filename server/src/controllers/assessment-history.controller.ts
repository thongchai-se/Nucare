import { Role } from "@prisma/client";
import type { Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { canAccessStudent } from "../lib/access-control";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { auditExecutiveIndividualRequest } from "../lib/executive-individual-access";
import { prisma } from "../lib/prisma";
import { hasAssignedRole } from "../lib/roles";
import { buildStudentAssessmentTimeline } from "../lib/survey-assessment-history";
import { logger } from "../lib/logger";

const assessmentHistoryParamsSchema = z
  .object({
    studentUserId: z.string().trim().min(1).max(128),
  })
  .strict();

const assessmentHistoryQuerySchema = z
  .object({
    instrumentCode: z.string().trim().min(1).max(128).optional(),
    from: z.string().trim().refine((value) => !Number.isNaN(Date.parse(value)), "Invalid date").optional(),
    to: z.string().trim().refine((value) => !Number.isNaN(Date.parse(value)), "Invalid date").optional(),
  })
  .strict()
  .refine(
    (value) => !value.from || !value.to || new Date(value.from) <= new Date(value.to),
    { message: "from must be before or equal to to", path: ["to"] }
  );

const parseDateBoundary = (value: string | undefined, endOfDay: boolean): Date | undefined => {
  if (!value) {
    return undefined;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  }
  return new Date(value);
};

/**
 * สร้าง controller ประวัติผลประเมินร่วมกันทุกบทบาท พร้อมตรวจบทบาท สิทธิ์รายนิสิต และช่วงวันที่
 * การอ่านสำเร็จจะบันทึก audit log โดยไม่ส่งข้อมูลอ่อนไหวลง log
 */
export function createAssessmentHistoryController(role: Role): RequestHandler {
  return async (req: Request, res: Response): Promise<void> => {
    const actorUserId = req.user?.userId;
    if (!actorUserId || !hasAssignedRole(req.user, role)) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }

    const parsedParams = assessmentHistoryParamsSchema.safeParse(req.params);
    const parsedQuery = assessmentHistoryQuerySchema.safeParse(req.query);
    if (!parsedParams.success || !parsedQuery.success) {
      res.status(400).json({
        message: "Invalid assessment history request",
        errors: {
          params: parsedParams.success ? undefined : parsedParams.error.flatten(),
          query: parsedQuery.success ? undefined : parsedQuery.error.flatten(),
        },
      });
      return;
    }

    const studentUserId = parsedParams.data.studentUserId;

    try {
      const allowed = await canAccessStudent(role, actorUserId, studentUserId);
      if (!allowed) {
        res.status(403).json({ message: "Forbidden" });
        return;
      }

      const student = await prisma.user.findFirst({
        where: { id: studentUserId, role: Role.STUDENT, isActive: true },
        select: { id: true },
      });
      if (!student) {
        res.status(404).json({ message: "ไม่พบข้อมูลนักศึกษา" });
        return;
      }

      const timeline = await buildStudentAssessmentTimeline({
        studentId: student.id,
        instrumentCode: parsedQuery.data.instrumentCode,
        from: parseDateBoundary(parsedQuery.data.from, false),
        to: parseDateBoundary(parsedQuery.data.to, true),
      });

      // ผู้บริหารไม่เห็นคำตอบดิบ (ไม่ส่ง includeExecutiveAnswers) และต้องมี audit รายนิสิตก่อนตอบ
      if (role === Role.EXECUTIVE) {
        await auditExecutiveIndividualRequest(req, {
          actorUserId,
          studentId: student.id,
          action: "executive.assessment-history.view",
          op: "view_assessment_history",
        });
      } else {
        await writeAuditLog({
          actorUserId,
          action: `${role.toLowerCase()}.assessment-history.view`,
          entityType: "User",
          entityId: student.id,
          description: formatAuditMetadata({ op: "view_assessment_history" }),
          ipAddress: getRequestIpAddress(req),
        });
      }

      res.status(200).json({ timeline });
    } catch (error) {
      logger.error("Get assessment history error:", error);
      res.status(500).json({ message: "Failed to fetch assessment history" });
    }
  };
}

export const getAdvisorAssessmentHistory = createAssessmentHistoryController(Role.ADVISOR);
export const getMentalHealthAssessmentHistory = createAssessmentHistoryController(Role.MENTAL_HEALTH);
export const getExecutiveAssessmentHistory = createAssessmentHistoryController(Role.EXECUTIVE);

/**
 * ส่งออกผลแบบประเมินรายนิสิตสำหรับผู้บริหาร — เฉพาะคะแนน/ระดับความเสี่ยงรายรอบ
 * ไม่รวมคำตอบดิบที่เก็บไว้ (retained answers) และบันทึก AuditLog ทุกครั้งที่ส่งออก
 */
export const exportExecutiveAssessmentAnswers: RequestHandler = async (req, res): Promise<void> => {
  res.set("Cache-Control", "private, no-store");
  const actorUserId = req.user?.userId;
  if (!actorUserId || !hasAssignedRole(req.user, Role.EXECUTIVE)) {
    res.status(403).json({ message: "ไม่มีสิทธิ์ดาวน์โหลดข้อมูลนี้" });
    return;
  }
  const params = assessmentHistoryParamsSchema.safeParse(req.params);
  if (!params.success || Object.keys(req.query).length) {
    res.status(400).json({ message: "ดาวน์โหลดข้อมูลไม่ได้ กรุณาเลือกนักศึกษาอีกครั้ง" });
    return;
  }
  try {
    const student = await prisma.user.findFirst({
      where: { id: params.data.studentUserId, role: Role.STUDENT, isActive: true },
      select: { id: true },
    });
    if (!student) {
      res.status(404).json({ message: "ไม่มีข้อมูลที่ดาวน์โหลดได้" });
      return;
    }
    const timeline = await buildStudentAssessmentTimeline({ studentId: student.id });
    const responses = timeline
      .filter((entry) => entry.status === "COMPLETED")
      .map((entry) => ({ ...entry, responseId: entry.id }));
    if (!responses.length) {
      res.status(404).json({ message: "ไม่มีข้อมูลที่ดาวน์โหลดได้" });
      return;
    }
    // เขียน audit ก่อนตอบ: ถ้าบันทึกไม่ได้ต้องไม่ส่งข้อมูลออก
    await auditExecutiveIndividualRequest(req, {
      actorUserId,
      studentId: student.id,
      action: "executive.assessment-history.export",
      op: "export_assessment_scores",
    });
    res.status(200).json({ responses });
  } catch {
    logger.error("[assessment-history] Failed to export assessment scores");
    res.status(500).json({ message: "ดาวน์โหลดข้อมูลไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};
