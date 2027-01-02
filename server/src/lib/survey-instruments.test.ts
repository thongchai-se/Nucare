import assert from "node:assert/strict";
import { test } from "node:test";
import { RiskLevel, SurveyInstrumentCode } from "@prisma/client";
import { buildFollowUpQuestions, followUpSurveys } from "../seed/follow-up-surveys";
import { FOLLOW_UP_INSTRUMENTS, INSTRUMENT_SCORE_BANDS, selectGroupResult, toScreeningEvents } from "./survey-instruments";
import { bangkokWeekStart, repeatAvailableFrom } from "./survey-follow-up";
import { buildStudentFacingSurveyResult, calculateSurveyMaxScore, enrichSurveyResponseScores } from "./survey-scoring";

test("แบบฟอร์มมีจำนวนข้อและคะแนนเต็มตามต้นฉบับ และช่วงคะแนนครอบทุกคะแนนโดยไม่ซ้อน", () => {
  const expected = { ST5: [5, 15], Q2: [2, 2], Q9: [9, 27], Q8: [8, 52] } as const;
  for (const code of FOLLOW_UP_INSTRUMENTS) {
    const questions = buildFollowUpQuestions(code).map((question) => ({ ...question, id: String(question.order) }));
    assert.equal(questions.length, expected[code][0], code);
    assert.equal(calculateSurveyMaxScore(questions, followUpSurveys[code].title), expected[code][1], code);
    const bands = INSTRUMENT_SCORE_BANDS[code];
    for (let score = 0; score <= expected[code][1]; score += 1) {
      assert.equal(bands.filter(({ min, max }) => score >= min && score <= max).length, 1, `${code} ${score}`);
    }
    assert.doesNotMatch(followUpSurveys[code].description, /คะแนน/);
  }
});

const answer = (code: "Q9" | "Q8" | "ST5", picks: number[]) => {
  const questions = buildFollowUpQuestions(code).map((question) => ({ ...question, id: String(question.order) }));
  return enrichSurveyResponseScores(followUpSurveys[code].title, questions,
    questions.map((question, index) => ({ questionId: question.id, value: question.options[picks[index] ?? 0].value })),
    { instrumentCode: SurveyInstrumentCode[code], scoringRules: { scoreBands: INSTRUMENT_SCORE_BANDS[code] } });
};

