import type { Request, RequestHandler, Response } from "express";
import type { z } from "zod";
import { FRIENDLY_INTERNAL_ERROR } from "../lib/http-error-message";
import { logger } from "../lib/logger";
import { hasAssignedRole } from "../lib/roles";
import {
  changeServiceEvaluationStatus, createServiceEvaluation, EvaluationError, getPendingServiceEvaluation,
  listServiceEvaluations, readServiceEvaluationResults, submitServiceEvaluation, updateServiceEvaluation,
} from "../lib/service-evaluation";
import {
  changeEvaluationStatusSchema, evaluationDraftSchema, evaluationIdSchema, evaluationPageSchema, evaluationPortalSchema,
  evaluationResponseSchema, updateEvaluationSchema,
} from "../validators/service-evaluation";

/** คืนข้อผิดพลาดที่อธิบายได้โดยไม่บันทึกเนื้อหาแบบประเมินหรือข้อความจากผู้ตอบ */
function handleEvaluation(handler: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      await handler(req, res);
    } catch (error) {
      if (error instanceof EvaluationError) {
        res.status(error.status).json({ message: error.message, code: error.code });
        return;
      }
      logger.error("service_evaluation_request_failed", { method: req.method });
      res.status(500).json({ message: FRIENDLY_INTERNAL_ERROR });
    }
  };
}

function parse<Schema extends z.ZodTypeAny>(schema: Schema, input: unknown, message: string): z.output<Schema> {
  const result = schema.safeParse(input);
  if (!result.success) throw new EvaluationError(400, message);
  return result.data;
}

const formId = (req: Request) => parse(evaluationIdSchema, req.params, "รหัสแบบประเมินไม่ถูกต้อง").id;
const pageNumber = (req: Request) => parse(evaluationPageSchema, req.query, "เลขหน้าไม่ถูกต้อง").page;
const draftError = "กรุณาระบุชื่อ คำถาม 1–20 ข้อ และเลือกบทบาทผู้ตอบอย่างน้อยหนึ่งบทบาท";

/** บทบาทของพอร์ทัลเป็นบริบท และต้องตรงกับสิทธิ์ที่ตรวจจาก session */
function responseScope(req: Request) {
  if (!req.user?.userId) throw new EvaluationError(401, "กรุณาเข้าสู่ระบบอีกครั้ง");
  const { role } = parse(evaluationPortalSchema, req.query, "บทบาทของพอร์ทัลไม่ถูกต้อง");
  if (!hasAssignedRole(req.user, role)) throw new EvaluationError(403, "ไม่มีสิทธิ์ใช้บทบาทนี้");
  return { respondentId: req.user.userId, role };
}

export const getPendingEvaluation = handleEvaluation(async (req, res) => {
  const { respondentId, role } = responseScope(req);
  res.json({ evaluation: await getPendingServiceEvaluation(respondentId, role) });
});

export const sendEvaluationResponse = handleEvaluation(async (req, res) => {
  const { respondentId, role } = responseScope(req);
  const input = parse(evaluationResponseSchema, req.body, "กรุณาให้คะแนน 0–5 ทุกข้อ และเขียนความคิดเห็นไม่เกิน 1,000 ตัวอักษร");
  await submitServiceEvaluation(formId(req), respondentId, role, input);
  res.status(204).end();
});

export const makeListEvaluations = (includeDrafts: boolean) => handleEvaluation(async (req, res) => {
  res.json(await listServiceEvaluations(pageNumber(req), includeDrafts));
});

export const createEvaluation = handleEvaluation(async (req, res) => {
  const draft = parse(evaluationDraftSchema, req.body, draftError);
  res.status(201).json(await createServiceEvaluation(draft));
});

export const editEvaluation = handleEvaluation(async (req, res) => {
  const { revision, ...draft } = parse(updateEvaluationSchema, req.body, draftError);
  await updateServiceEvaluation(formId(req), revision, draft);
  res.status(204).end();
});

export const changeEvaluationStatus = handleEvaluation(async (req, res) => {
  const change = parse(changeEvaluationStatusSchema, req.body, "คำสั่งเปลี่ยนสถานะไม่ถูกต้อง");
  await changeServiceEvaluationStatus(formId(req), change);
  res.status(204).end();
});

export const getEvaluationResults = handleEvaluation(async (req, res) => {
  res.json(await readServiceEvaluationResults(formId(req), pageNumber(req)));
});
