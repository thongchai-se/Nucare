import type { Ghq28DistressLevel, Survey, SurveyResponseRow } from "@/types/survey";

export type SurveyOverviewSummary = {
  surveyId: string;
  responseCount: number;
  scoredCount: number;
  averageScore: number | null;
  maxScore: number | null;
  scorePercentSum: number;
  latestSubmittedAt: string;
};

/** ป้ายของผลที่ไม่มีระดับความเสี่ยง ซึ่งห้ามแสดงเป็นปกติ คืน null เมื่อใช้ระดับในผลได้ */
export function getUnratedResultLabel(
  { maxScore, riskAssessed, riskLevel, totalScore }: Pick<SurveyResponseRow, "maxScore" | "riskAssessed" | "riskLevel" | "totalScore">,
): string | null {
  if (riskLevel === "NORMAL" && (totalScore === null || maxScore <= 0)) return "ไม่มีคะแนน";
  return riskAssessed ? null : "ไม่จัดระดับ";
}

/** สรุปผลตามเกณฑ์ที่ใช้ตอนส่งคำตอบ โดยนับแต่ละผลในกลุ่มเดียว */
export function summarizeSurveyResponses(responses: readonly SurveyResponseRow[]) {
  const distressCounts: Record<Ghq28DistressLevel, number> = { NORMAL: 0, MILD: 0, MODERATE: 0, SEVERE: 0 };
  const bandCounts = new Map<string, number>();
  let riskAssessedCount = 0;
  let highRiskCount = 0;
  let scoredCount = 0;
  let scoreTotal = 0;
  let latestSubmittedAt: string | null = null;

  for (const response of responses) {
    if (!latestSubmittedAt || response.submittedAt > latestSubmittedAt) latestSubmittedAt = response.submittedAt;
    if (response.riskAssessed) {
      riskAssessedCount++;
      if (response.riskLevel === "HIGH") highRiskCount++;
    }
    if (response.totalScore === null || response.maxScore <= 0) continue;
    scoreTotal += response.totalScore;
    scoredCount++;
    if (response.resultLabel) {
      bandCounts.set(response.resultLabel, (bandCounts.get(response.resultLabel) ?? 0) + 1);
    } else if (response.distressLevel) {
      distressCounts[response.distressLevel]++;
    }
  }

  return { distressCounts, bandCounts, riskAssessedCount, highRiskCount, latestSubmittedAt, averageScore: scoredCount ? scoreTotal / scoredCount : null };
}

/** จับคู่สถิติกับแบบสอบถามทุกแบบและเฉลี่ยเปอร์เซ็นต์โดยให้น้ำหนักเท่ากันต่อผลตอบ */
export function buildSurveyOverview(
  surveys: readonly Pick<Survey, "id" | "title" | "status">[],
  summaries: readonly SurveyOverviewSummary[],
) {
  const bySurveyId = new Map(summaries.map((summary) => [summary.surveyId, summary]));
  let responseCount = 0;
  let scoredCount = 0;
  let scorePercentSum = 0;
  let latestSubmittedAt: string | null = null;

  const rows = surveys.map((survey) => {
    const summary = bySurveyId.get(survey.id);
    if (summary) {
      responseCount += summary.responseCount;
      scoredCount += summary.scoredCount;
      scorePercentSum += summary.scorePercentSum;
      if (!latestSubmittedAt || summary.latestSubmittedAt > latestSubmittedAt) {
        latestSubmittedAt = summary.latestSubmittedAt;
      }
    }

    return {
      survey,
      responseCount: summary?.responseCount ?? 0,
      scoredCount: summary?.scoredCount ?? 0,
      averageScore: summary?.averageScore ?? null,
      maxScore: summary?.maxScore ?? null,
      averagePercent: summary?.scoredCount ? summary.scorePercentSum / summary.scoredCount : null,
      latestSubmittedAt: summary?.latestSubmittedAt ?? null,
    };
  });

  return {
    rows,
    responseCount,
    scoredCount,
    averagePercent: scoredCount ? scorePercentSum / scoredCount : null,
    latestSubmittedAt,
  };
}

/** คงแบบที่เลือกหรือภาพรวมไว้ และเลือกแบบที่มีผู้ตอบก่อนเมื่อเปิดหน้าครั้งแรก */
export function resolveSurveySummaryId(
  surveys: readonly Pick<Survey, "id" | "status" | "responseCount">[],
  choice: string | null,
): string {
  if (choice === "") return "";

  let firstAvailable: string | undefined;
  let firstWithResponses: string | undefined;
  for (const survey of surveys) {
    if (survey.id === choice) return survey.id;
    if (survey.status === "ARCHIVED") continue;
    firstAvailable ??= survey.id;
    if (survey.responseCount > 0) firstWithResponses ??= survey.id;
  }

  return firstWithResponses ?? firstAvailable ?? surveys[0]?.id ?? "";
}
