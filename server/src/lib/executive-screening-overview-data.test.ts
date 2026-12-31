import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { RiskLevel, SurveyInstrumentCode, SurveyWaveStatus } from "@prisma/client";
import { useFakePrisma } from "../test-support/fake-prisma";
import { buildExecutiveScreeningOverview } from "./executive-screening-overview";

const wave = (id: string, surveyId: string, title: string, instrumentCode: SurveyInstrumentCode) => ({
  id, surveyId, label: id, opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: null, status: SurveyWaveStatus.OPEN,
  survey: { id: surveyId, title, instrumentCode }, assignments: [{ completedAt: new Date() }],
});

const setup = (t: TestContext, waves: ReturnType<typeof wave>[], seen: string[][] = []) => useFakePrisma(t, {
  surveyWave: { findMany: async () => waves },
  surveyResponse: {
    findMany: async (args) => {
      seen.push(args.where.waveId.in);
      return args.where.waveId.in.map((waveId: string) => ({
        waveId, totalScore: 30, riskLevel: RiskLevel.HIGH, instrument: null, scoringSnapshot: null,
        survey: { title: "GHQ-28" }, student: { studyYear: 1 },
      }));
    },
  },
});

describe("buildExecutiveScreeningOverview", () => {
  const waves = [
    wave("w1", "g", "แบบ GHQ-28 ประจำปี", SurveyInstrumentCode.CUSTOM),
    wave("w2", "c", "แบบสอบถามใหม่", SurveyInstrumentCode.CUSTOM),
  ];

  it("ค่าเริ่มต้นเป็น GHQ-28 รวมแบบที่ชื่อเป็น GHQ-28 และดึงคำตอบเฉพาะรอบนั้น", async (t) => {
    const seen: string[][] = [];
    setup(t, waves, seen);
    const result = await buildExecutiveScreeningOverview();
    assert.equal(result.instrumentCode, "GHQ28");
    assert.equal(result.instrumentLabel, "GHQ-28");
    assert.deepEqual(seen, [["w1"]]);
    assert.deepEqual([result.rounds[0]?.avgScore, result.rounds[0]?.highRiskCount], [30, 1]);
    assert.deepEqual(result.availableInstruments.map((item) => item.code).sort(), ["CUSTOM", "CUSTOM:c", "GHQ28"]);
  });

  it("เลือกแบบกำหนดเองรายฉบับได้ และรหัสที่ไม่มีรอบไม่อ่านคำตอบ", async (t) => {
    const seen: string[][] = [];
    setup(t, waves, seen);
    const custom = await buildExecutiveScreeningOverview({ instrumentCode: "CUSTOM:c", studyYear: 1 });
    assert.equal(custom.instrumentLabel, "แบบสอบถามใหม่");
    assert.deepEqual(custom.series.highRiskOverall, [1]);
    const none = await buildExecutiveScreeningOverview({ instrumentCode: "missing" });
    assert.deepEqual(none.rounds, []);
    assert.equal(seen.length, 1);
  });
});
