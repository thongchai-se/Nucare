import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeSurveyScores } from "./survey-score-summary";

const at = (day: number) => new Date(Date.UTC(2026, 11, day));

test("เฉลี่ยคะแนนเฉพาะชุดที่มีคะแนน และนับคำตอบทุกชุด", () => {
  const [summary] = summarizeSurveyScores([
    { surveyId: "a", submittedAt: at(1), totalScore: 10, maxScore: 28, scorePercent: 36 },
    { surveyId: "a", submittedAt: at(3), totalScore: 5, maxScore: 28, scorePercent: null },
    { surveyId: "a", submittedAt: at(2), totalScore: null, maxScore: 28, scorePercent: null },
  ]);

  assert.deepEqual(summary, {
    surveyId: "a", responseCount: 3, scoredCount: 2, averageScore: 7.5, maxScore: 28, scorePercentSum: 54, latestSubmittedAt: at(3),
  });
});

test("ไม่แสดงคะแนนเฉลี่ยเมื่อคะแนนเต็มต่างกันหรือไม่มีคะแนนเลย", () => {
  const summaries = summarizeSurveyScores([
    { surveyId: "mixed", submittedAt: at(1), totalScore: 10, maxScore: 20, scorePercent: 50 },
    { surveyId: "mixed", submittedAt: at(1), totalScore: 10, maxScore: 40, scorePercent: 25 },
    { surveyId: "none", submittedAt: at(1), totalScore: 3, maxScore: 0, scorePercent: null },
  ]);

  assert.deepEqual(summaries.map(({ averageScore, maxScore, scoredCount, scorePercentSum }) => ({ averageScore, maxScore, scoredCount, scorePercentSum })), [
    { averageScore: null, maxScore: null, scoredCount: 2, scorePercentSum: 75 },
    { averageScore: null, maxScore: null, scoredCount: 0, scorePercentSum: 0 },
  ]);
  assert.deepEqual(summarizeSurveyScores([]), []);
});
