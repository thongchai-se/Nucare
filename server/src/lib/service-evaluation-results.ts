type RatingGroup = { questionIndex: number; score: number; count: number };

/** รวมค่าเฉลี่ยจากจำนวนคำตอบแต่ละระดับโดยคงคะแนน 0 และแยกกรณียังไม่มีคำตอบ */
export function summarizeServiceEvaluation(questions: string[], groups: RatingGroup[]) {
  const distributions = questions.map(() => [0, 0, 0, 0, 0, 0]);
  for (const { questionIndex, score, count } of groups) {
    distributions[questionIndex][score] = count;
  }

  let totalScore = 0;
  let totalRatings = 0;
  const questionResults = questions.map((question, index) => {
    const distribution = distributions[index];
    const count = distribution.reduce((sum, ratingCount) => sum + ratingCount, 0);
    const score = distribution.reduce((sum, ratingCount, level) => sum + ratingCount * level, 0);
    totalRatings += count;
    totalScore += score;
    return { question, count, average: count ? score / count : null, distribution };
  });

  return { average: totalRatings ? totalScore / totalRatings : null, questions: questionResults };
}
