import { Prisma, Role } from "@prisma/client";
import type { Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { canAccessStudent } from "../lib/access-control";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { prisma } from "../lib/prisma";
import { hasAssignedRole } from "../lib/roles";
import { buildStudentAssessmentTimeline } from "../lib/survey-assessment-history";
import { executiveRetainedAnswerWhere, listRetainedSurveyAnswers, retainedAnswerSelect, serializeRetainedSurveyAnswers } from "../lib/survey-answer-retention";

const assessmentHistoryParamsSchema = z
  .object({
    studentUserId: z.string().trim().min(1).max(128),
  })
  .strict();

const assessmentAnswersParamsSchema = assessmentHistoryParamsSchema.extend({
  responseId: z.string().trim().min(1).max(128),
});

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
        includeExecutiveAnswers: role === Role.EXECUTIVE,
        instrumentCode: parsedQuery.data.instrumentCode,
        from: parseDateBoundary(parsedQuery.data.from, false),
        to: parseDateBoundary(parsedQuery.data.to, true),
      });

      await writeAuditLog({
        actorUserId,
        action: `${role.toLowerCase()}.assessment-history.view`,
        entityType: "User",
        entityId: student.id,
        description: formatAuditMetadata({ op: "view_assessment_history" }),
        ipAddress: getRequestIpAddress(req),
      });

      res.status(200).json({ timeline });
    } catch (error) {
      console.error("Get assessment history error:", error);
      res.status(500).json({ message: "Failed to fetch assessment history" });
    }
  };
}

export const getAdvisorAssessmentHistory = createAssessmentHistoryController(Role.ADVISOR);
export const getMentalHealthAssessmentHistory = createAssessmentHistoryController(Role.MENTAL_HEALTH);
export const getExecutiveAssessmentHistory = createAssessmentHistoryController(Role.EXECUTIVE);

/** ผู้บริหารอ่านเฉพาะคำตอบที่แจ้งสิทธิ์สำหรับผลของนิสิตคนที่เลือก */
export const getExecutiveAssessmentAnswers: RequestHandler = async (req, res): Promise<void> => {
  res.set("Cache-Control", "private, no-store");
  const actorUserId = req.user?.userId;
  if (!actorUserId || !hasAssignedRole(req.user, Role.EXECUTIVE)) {
    res.status(403).json({ message: "ไม่มีสิทธิ์ดูคำตอบนี้" });
    return;
  }
  const params = assessmentAnswersParamsSchema.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ message: "เปิดคำตอบไม่ได้ กรุณาเลือกผลแบบประเมินอีกครั้ง" });
    return;
  }

  const { studentUserId, responseId } = params.data;
  try {
    const response = await prisma.surveyResponse.findUnique({
      where: { id: responseId, studentId: studentUserId, student: { role: Role.STUDENT, isActive: true } },
      select: {
        id: true,
        answers: { where: executiveRetainedAnswerWhere, select: retainedAnswerSelect },
      },
    });
    const answers = serializeRetainedSurveyAnswers(response?.answers ?? []);
    if (!response || answers.length === 0) {
      res.status(404).json({ message: "ไม่พบผลแบบประเมินนี้" });
      return;
    }

    await writeAuditLog({
      actorUserId,
      action: "executive.survey.answers.read",
      entityType: "SurveyResponse",
      entityId: response.id,
      description: formatAuditMetadata({ op: "view" }),
      ipAddress: getRequestIpAddress(req),
    });
    res.status(200).json({ answers });
  } catch {
    console.error("[assessment-history] Failed to read retained survey answers");
    res.status(500).json({ message: "โหลดคำตอบไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** ส่งออกผลและคำตอบที่อนุญาตให้ผู้บริหารเปิดดูสำหรับนิสิตคนเดียว */
export const exportExecutiveAssessmentAnswers: RequestHandler = async (req, res): Promise<void> => {
  res.set("Cache-Control", "private, no-store");
  const actorUserId = req.user?.userId;
  if (!actorUserId || !hasAssignedRole(req.user, Role.EXECUTIVE)) {
    res.status(403).json({ message: "ไม่มีสิทธิ์ดาวน์โหลดคำตอบนี้" });
    return;
  }
  const params = assessmentHistoryParamsSchema.safeParse(req.params);
  if (!params.success || Object.keys(req.query).length) {
    res.status(400).json({ message: "ดาวน์โหลดคำตอบไม่ได้ กรุณาเลือกนักศึกษาอีกครั้ง" });
    return;
  }
  try {
    const result = await prisma.$transaction(async (db) => {
      const student = await db.user.findFirst({
        where: { id: params.data.studentUserId, role: Role.STUDENT, isActive: true },
        select: { id: true },
      });
      if (!student) return null;
      const answers = await listRetainedSurveyAnswers(db, { studentId: student.id }, "executive");
      if (!answers.length) return null;
      const timeline = await buildStudentAssessmentTimeline({ studentId: student.id, includeExecutiveAnswers: true }, db);
      const responseIds = new Set(answers.map((answer) => answer.responseId));
      const responses = timeline.flatMap((entry) => {
        const responseId = entry.retainedResponseId;
        return responseId && responseIds.has(responseId) ? [{ ...entry, responseId }] : [];
      });
      return { responses, answers };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    if (!result) {
      res.status(404).json({ message: "ไม่มีคำตอบที่ดาวน์โหลดได้" });
      return;
    }
    await writeAuditLog({
      actorUserId,
      action: "executive.survey.answers.export",
      entityType: "User",
      entityId: params.data.studentUserId,
      description: formatAuditMetadata({ op: "export" }),
      ipAddress: getRequestIpAddress(req),
    });
    res.status(200).json(result);
  } catch {
    console.error("[assessment-history] Failed to export survey answers");
    res.status(500).json({ message: "ดาวน์โหลดคำตอบไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};
