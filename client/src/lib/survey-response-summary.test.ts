import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSurveyOverview, getUnratedResultLabel, resolveSurveySummaryId, summarizeSurveyResponses } from "./survey-response-summary";
import type { SurveyResponseRow } from "@/types/survey";

const draft = { id: "draft", status: "DRAFT", responseCount: 0 } as const;
const published = { id: "published", status: "PUBLISHED", responseCount: 3 } as const;
const archived = { id: "archived", status: "ARCHIVED", responseCount: 20 } as const;
const surveys = [draft, archived, published];

test("สรุปผลตามเวอร์ชันโดยไม่นับซ้ำและหาเวลาส่งล่าสุดจากรายการทั้งหมด", () => {
  const sample: SurveyResponseRow = {
    id: "response", submittedAt: "2026-12-02T00:00:00.000Z", scoredAt: null,
    riskLevel: "HIGH", riskAssessed: true, totalScore: 44, maxScore: 84, scorePercent: 52, instrument: "GHQ-28",
    distressLevel: "SEVERE", student: { id: "student", name: "ตัวอย่าง", studentId: null, studyYear: null, section: null },
  };
  const latest = "2026-12-03T00:00:00.000Z";
  const summary = summarizeSurveyResponses([
    sample,
    { ...sample, id: "new-version", totalScore: 2, riskLevel: "MEDIUM", resultLabel: "ติดตามผล" },
    { ...sample, id: "unscored", submittedAt: latest, totalScore: null, riskLevel: "NORMAL" },
    { ...sample, id: "zero", totalScore: 0, riskLevel: "NORMAL", distressLevel: "NORMAL" },
  ]);

  assert.deepEqual(summary.distressCounts, { NORMAL: 1, MILD: 0, MODERATE: 0, SEVERE: 1 });
  assert.deepEqual([...summary.bandCounts], [["ติดตามผล", 1]]);
  assert.equal(summary.highRiskCount, 1);
  assert.equal(summary.averageScore, 46 / 3);
  assert.equal(summary.latestSubmittedAt, latest);
  assert.equal(summarizeSurveyResponses([]).averageScore, null);
});

test("แบบสอบถามที่คณะไม่ได้ตั้งเกณฑ์แสดงคะแนนโดยไม่นับเป็นปกติหรือคัดกรองสูง", () => {
  const response = {
    id: "custom", submittedAt: "2026-12-02T00:00:00.000Z", scoredAt: null, instrument: "ความพร้อมก่อนฝึกงาน",
    riskLevel: "NORMAL", riskAssessed: false, totalScore: 5, maxScore: 5, scorePercent: 100,
    student: { id: "student", name: "ตัวอย่าง", studentId: null, studyYear: null, section: null },
  } satisfies SurveyResponseRow;
  const summary = summarizeSurveyResponses([response, { ...response, id: "old", riskLevel: "HIGH" }]);
  assert.equal(summary.riskAssessedCount, 0);
  assert.equal(summary.highRiskCount, 0);
  assert.equal(summary.averageScore, 5);
  assert.equal(getUnratedResultLabel(response), "ไม่จัดระดับ");
  assert.equal(getUnratedResultLabel({ ...response, riskAssessed: true }), null);
  assert.equal(getUnratedResultLabel({ ...response, riskAssessed: true, totalScore: null }), "ไม่มีคะแนน");
  assert.equal(getUnratedResultLabel({ ...response, riskAssessed: true, riskLevel: "HIGH", totalScore: null }), null);
});

test("เปิดผลของแบบที่ยังไม่เก็บถาวรและมีผู้ตอบก่อน", () => {
  assert.equal(resolveSurveySummaryId(surveys, null), published.id);
  assert.equal(resolveSurveySummaryId([archived, draft], null), draft.id);
  assert.equal(resolveSurveySummaryId([archived], null), archived.id);
  assert.equal(resolveSurveySummaryId([], null), "");
});

test("คงตัวเลือกภาพรวมและแบบรายรายการ และเลือกใหม่เมื่อแบบเดิมถูกลบ", () => {
  assert.equal(resolveSurveySummaryId(surveys, ""), "");
  assert.equal(resolveSurveySummaryId(surveys, draft.id), draft.id);
  assert.equal(resolveSurveySummaryId(surveys, archived.id), archived.id);
  assert.equal(resolveSurveySummaryId(surveys, "deleted"), published.id);
});

test("ภาพรวมเฉลี่ยจากแต่ละผลตอบ เก็บแบบที่ไม่เคยส่ง และไม่นับผลที่ไม่มีคะแนนเป็นศูนย์", () => {
  const list = surveys.map((survey) => ({ ...survey, title: survey.id }));
  const overview = buildSurveyOverview(list, [
    {
      surveyId: published.id,
      responseCount: 4,
      scoredCount: 3,
      averageScore: 6,
      maxScore: 10,
      scorePercentSum: 180,
      latestSubmittedAt: "2026-11-26T00:00:00.000Z",
    },
    {
      surveyId: archived.id,
      responseCount: 1,
      scoredCount: 1,
      averageScore: 20,
      maxScore: 20,
      scorePercentSum: 100,
      latestSubmittedAt: "2026-11-27T00:00:00.000Z",
    },
  ]);

  assert.deepEqual(overview.rows.map((row) => [row.survey.id, row.responseCount, row.averagePercent]), [
    [draft.id, 0, null],
    [archived.id, 1, 100],
    [published.id, 4, 60],
  ]);
  assert.equal(overview.responseCount, 5);
  assert.equal(overview.scoredCount, 4);
  assert.equal(overview.averagePercent, 70);
  assert.equal(overview.latestSubmittedAt, "2026-11-27T00:00:00.000Z");
  assert.equal(buildSurveyOverview(list, []).averagePercent, null);
});
