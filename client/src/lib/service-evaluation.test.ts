import assert from "node:assert/strict";
import test from "node:test";
import { canPromptEvaluation, evaluationDraftSchema, evaluationResponseSchema, evaluationScheduleSchema, evaluationThaiTimestamp, getEvaluationPortalRole } from "./service-evaluation";

test("เลือกบทบาทจากพอร์ทัลที่เปิดอยู่และแยกหน้าสาธารณะ", () => {
  assert.equal(getEvaluationPortalRole("/student-development"), "STUDENT_DEVELOPMENT");
  assert.equal(getEvaluationPortalRole("/student/assessment/take"), "STUDENT");
  assert.equal(getEvaluationPortalRole("/executive"), "EXECUTIVE");
  assert.equal(getEvaluationPortalRole("/advisor"), "ADVISOR");
  assert.equal(getEvaluationPortalRole("/executive-preview"), undefined);
  assert.equal(getEvaluationPortalRole("/"), undefined);
});

test("ไม่ถามความพึงพอใจทับหน้าที่นักศึกษากำลังขอความช่วยเหลือ", () => {
  for (const path of ["/student/chat", "/student/advisor", "/student/assessment/take"]) assert.equal(canPromptEvaluation(path), false, path);
  for (const path of ["/student", "/student-development", "/advisor"]) assert.equal(canPromptEvaluation(path), true, path);
});

test("แปลงเวลาฟอร์มเป็นเวลาไทย และปฏิเสธเวลาปิดก่อนเวลาเปิด", () => {
  const opensAt = evaluationThaiTimestamp("2026-12-08T09:30");
  const closesAt = evaluationThaiTimestamp("2026-12-08T08:00");
  assert.equal(opensAt, "2026-12-08T09:30:00+07:00");
  assert.equal(evaluationThaiTimestamp(""), undefined);
  assert.equal(evaluationScheduleSchema.safeParse({ opensAt, closesAt }).success, false);
  assert.equal(evaluationScheduleSchema.safeParse({ opensAt }).success, true);
});

test("ยอมรับศูนย์เป็นคำตอบและปฏิเสธข้อที่ยังไม่เลือกหรือแบบที่ไม่มีบทบาทผู้ตอบ", () => {
  assert.equal(evaluationResponseSchema.safeParse({ scores: [0, 5] }).success, true);
  assert.equal(evaluationResponseSchema.safeParse({ scores: [0, null] }).success, false);
  assert.equal(evaluationDraftSchema.safeParse({ title: "การใช้ระบบ", description: "", questions: ["เข้าถึงง่ายหรือไม่"], audienceRoles: [], collectComment: false }).success, false);
});
