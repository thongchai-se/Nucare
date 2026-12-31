import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { RiskLevel, SurveyInstrumentCode, SurveyQuestionType, SurveyWaveStatus } from "@prisma/client";
import { useFakePrisma } from "../test-support/fake-prisma";
import { buildScreeningRoundComparison } from "./executive-screening-comparison";

const wave = (id: string, surveyId: string, day: string, responses: number, instrumentCode: SurveyInstrumentCode = SurveyInstrumentCode.CUSTOM) => ({
  id, surveyId, label: id, opensAt: new Date(`${day}T00:00:00Z`), closesAt: null, status: SurveyWaveStatus.OPEN,
  survey: { id: surveyId, title: `แบบ ${surveyId}`, instrumentCode },
  _count: { responses },
  assignments: [{ completedAt: new Date() }, { completedAt: null }],
});

const response = (id: string, studentId: string, totalScore: number | null, code: string) => ({
  id, studentId, totalScore, maxScore: 10, riskLevel: RiskLevel.NORMAL, instrument: null, scoringSnapshot: null,
  submittedAt: new Date("2026-06-01T00:00:00Z"),
  student: { id: studentId, studentId: code, studyYear: 2, section: "1" },
});

const setup = (t: TestContext, waves: ReturnType<typeof wave>[]) => useFakePrisma(t, {
  surveyWave: { findMany: async () => waves },
  surveyResponse: {
    findMany: async (args) => args.where.waveId === "w1"
      ? [response("a1", "u1", null, "6511111111"), response("a2", "u2", 5, "6522222222")]
      : [response("b1", "u1", 2, "6511111111")],
  },
  survey: {
    findMany: async () => [{
      id: "s1", title: "แบบ s1", instrumentCode: SurveyInstrumentCode.CUSTOM,
      questions: [{ id: "q1", type: SurveyQuestionType.SCALE, options: null, minValue: 0, maxValue: 5 }],
    }],
  },
  surveyAnswer: { findMany: async () => [{ responseId: "a1", questionId: "q1", value: 4 }] },
});

describe("buildScreeningRoundComparison", () => {
  it("เลือกสองรอบล่าสุดของแบบเดียวกันและคำนวณคะแนนเก่าจากคำตอบ", async (t) => {
    setup(t, [wave("w1", "s1", "2026-01-01", 2), wave("w2", "s1", "2026-06-01", 1), wave("w3", "s1", "2026-09-01", 0)]);
    const result = await buildScreeningRoundComparison({ instrumentCode: "CUSTOM" });
    assert.equal(result.instrumentLabel, "แบบประเมินกำหนดเอง");
    assert.deepEqual([result.round1?.id, result.round2?.id], ["w1", "w2"]);
    assert.equal(result.round1?.startsAt, "2026-01-01T00:00:00.000Z");
    assert.deepEqual(result.round1?.assignmentSummary, { assignedCount: 2, completedCount: 1, pendingCount: 1, overdueCount: 0 });
    assert.equal(result.rows.length, 1);
    assert.deepEqual(
      [result.rows[0]?.round1.score, result.rows[0]?.round2.score, result.rows[0]?.deltaScore, result.rows[0]?.round1.distressLabel],
      [4, 2, -2, "ไม่จัดระดับ"],
    );
    assert.equal(result.summary.improvedCount, 1);
  });

  it("รับรหัสแบบประเมินแบบเก่าแทนรหัสรอบ และตัวกรองชั้นปีที่ไม่ตรงได้แถวว่าง", async (t) => {
    setup(t, [wave("w1", "s1", "2026-01-01", 2), wave("w2", "s1", "2026-06-01", 1)]);
    const result = await buildScreeningRoundComparison({ instrumentCode: "s1", fromSurveyId: "w1", toSurveyId: "s1", studyYear: 1 });
    assert.equal(result.instrumentLabel, "แบบ s1");
    assert.equal(result.round2?.id, "w2");
    assert.deepEqual(result.rows, []);
  });

  it("ไม่เทียบรอบของคนละแบบกัน", async (t) => {
    setup(t, [wave("w1", "s1", "2026-01-01", 2), wave("w2", "s2", "2026-06-01", 1)]);
    const result = await buildScreeningRoundComparison({ instrumentCode: "CUSTOM", fromSurveyId: "w1", toSurveyId: "w2" });
    assert.equal(result.round2?.id, "w2");
    assert.equal(result.summary.comparedCount, 0);
  });

  it("GHQ-28 มีรอบที่มีคำตอบไม่ถึงสองรอบ จึงไม่เลือกรอบให้", async (t) => {
    setup(t, [wave("w1", "s1", "2026-01-01", 2, SurveyInstrumentCode.GHQ28), wave("w2", "s1", "2026-06-01", 0, SurveyInstrumentCode.GHQ28)]);
    const result = await buildScreeningRoundComparison();
    assert.equal(result.availableRounds.length, 2);
    assert.equal(result.availableRounds[0]?.instrumentLabel, "GHQ-28");
    assert.equal(result.round1, null);
    assert.deepEqual(result.rows, []);
  });
});
