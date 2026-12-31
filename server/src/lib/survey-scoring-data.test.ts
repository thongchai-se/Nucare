import assert from "node:assert/strict";
import test from "node:test";
import { calculateSurveyMaxScore, calculateSurveyResponseScore, type SurveyQuestionForScore } from "./survey-scoring";

const question: SurveyQuestionForScore = {
  id: "q", type: "SINGLE_CHOICE", minValue: null, maxValue: null,
  options: [
    { label: "คะแนนเป็นข้อความ", value: "a", score: "3" },
    { label: "คะแนนว่าง", value: "2", score: "" },
    { label: "คะแนนไม่ใช่ตัวเลข", value: "x", score: "abc" },
  ],
};

test("คะแนนตัวเลือกที่เป็นข้อความถูกแปลง ค่าว่างหรือไม่ใช่ตัวเลขใช้ค่าตัวเลือกแทน", () => {
  const score = (value: string) => calculateSurveyResponseScore([question], [{ questionId: "q", value }]);
  assert.equal(calculateSurveyMaxScore([question]), 3);
  assert.deepEqual([score("a"), score("2"), score("x")], [3, 2, 0]);
});
