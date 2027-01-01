import assert from "node:assert/strict";
import { test } from "node:test";
import { assessmentScoreText } from "./assessment-score";

test("GHQ-28 แสดงเต็ม 28 ผลเก่าที่แปลงไม่ได้บอกว่าเป็นคะแนนรวม แบบอื่นแสดงตามเดิม", () => {
  assert.equal(assessmentScoreText({ totalScore: 70, maxScore: 84, symptomScore: 23 }), "23/28");
  assert.equal(assessmentScoreText({ totalScore: 70, maxScore: 84, symptomScore: null }), "คะแนนรวม 70/84");
  assert.equal(assessmentScoreText({ totalScore: 16, maxScore: 27 }), "16/27");
  assert.equal(assessmentScoreText({ totalScore: null, maxScore: null }), "—");
});
