import type { Request, Response } from "express";
import type { ZodType } from "zod";
import { getRequestIpAddress } from "../lib/audit-log";
import { searchStudentsForObservation } from "../lib/behavior-observation";
import {
  LearningIssueError, addLearningSteps, completeOwnLearningStep, learningIssueReportSchema, learningInstructorSchema, learningIssueSavedMessage, learningResolveSchema, learningStepsSchema,
  learningStepUpdateSchema, listLearningIssues, listStudentLearningPlans, removeLearningStep, reportLearningIssues, resolveLearningIssue, setLearningInstructor, updateLearningStep,
} from "../lib/learning-issues";
import { logger } from "../lib/logger";
import { searchConsultationTeachers } from "../lib/staff-consultation";

const actorOf = (req: Request) => ({ userId: req.user!.userId, ipAddress: getRequestIpAddress(req) });

/** ตรวจข้อมูลเข้าและแปลงข้อผิดพลาดเป็นคำตอบเดียวกันทุก endpoint รายละเอียดภายในไม่ออกไปกับคำตอบ */
const handle = <T>(
  schema: ZodType<T> | null,
  run: (req: Request, input: T) => Promise<{ status?: number; body: unknown }>,
) => async (req: Request, res: Response): Promise<void> => {
  const parsed = schema?.safeParse(req.body);
  if (parsed && !parsed.success) {
    res.status(400).json({ message: "กรุณาตรวจสอบข้อมูลที่กรอก", errors: parsed.error.flatten() });
    return;
  }
  try {
    const { status = 200, body } = await run(req, parsed?.data as T);
    res.status(status).json(body);
  } catch (error) {
    if (error instanceof LearningIssueError) {
      res.status(error.status).json({ message: error.message });
      return;
    }
    logger.error("learning_issue.request_failed");
    res.status(500).json({ message: "ทำรายการไม่สำเร็จ กรุณาลองใหม่" });
  }
};

/** ทุกคำสั่งที่แก้เรื่องคืนรายการล่าสุด หน้าจอจึงไม่ต้องเรียกซ้ำ */
const latest = async (req: Request, message: string) => ({ body: { message, issues: await listLearningIssues(req.user!.userId) } });

export const getLearningIssues = handle(null, async (req) => ({ body: { issues: await listLearningIssues(req.user!.userId) } }));

/** ค้นนักศึกษาที่จะแจ้ง รวมนักศึกษาในที่ปรึกษาของตนเอง */
export const searchLearningIssueStudents = handle(null, async (req) => ({
  body: { students: await searchStudentsForObservation(typeof req.query.search === "string" ? req.query.search.slice(0, 100) : "") },
}));

/** ค้นอาจารย์ผู้สอนที่จะประสาน ไม่รวมตัวเอง ต้องพิมพ์ชื่อจึงมีรายชื่อ */
export const searchLearningTeachers = handle(null, async (req) => ({
  body: { teachers: await searchConsultationTeachers(req.user!.userId, { search: typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "" }) },
}));

export const putLearningInstructor = handle(learningInstructorSchema, async (req, input) => {
  await setLearningInstructor(req.params.issueId, input, actorOf(req));
  return latest(req, input.instructorId ? "เลือกอาจารย์ผู้สอนแล้ว ระบบแจ้งอาจารย์ให้แล้ว" : "ยกเลิกการประสานอาจารย์ผู้สอนแล้ว");
});

export const createLearningIssue = handle(learningIssueReportSchema, async (req, input) => {
  const saved = await reportLearningIssues(input, actorOf(req));
  const { body } = await latest(req, learningIssueSavedMessage(saved));
  return { status: 201, body: { ...body, ids: saved.ids } };
});

export const createLearningSteps = handle(learningStepsSchema, async (req, input) => {
  await addLearningSteps(req.params.issueId, input, actorOf(req));
  return { status: 201, ...await latest(req, input.steps.length > 1 ? "เริ่มแผนแล้ว นักศึกษาเห็นแผนนี้แล้ว" : "เพิ่มขั้นตอนแล้ว") };
});

export const patchLearningStep = handle(learningStepUpdateSchema, async (req, input) => {
  await updateLearningStep(req.params.issueId, req.params.stepId, input, actorOf(req));
  return latest(req, input.done ? "บันทึกว่าเสร็จแล้ว" : "เปิดขั้นตอนอีกครั้งแล้ว");
});

export const deleteLearningStep = handle(null, async (req) => {
  await removeLearningStep(req.params.issueId, req.params.stepId, actorOf(req));
  return latest(req, "ลบขั้นตอนแล้ว");
});

export const closeLearningIssue = handle(learningResolveSchema, async (req, { note }) => {
  await resolveLearningIssue(req.params.issueId, note, actorOf(req));
  return latest(req, "ปิดเรื่องแล้ว");
});

/** นักศึกษากดว่าทำขั้นตอนของตนแล้ว คืนแผนล่าสุด */
export const completeStudentLearningStep = handle(null, async (req) => {
  await completeOwnLearningStep(req.params.issueId, req.params.stepId, actorOf(req));
  return { body: { message: "บันทึกแล้ว อาจารย์เห็นว่าคุณทำเสร็จแล้ว", learningPlans: await listStudentLearningPlans(req.user!.userId) } };
});
