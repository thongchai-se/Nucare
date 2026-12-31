import { calculateSurveyScorePercent } from "./survey-scoring";

type ScoredResponse = {
  surveyId: string; submittedAt: Date; totalScore: number | null; maxScore: number; scorePercent: number | null;
};

/** สรุปคะแนนแยกแบบสอบถาม คะแนนเฉลี่ยแสดงเฉพาะเมื่อคำตอบทุกชุดใช้คะแนนเต็มเดียวกัน จึงเทียบกันได้ */
export function summarizeSurveyScores(responses: readonly ScoredResponse[]) {
  const surveys = new Map<string, {
    responseCount: number; scoredCount: number; scoreSum: number; percentSum: number; maxScores: Set<number>; latest: Date;
  }>();
  for (const { surveyId, submittedAt, totalScore, maxScore, scorePercent } of responses) {
    const row = surveys.get(surveyId)
      ?? { responseCount: 0, scoredCount: 0, scoreSum: 0, percentSum: 0, maxScores: new Set<number>(), latest: submittedAt };
    surveys.set(surveyId, row);
    row.responseCount += 1;
    if (submittedAt > row.latest) row.latest = submittedAt;
    if (totalScore === null || maxScore <= 0) continue;
    row.scoredCount += 1;
    row.scoreSum += totalScore;
    row.percentSum += scorePercent ?? calculateSurveyScorePercent(totalScore, maxScore) ?? 0;
    row.maxScores.add(maxScore);
  }
  return [...surveys].map(([surveyId, row]) => {
    const comparable = row.maxScores.size === 1;
    return {
      surveyId,
      responseCount: row.responseCount,
      scoredCount: row.scoredCount,
      averageScore: comparable ? row.scoreSum / row.scoredCount : null,
      maxScore: comparable ? [...row.maxScores][0] : null,
      scorePercentSum: row.percentSum,
      latestSubmittedAt: row.latest,
    };
  });
}