test("9Q ข้อคิดทำร้ายตนเองยกเป็นเสี่ยงสูงแม้คะแนนรวมต่ำ", () => {
  const low = answer("Q9", [1, 1]);
  assert.deepEqual([low.totalScore, low.riskLevel, low.urgent], [2, RiskLevel.NORMAL, false]);
  const critical = answer("Q9", [0, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual([critical.totalScore, critical.riskLevel, critical.urgent, critical.riskAssessed], [1, RiskLevel.HIGH, true, true]);
});

test("8Q รวมข้อถามต่อเรื่องการควบคุมไว้ในข้อ 3 และผลที่นักศึกษาเห็นไม่มีคะแนนหรือระดับ", () => {
  assert.equal(answer("Q8", [0, 0, 1]).totalScore, 6);
  const severe = answer("Q8", [1, 0, 2]);
  assert.deepEqual([severe.totalScore, severe.riskLevel, severe.urgent], [15, RiskLevel.HIGH, true]);
  const shown = buildStudentFacingSurveyResult({
    id: "r", submittedAt: new Date(0), totalScore: 15, maxScore: 52, surveyTitle: followUpSurveys.Q8.title,
    riskLevel: severe.riskLevel, resultLabel: severe.resultLabel, instrumentCode: "Q8",
  });
  assert.equal(shown.totalScore, null);
  assert.equal(shown.distressLabel, "ควรขอคำปรึกษาโดยเร็ว");
  assert.equal(shown.advice, "SPECIALIST");
});

test("กลุ่มของนักศึกษา: ผลต่อเนื่องยกระดับได้แต่ลดไม่ได้ และ GHQ-28 รอบใหม่เริ่มนับใหม่", () => {
  const row = (instrumentCode: SurveyInstrumentCode, day: number, riskLevel: RiskLevel) =>
    ({ instrumentCode, riskLevel, submittedAt: new Date(Date.UTC(2027, 0, day)) });
  const ghq = row("GHQ28", 1, "MEDIUM");
  assert.equal(selectGroupResult([]), null);
  assert.equal(selectGroupResult([ghq, row("ST5", 2, "NORMAL"), row("Q9", 2, "MEDIUM")]), ghq);
  assert.equal(selectGroupResult([ghq, row("Q9", 2, "HIGH")])?.instrumentCode, "Q9");
  const later = row("GHQ28", 20, "NORMAL");
  assert.equal(selectGroupResult([later, row("Q9", 2, "HIGH")]), later);
  assert.equal(selectGroupResult([later, row("Q9", 16, "HIGH")])?.instrumentCode, "Q9", "ผล 9Q ที่เพิ่งทำยังนับ");
  assert.equal(selectGroupResult([row("ST5", 3, "MEDIUM")])?.instrumentCode, "ST5");
  const linked = { ...row("CUSTOM", 2, "NORMAL"), waveKind: "FOLLOW_UP" as const };
  assert.equal(selectGroupResult([ghq, linked]), ghq, "แบบที่คณะโยงเองลดกลุ่มไม่ได้");
  assert.equal(selectGroupResult([ghq, { ...linked, riskLevel: "HIGH" as const }])?.instrumentCode, "CUSTOM");
  assert.equal(selectGroupResult([ghq, { ...linked, waveKind: "ROUND" as const }])?.instrumentCode, "CUSTOM", "รอบทั้งกลุ่มยังนับเป็นผลหลัก");
});

test("ทำซ้ำได้เมื่อพ้น 7 วัน และสัปดาห์เริ่มวันจันทร์ตามเวลาไทย", () => {
  const now = new Date("2027-01-08T03:00:00Z");
  assert.equal(repeatAvailableFrom(null, now), null);
  assert.equal(repeatAvailableFrom(new Date("2027-01-01T03:00:00Z"), now), null);
  assert.equal(repeatAvailableFrom(new Date("2027-01-02T03:00:00Z"), now)?.toISOString(), "2027-01-09T03:00:00.000Z");
  assert.equal(bangkokWeekStart(new Date("2027-01-03T16:59:00Z")).toISOString(), "2026-12-27T17:00:00.000Z");
  assert.equal(bangkokWeekStart(new Date("2027-01-03T17:00:00Z")).toISOString(), "2027-01-03T17:00:00.000Z");
});

test("แบบที่ทำต่อกันนับเป็นการประเมินครั้งเดียวและไม่ลดกลุ่ม", () => {
  const day = 86_400_000;
  const row = (instrumentCode: SurveyInstrumentCode, atDay: number, riskLevel: "NORMAL" | "MEDIUM" | "HIGH", studentId = "a") =>
    ({ studentId, surveyId: instrumentCode, instrumentCode, submittedAt: new Date(atDay * day), riskLevel });
  assert.deepEqual(toScreeningEvents([
    row("ST5", 1, "NORMAL"), row("GHQ28", 0, "MEDIUM"), row("Q9", 2, "HIGH"), row("Q8", 3, "NORMAL"),
    row("GHQ28", 0, "NORMAL", "b"),
    row("ST5", 60, "NORMAL"),
    row("GHQ28", 90, "NORMAL"),
  ]).map(({ studentId, submittedAt, riskLevel }) => [studentId, submittedAt.getTime() / day, riskLevel]), [
    ["a", 0, "HIGH"], ["b", 0, "NORMAL"], ["a", 60, "HIGH"], ["a", 90, "NORMAL"],
  ]);
});
