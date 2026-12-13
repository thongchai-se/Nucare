import assert from "node:assert/strict";
import test from "node:test";
import { buildRetainedSurveyAnswer, CARE_TEAM_ANSWER_AUDIENCE, EXECUTIVE_ANSWER_AUDIENCE, serializeRetainedSurveyAnswers } from "./survey-answer-retention";

const question = { id: "q1", prompt: "ข้อแรก", order: 1, options: null, retainAnswer: true };

test("requires retention on the server and in the presented form", () => {
  assert.equal(buildRetainedSurveyAnswer({ ...question, retainAnswer: false }, "private", true), null);
  assert.equal(buildRetainedSurveyAnswer(question, "private", false), null);
  assert.deepEqual(buildRetainedSurveyAnswer(question, 0, true), {
    questionId: "q1", value: 0, reviewSnapshot: { prompt: "ข้อแรก", order: 1 },
  });
});

test("records the submitted audience only on retained answers and omits it from display", () => {
  for (const audience of [CARE_TEAM_ANSWER_AUDIENCE, EXECUTIVE_ANSWER_AUDIENCE] as const) {
    const answer = buildRetainedSurveyAnswer(question, "ข้อความ", true, audience);
    assert.ok(answer);
    assert.equal(answer.reviewSnapshot.audience, audience);
    assert.deepEqual(serializeRetainedSurveyAnswers([answer]), [
      { questionId: "q1", prompt: "ข้อแรก", order: 1, value: "ข้อความ" },
    ]);
    assert.equal(buildRetainedSurveyAnswer(question, "ข้อความ", false, audience), null);
  }
});

test("uses recorded prompts and choice labels and excludes legacy answer rows from review", () => {
  const choice = buildRetainedSurveyAnswer({
    ...question, id: "q2", prompt: "ตัวเลือกเดิม", order: 2,
    options: [{ value: "a", label: "ตัวเลือก ก", score: 2 }, { value: "b", label: "ตัวเลือก ข", score: 1 }],
  }, ["b", "a"], true);
  const text = buildRetainedSurveyAnswer(question, "ข้อความ", true);
  assert.ok(choice && text);
  assert.deepEqual(choice.value, ["b", "a"]);
  assert.deepEqual(serializeRetainedSurveyAnswers([choice, { questionId: "legacy", value: "old", reviewSnapshot: null }, text]), [
    { questionId: "q1", prompt: "ข้อแรก", order: 1, value: "ข้อความ" },
    { questionId: "q2", prompt: "ตัวเลือกเดิม", order: 2, value: ["ตัวเลือก ข", "ตัวเลือก ก"] },
  ]);
});
