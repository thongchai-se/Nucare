import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RiskLevel, SurveyInstrumentCode, SurveyQuestionType } from "@prisma/client";
import { fakeDb } from "../test-support/fake-prisma";
import { getLatestSurveyResultsForStudents } from "./survey-results";

const row = (id: string, studentId: string, extra: object = {}) => ({
  id, studentId, submittedAt: new Date("2026-12-01"), totalScore: 40, maxScore: 84, scoredAt: new Date("2026-12-01"),
  riskLevel: RiskLevel.HIGH, instrument: "GHQ-28", scoringSnapshot: { urgent: true }, waveId: "w1", surveyId: "g",
  wave: { id: "w1", label: "รอบ 1" }, survey: { title: "GHQ-28", instrumentCode: SurveyInstrumentCode.GHQ28 },
  ...extra,
});

describe("getLatestSurveyResultsForStudents", () => {
  it("ไม่มีรหัสนิสิตไม่อ่านฐาน", async () => {
    const result = await getLatestSurveyResultsForStudents(["", ""], fakeDb<any>({}));
    assert.equal(result.size, 0);
  });

  it("คืนผลหนึ่งรายการต่อคน โดยผลต่อเนื่องที่สูงกว่ายกระดับได้", async () => {
    let ids: string[] = [];
    const db = fakeDb<any>({
      surveyResponse: {
        findMany: async (args) => {
          ids = args.where.studentId.in;
          return [
            row("a", "u1"),
            row("b", "u2", { riskLevel: RiskLevel.MEDIUM, scoringSnapshot: null, totalScore: 8, submittedAt: new Date("2026-12-01") }),
            row("c", "u2", {
              riskLevel: RiskLevel.HIGH, totalScore: 12, instrument: "9Q", surveyId: "q9", submittedAt: new Date("2026-12-02"),
              scoringSnapshot: { resultLabel: "ระดับปานกลาง" }, survey: { title: "9Q", instrumentCode: SurveyInstrumentCode.Q9 },
            }),
          ];
        },
      },
    });
    const result = await getLatestSurveyResultsForStudents(["u1", "u2", "u1"], db);
    assert.deepEqual(ids, ["u1", "u2"]);
    assert.deepEqual([result.get("u1")?.urgent, result.get("u1")?.isGhq28, result.get("u1")?.waveLabel], [true, true, "รอบ 1"]);
    assert.deepEqual([result.get("u2")?.instrument, result.get("u2")?.riskLevel, result.get("u2")?.distressLabel], ["9Q", "HIGH", "ระดับปานกลาง"]);
    assert.deepEqual(result.get("u2")?.ghq28, { totalScore: 8, symptomScore: null, riskLevel: "MEDIUM" }, "คะแนน GHQ-28 ไม่หายเมื่อทำแบบอื่นต่อ");
  });

  it("ผลเก่าที่ยังไม่มีคะแนนคำนวณจากคำตอบ และข้ามผลที่ไม่มีคะแนนเลย", async () => {
    const legacy = { totalScore: null, maxScore: 0, scoredAt: null, riskLevel: RiskLevel.NORMAL, instrument: null, scoringSnapshot: null,
      survey: { title: "แบบกำหนดเอง", instrumentCode: SurveyInstrumentCode.CUSTOM } };
    const db = fakeDb<any>({
      surveyResponse: { findMany: async () => [row("a", "u1", { ...legacy, surveyId: "c" }), row("b", "u2", { ...legacy, surveyId: "c" })] },
      surveyAnswer: { findMany: async () => [{ responseId: "a", questionId: "q1", value: 4 }] },
      survey: {
        findMany: async () => [{ id: "c", questions: [{ id: "q1", type: SurveyQuestionType.SCALE, options: null, minValue: 0, maxValue: 5 }] }],
      },
    });
    const result = await getLatestSurveyResultsForStudents(["u1", "u2"], db);
    assert.deepEqual([result.get("u1")?.totalScore, result.get("u1")?.maxScore], [4, 5]);
    assert.equal(result.has("u2"), false);
  });
});
