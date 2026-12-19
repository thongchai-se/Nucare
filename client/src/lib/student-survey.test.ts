import assert from "node:assert/strict";
import test from "node:test";
import type { StudentFacingSurvey, Survey, SurveyQuestion } from "../types/survey";
import { getPendingStudentSurveys, getStudentSurveyHref, getSurveyClosesAtLabel, prepareStudentSurveySubmission, resolvePendingStudentSurvey } from "./student-survey";

const question = (id: string, type: SurveyQuestion["type"], overrides: Partial<SurveyQuestion> = {}): SurveyQuestion => ({
  id, type, prompt: id, order: 1, description: null, isRequired: true, options: [], minValue: null, maxValue: null, ...overrides,
});
const survey: StudentFacingSurvey = {
  id: "survey-a", title: "แบบประเมินตัวอย่าง", waveId: "wave-a", waveLabel: "รอบ A", closesAt: null, description: null,
  questions: [question("first", "TEXT"), question("second", "NUMBER", { minValue: 0, maxValue: 5 }), question("optional", "DATE", { isRequired: false })],
};
const { waveId, waveLabel, closesAt, ...surveyCore } = survey;
const legacy: Survey = {
  ...surveyCore, status: "PUBLISHED", isActive: true, startsAt: null, endsAt: null, createdAt: "", updatedAt: "", questionCount: 3, responseCount: 0,
};
const result = { id: "response-a", submittedAt: "2026-11-30T08:00:00Z", totalScore: 0 };

test("shows deadlines in Bangkok time and omits missing or invalid dates", () => {
  assert.match(getSurveyClosesAtLabel({ ...survey, closesAt: "2026-12-10T18:30:00Z" }) ?? "", /11 ธ\.ค\. 2569.*01:30/);
  assert.equal(getSurveyClosesAtLabel({ ...survey, closesAt: "invalid-date" }), null);
  assert.equal(getSurveyClosesAtLabel(survey), null);
  assert.equal(getSurveyClosesAtLabel(legacy), null);
});

test("signals retention only for questions shown as retained", () => {
  const questions = survey.questions.map((item) => ({ ...item, retainAnswer: item.id === "first" }));
  assert.deepEqual(prepareStudentSurveySubmission({ ...survey, questions }, { first: "ตัวอย่าง", second: 0 }), {
    payload: { waveId, answers: [{ questionId: "first", value: "ตัวอย่าง", retainAnswer: true }, { questionId: "second", value: 0 }] },
  });
});

test("uses the exact assigned wave when a survey has several waves", () => {
  const other = { ...survey, waveId: "wave-b", waveLabel };
  const data = { survey, surveys: [survey, other], hasSubmitted: false, response: null };
  assert.equal(getStudentSurveyHref(other), "/student/assessment/take/wave-b");
  assert.deepEqual(resolvePendingStudentSurvey(data, "wave-b"), other);
  assert.equal(resolvePendingStudentSurvey(data, survey.id), null);
});

test("handles a legacy response with only a survey ID", () => {
  const data = { survey: legacy, hasSubmitted: false, response: null };
  assert.deepEqual(getPendingStudentSurveys(data), [legacy]);
  assert.equal(getStudentSurveyHref(legacy), "/student/assessment/take/survey-a");
  assert.deepEqual(resolvePendingStudentSurvey(data, legacy.id), legacy);
  assert.deepEqual(prepareStudentSurveySubmission(legacy, { first: "ตัวอย่าง", second: 1 }), {
    payload: { answers: [{ questionId: "first", value: "ตัวอย่าง" }, { questionId: "second", value: 1 }] },
  });
});

test("keeps the answering route closed for completed waves while other waves remain open", () => {
  const other = { ...survey, waveId: "wave-b", closesAt };
  const data = { survey, surveys: [other], hasSubmitted: false, response: result };
  assert.equal(resolvePendingStudentSurvey(data, waveId), null);
  assert.deepEqual(resolvePendingStudentSurvey(data, other.waveId), other);
  assert.equal(resolvePendingStudentSurvey(data, "closed-wave"), null);
  const completed = { ...data, surveys: [survey], hasSubmitted: true };
  assert.deepEqual(getPendingStudentSurveys(completed), []);
  assert.equal(resolvePendingStudentSurvey(completed, waveId), null);
});

test("finds the earliest missing required question even when a later question was answered", () => {
  assert.deepEqual(prepareStudentSurveySubmission(survey, { first: "   ", second: 0 }), {
    issue: { index: 0, message: "กรุณาตอบข้อนี้ก่อนส่งแบบสอบถาม" },
  });
});

test("keeps zero and optional blanks out of the wrong branches and ignores unknown keys", () => {
  assert.deepEqual(prepareStudentSurveySubmission(survey, { first: " ตัวอย่าง ", second: 0, optional: "", other: "ข้าม" }), {
    payload: { waveId, answers: [{ questionId: "first", value: "ตัวอย่าง" }, { questionId: "second", value: 0 }] },
  });
});

test("rejects an out-of-range number or invalid calendar date at its original question index", () => {
  const invalid = "กรุณาตรวจสอบรูปแบบหรือช่วงของคำตอบข้อนี้";
  assert.deepEqual(prepareStudentSurveySubmission(survey, { first: "ข้อความ", second: 8 }), { issue: { index: 1, message: invalid } });
  assert.deepEqual(prepareStudentSurveySubmission(survey, { first: "ข้อความ", second: 1.5, optional: "2026-02-30" }), { issue: { index: 2, message: invalid } });
});

test("checks choice membership, duplicate selections and integer scale values", () => {
  const options = [{ label: "ตอบ A", value: "a" }, { label: "ตอบ B", value: "b" }];
  const choices = { ...survey, questions: [question("radio", "SINGLE_CHOICE", { options }), question("checks", "MULTIPLE_CHOICE", { options }), question("scale", "SCALE")] };
  const answers = { radio: "a", checks: ["a", "b"], scale: 3 };
  assert.ok("payload" in prepareStudentSurveySubmission(choices, answers));
  for (const [index, invalid] of [{ radio: "unknown" }, { checks: ["a", "a"] }, { scale: 2.1 }].entries()) {
    const outcome = prepareStudentSurveySubmission(choices, { ...answers, ...invalid });
    assert.equal("issue" in outcome && outcome.issue.index, index);
  }
});

test("an all-optional blank submission gets an actionable form error", () => {
  const optional = { ...survey, questions: [question("first", "TEXTAREA", { isRequired: false })] };
  assert.deepEqual(prepareStudentSurveySubmission(optional, {}), {
    issue: { index: null, message: "กรุณาตอบอย่างน้อย 1 ข้อก่อนส่งแบบสอบถาม" },
  });
});
