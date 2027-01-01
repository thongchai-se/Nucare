import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RiskLevel, SurveyInstrumentCode, SurveyQuestionType } from "@prisma/client";
import {
  hasHelpRequest,
  isHelpRequestAnswer,
  ghq28SymptomScore,
  readSymptomCount,
  hasSurveyRiskResult,
  CRITICAL_ANSWER_LABEL,
  hasCriticalGhq28Answer,
  buildStudentFacingSurveyResult,
  calculateSurveyMaxScore,
  calculateSurveyResponseScore,
  enrichSurveyResponseScores,
  findSurveyScoreBand,
  getGhq28DistressLevel,
  getGhq28OptionScore,
  getGhq28RiskLevel,
  getSurveyRiskLevel,
  isRiskAssessed,
  GHQ28_MAX_SCORE,
  needsLegacySurveyScore,
  parseSurveyScoringRules,
  resolveRiskCutoffs,
  surveyScoringRulesSchema,
} from "./survey-scoring";

const ghq28Title = "แบบทดสอบสุขภาพทั่วไป Thai GHQ-28";

it("combines choice points and fixed answer points, including a zero-point choice", () => {
  const questions = [
    { id: "choice", type: SurveyQuestionType.SINGLE_CHOICE, minValue: null, maxValue: null,
      options: [{ label: "A", value: "a", score: 0 }, { label: "B", value: "b", score: 5 }] },
    { id: "text", type: SurveyQuestionType.TEXT, minValue: null, maxValue: null, options: null, pointsWhenAnswered: 2 },
  ];
  assert.equal(calculateSurveyResponseScore(questions, [{ questionId: "choice", value: "a" }]), 0);
  assert.equal(calculateSurveyResponseScore(questions, [{ questionId: "choice", value: "b" }, { questionId: "text", value: "answer" }]), 7);
  assert.equal(calculateSurveyMaxScore(questions), 7);
});

it("matches both ends of score bands, rejects overlap, and gives a gap no level except on GHQ-28", () => {
  const scoreBands = [
    { min: 0, max: 4, label: "ช่วงแรก", riskLevel: RiskLevel.NORMAL },
    { min: 6, max: 10, label: "ช่วงถัดไป", riskLevel: RiskLevel.HIGH },
  ];
  const rules = { scoreBands };
  assert.equal(findSurveyScoreBand(0, rules)?.label, "ช่วงแรก");
  assert.equal(findSurveyScoreBand(4, rules)?.label, "ช่วงแรก");
  assert.equal(findSurveyScoreBand(6, rules)?.label, "ช่วงถัดไป");
  assert.equal(findSurveyScoreBand(10, rules)?.label, "ช่วงถัดไป");
  assert.equal(findSurveyScoreBand(5, rules), null);
  assert.equal(getSurveyRiskLevel("Custom", 6, 10, rules), RiskLevel.HIGH);
  assert.equal(getSurveyRiskLevel("Custom", 5, 10, rules), RiskLevel.NORMAL);
  assert.equal(getSurveyRiskLevel("Custom", 5, 10, { ...rules, riskCutoffs: { medium: 0.5, high: 0.9 } }), RiskLevel.MEDIUM);
  assert.equal(getSurveyRiskLevel(ghq28Title, 6, 84, rules), RiskLevel.HIGH);
  assert.equal(getSurveyRiskLevel(ghq28Title, 5, 84, rules), RiskLevel.NORMAL);
  assert.equal(surveyScoringRulesSchema.safeParse({ scoreBands: [scoreBands[0], { ...scoreBands[1], min: 4 }] }).success, false);
  assert.equal(surveyScoringRulesSchema.safeParse({ scoreBands: [{ ...scoreBands[0], min: 8 }] }).success, false);
});

it("keeps the saved zero score for an unscored questionnaire while recovering legacy results", () => {
  const scored = { totalScore: 0, maxScore: 0, scoredAt: new Date() };
  assert.equal(needsLegacySurveyScore(scored), false);
  assert.equal(needsLegacySurveyScore({ ...scored, scoredAt: null }), true);
  assert.equal(needsLegacySurveyScore({ ...scored, totalScore: null, maxScore: 10 }), true);
});

const createGhq28Question = (id: string, order: number) => ({
  id,
  type: SurveyQuestionType.SINGLE_CHOICE,
  minValue: null,
  maxValue: null,
  options: [
    { label: "ช่อง 1", score: 0, value: `q${order}_1` },
    { label: "ช่อง 2", score: 1, value: `q${order}_2` },
    { label: "ช่อง 3", score: 2, value: `q${order}_3` },
    { label: "ช่อง 4", score: 3, value: `q${order}_4` },
  ],
});

const ghq28Questions = Array.from({ length: 28 }, (_, index) =>
  createGhq28Question(`q-${index + 1}`, index + 1)
);

it("uses the GHQ-28 version's matching band and keeps the standard fallback outside it", () => {
  const scoringRules = { scoreBands: [{ min: 2, max: 2, label: "ติดตามผล", riskLevel: RiskLevel.MEDIUM }] };
  const options = { scoringRules, instrumentCode: SurveyInstrumentCode.GHQ28 };
  const matched = enrichSurveyResponseScores(ghq28Title, ghq28Questions, [{ questionId: "q-1", value: "q1_3" }], options);
  assert.equal(matched.totalScore, 2);
  assert.equal(matched.maxScore, 84);
  assert.equal(matched.resultLabel, "ติดตามผล");
  assert.equal(matched.distressLevel, null);
  assert.equal(matched.riskLevel, RiskLevel.MEDIUM);

  const fallback = enrichSurveyResponseScores(ghq28Title, ghq28Questions, [{ questionId: "q-1", value: "q1_4" }], options);
  assert.equal(fallback.totalScore, 3);
  assert.equal(fallback.resultLabel, null);
  assert.equal(fallback.distressLevel, "NORMAL");
  assert.equal(fallback.riskLevel, RiskLevel.NORMAL);
});

describe("GHQ-28 symptom cutoff", () => {
  const score = (choices: number[]) => enrichSurveyResponseScores(ghq28Title, ghq28Questions,
    ghq28Questions.map(({ id }, index) => ({ questionId: id, value: `q${index + 1}_${(choices[index] ?? 0) + 1}` })),
    { instrumentCode: SurveyInstrumentCode.GHQ28 });
  const fill = (count: number, choice: number) => Array.from({ length: count }, () => choice);

  it("does not flag a student who answers the same as usual on every item", () => {
    const result = score(fill(26, 1));
    assert.equal(result.totalScore, 26);
    assert.equal(result.symptomCount, 0);
    assert.equal(result.riskLevel, RiskLevel.NORMAL);
    assert.equal(result.distressLevel, "NORMAL");
  });

  it("flags six symptoms even when the total is below the old cutoff, and not five", () => {
    const six = score(fill(6, 2));
    assert.equal(six.totalScore, 12);
    assert.equal(six.symptomCount, 6);
    assert.equal(six.riskLevel, RiskLevel.MEDIUM);
    assert.equal(six.distressLevel, "MILD");
    assert.equal(score(fill(5, 3)).riskLevel, RiskLevel.NORMAL);
  });

  it("keeps the shown level consistent with the risk level", () => {
    assert.equal(score([...fill(10, 3)]).distressLevel, "MODERATE");
    const severe = score(fill(15, 3));
    assert.equal(severe.totalScore, 45);
    assert.equal(severe.riskLevel, RiskLevel.HIGH);
    assert.equal(severe.distressLevel, "SEVERE");
  });

  it("reads the frozen count and help request, and tolerates older snapshots", () => {
    assert.equal(readSymptomCount({ symptomCount: 7 }), 7);
    assert.equal(readSymptomCount({}), null);
    assert.equal(readSymptomCount(null), null);
    assert.equal(ghq28SymptomScore({ totalScore: 70, maxScore: 84, scoringSnapshot: { symptomCount: 23 } }), 23);
    assert.equal(ghq28SymptomScore({ totalScore: 9, maxScore: 28, scoringSnapshot: null }), 9);
    assert.equal(ghq28SymptomScore({ totalScore: 70, maxScore: 84, scoringSnapshot: null }), null, "คะแนนรวมแบบ 84 แปลงย้อนหลังไม่ได้");
    assert.equal(hasHelpRequest({ helpRequested: true }), true);
    assert.equal(hasHelpRequest({}), false);
  });

  it("treats only a real request as a help request", () => {
    const question = { type: SurveyQuestionType.TEXTAREA };
    for (const value of ["อยากคุยกับอาจารย์เรื่องเงิน", "ไม่มีใครให้คุยเลย", "ไม่ไหวแล้ว"]) {
      assert.equal(isHelpRequestAnswer(question, value), true, value);
    }
    for (const value of ["", " - ", "ไม่", "ไม่มีค่ะ", "ไม่ต้องการ", "None"]) {
      assert.equal(isHelpRequestAnswer(question, value), false, value);
    }
    assert.equal(isHelpRequestAnswer({ type: SurveyQuestionType.SINGLE_CHOICE }, "q1_1"), false);
  });
});

// ช่วงคะแนนรวมเดิม ใช้เมื่อไม่มีคำตอบรายข้อให้นับอาการ
describe("GHQ-28 Likert scoring", () => {
  it("SC-01 score 0 is NORMAL", () => {
    assert.equal(getGhq28DistressLevel(0)?.level, "NORMAL");
    assert.equal(getGhq28RiskLevel(0), RiskLevel.NORMAL);
    assert.equal(getSurveyRiskLevel(ghq28Title, 0, GHQ28_MAX_SCORE), RiskLevel.NORMAL);
  });

  it("SC-02 score 14 boundary is NORMAL", () => {
    assert.equal(getGhq28DistressLevel(14)?.level, "NORMAL");
    assert.equal(getGhq28RiskLevel(14), RiskLevel.NORMAL);
  });

  it("SC-03 score 15 boundary is MILD", () => {
    assert.equal(getGhq28DistressLevel(15)?.level, "MILD");
    assert.equal(getGhq28RiskLevel(15), RiskLevel.MEDIUM);
  });

  it("SC-04 score 28 boundary is MILD", () => {
    assert.equal(getGhq28DistressLevel(28)?.level, "MILD");
    assert.equal(getGhq28RiskLevel(28), RiskLevel.MEDIUM);
  });

  it("SC-05 score 29 boundary is MODERATE", () => {
    assert.equal(getGhq28DistressLevel(29)?.level, "MODERATE");
    assert.equal(getGhq28RiskLevel(29), RiskLevel.MEDIUM);
  });

  it("SC-06 score 42 boundary is MODERATE", () => {
    assert.equal(getGhq28DistressLevel(42)?.level, "MODERATE");
    assert.equal(getGhq28RiskLevel(42), RiskLevel.MEDIUM);
  });

  it("SC-07 score 43 boundary is SEVERE", () => {
    assert.equal(getGhq28DistressLevel(43)?.level, "SEVERE");
    assert.equal(getGhq28RiskLevel(43), RiskLevel.HIGH);
  });

  it("SC-08 score 84 is SEVERE", () => {
    assert.equal(getGhq28DistressLevel(84)?.level, "SEVERE");
    assert.equal(getGhq28RiskLevel(84), RiskLevel.HIGH);
  });

  it("SC-09 option index scoring and max score 84", () => {
    const options = ghq28Questions[0].options!;
    assert.equal(getGhq28OptionScore(options, "q1_1"), 0);
    assert.equal(getGhq28OptionScore(options, "q1_2"), 1);
    assert.equal(getGhq28OptionScore(options, "q1_3"), 2);
    assert.equal(getGhq28OptionScore(options, "q1_4"), 3);
    assert.equal(calculateSurveyMaxScore(ghq28Questions, ghq28Title), 84);

    const allZeroAnswers = ghq28Questions.map((question) => ({
      questionId: question.id,
      value: `${question.options![0].value}`,
    }));
    assert.equal(
      calculateSurveyResponseScore(ghq28Questions, allZeroAnswers, ghq28Title),
      0
    );

    const allMaxAnswers = ghq28Questions.map((question) => ({
      questionId: question.id,
      value: `${question.options![3].value}`,
    }));
    assert.equal(
      calculateSurveyResponseScore(ghq28Questions, allMaxAnswers, ghq28Title),
      84
    );
  });
});

describe("buildStudentFacingSurveyResult", () => {
  it("ส่งคะแนนและป้ายผลให้นักศึกษาหลังทำแบบ", () => {
    const result = buildStudentFacingSurveyResult({
      id: "resp-1",
      submittedAt: new Date("2026-11-05T03:00:00.000Z"),
      totalScore: 20,
      maxScore: 84,
      surveyTitle: ghq28Title,
    });
    assert.equal(result.id, "resp-1");
    assert.equal(result.totalScore, 20);
    assert.equal(result.maxScore, 84);
    assert.equal(result.distressLevel, "MILD");
    assert.match(String(result.distressLabel), /น้อย|Mild/);
  });

  it("CUSTOM แสดงคะแนนและป้ายระดับจาก riskLevel ให้นักศึกษา", () => {
    const result = buildStudentFacingSurveyResult({
      id: "resp-2",
      submittedAt: "2026-11-12T08:00:00.000Z",
      totalScore: 8,
      maxScore: 12,
      surveyTitle: "แบบประเมินสั้น",
      riskLevel: RiskLevel.MEDIUM,
    });
    assert.equal(result.totalScore, 8);
    assert.equal(result.maxScore, 12);
    assert.equal(result.distressLevel, null);
    assert.equal(result.distressLabel, "ระดับที่ควรติดตาม");
    assert.equal(result.advice, "ADVISOR");
  });

  it("CUSTOM ที่ไม่ใช้วัดความเสี่ยงแสดงคะแนนโดยไม่มีป้ายระดับ", () => {
    const result = buildStudentFacingSurveyResult({
      id: "resp-3",
      submittedAt: "2026-11-12T08:00:00.000Z",
      totalScore: 10,
      maxScore: 12,
      surveyTitle: "แบบประเมินสั้น",
      riskLevel: null,
    });
    assert.equal(result.totalScore, 10);
    assert.equal(result.distressLabel, null);
    assert.equal(result.advice, null);
  });

  it("แนะนำผู้เชี่ยวชาญเมื่อเสี่ยงสูง และดูแลตัวเองเมื่อปกติ", () => {
    const adviceFor = (riskLevel: RiskLevel) => buildStudentFacingSurveyResult({
      id: "resp-4", submittedAt: "2026-11-12T08:00:00.000Z", totalScore: 10, maxScore: 12, surveyTitle: "แบบประเมินสั้น", riskLevel,
    }).advice;
    assert.deepEqual([adviceFor(RiskLevel.HIGH), adviceFor(RiskLevel.NORMAL)], ["SPECIALIST", "SELF_CARE"]);
  });
});

describe("getSurveyRiskLevel — CUSTOM scoring rules", () => {
  const customTitle = "แบบประเมินความเครียดภายในคณะ";

  it("ไม่จัดระดับความเสี่ยงเมื่อคณะยังไม่กำหนดเกณฑ์ แม้ได้คะแนนเต็ม", () => {
    assert.equal(getSurveyRiskLevel(customTitle, 34, 100), RiskLevel.NORMAL);
    assert.equal(getSurveyRiskLevel(customTitle, 100, 100), RiskLevel.NORMAL);
    assert.equal(getSurveyRiskLevel(customTitle, 100, 100, { scoreBands: [] }, SurveyInstrumentCode.CUSTOM), RiskLevel.NORMAL);
  });

  it("ใช้ riskCutoffs ที่แอดมินกำหนดกับ CUSTOM", () => {
    const rules = { riskCutoffs: { medium: 0.5, high: 0.8 } };
    assert.equal(getSurveyRiskLevel(customTitle, 40, 100, rules, SurveyInstrumentCode.CUSTOM), RiskLevel.NORMAL);
    assert.equal(getSurveyRiskLevel(customTitle, 50, 100, rules, SurveyInstrumentCode.CUSTOM), RiskLevel.MEDIUM);
    assert.equal(getSurveyRiskLevel(customTitle, 80, 100, rules, SurveyInstrumentCode.CUSTOM), RiskLevel.HIGH);
  });

  it("กฎที่มีแค่หมายเหตุไม่นับเป็นเกณฑ์ความเสี่ยง", () => {
    assert.equal(
      getSurveyRiskLevel(customTitle, 90, 100, { note: "x" }, SurveyInstrumentCode.CUSTOM),
      RiskLevel.NORMAL
    );
  });

  it("GHQ28 ไม่เปลี่ยน แม้มีกฎ riskCutoffs", () => {
    const rules = { riskCutoffs: { medium: 0.9, high: 0.95 } };
    assert.equal(
      getSurveyRiskLevel(ghq28Title, 43, GHQ28_MAX_SCORE, rules, SurveyInstrumentCode.GHQ28),
      RiskLevel.HIGH
    );
    assert.equal(
      getSurveyRiskLevel("ชื่อทั่วไป", 43, GHQ28_MAX_SCORE, rules, SurveyInstrumentCode.GHQ28),
      RiskLevel.HIGH
    );
  });

  it("resolveRiskCutoffs / parseSurveyScoringRules จัดการค่าไม่ถูกต้อง", () => {
    assert.deepEqual(resolveRiskCutoffs(null, SurveyInstrumentCode.CUSTOM), { medium: 0.34, high: 0.67 });
    assert.equal(parseSurveyScoringRules({ riskCutoffs: { medium: 0.9, high: 0.5 } }), null);
    assert.equal(parseSurveyScoringRules(null), null);
    assert.deepEqual(parseSurveyScoringRules({ riskCutoffs: { medium: 0.4, high: 0.6 } })?.riskCutoffs, {
      medium: 0.4,
      high: 0.6,
    });
  });

  it("enrichSurveyResponseScores ใช้กฎจากเวอร์ชัน", () => {
    const questions = [
      {
        id: "q1",
        type: SurveyQuestionType.SCALE,
        options: null,
        minValue: 1,
        maxValue: 10,
      },
    ];
    const answers = [{ questionId: "q1", value: 5 }];
    const withoutCriteria = enrichSurveyResponseScores(customTitle, questions, answers);
    assert.equal(withoutCriteria.totalScore, 5);
    assert.equal(withoutCriteria.riskLevel, RiskLevel.NORMAL);
    assert.equal(withoutCriteria.riskAssessed, false);
    const strict = enrichSurveyResponseScores(customTitle, questions, answers, {
      scoringRules: { riskCutoffs: { medium: 0.6, high: 0.9 } },
      instrumentCode: SurveyInstrumentCode.CUSTOM,
    });
    assert.equal(strict.riskLevel, RiskLevel.NORMAL);
    assert.equal(strict.riskAssessed, true);
    const banded = enrichSurveyResponseScores(customTitle, questions, answers, {
      scoringRules: { scoreBands: [{ min: 5, max: 10, label: "ควรติดตาม", riskLevel: RiskLevel.MEDIUM }] },
      instrumentCode: SurveyInstrumentCode.CUSTOM,
    });
    assert.equal(banded.riskLevel, RiskLevel.MEDIUM);
    assert.equal(banded.riskAssessed, true);
    const outsideBands = enrichSurveyResponseScores(customTitle, questions, [{ questionId: "q1", value: 4 }], {
      scoringRules: { scoreBands: [{ min: 5, max: 10, label: "ควรติดตาม", riskLevel: RiskLevel.MEDIUM }] },
      instrumentCode: SurveyInstrumentCode.CUSTOM,
    });
    assert.equal(outsideBands.riskAssessed, false);
    assert.equal(outsideBands.resultLabel, null);
  });
});

describe("ผลที่ใช้วัดความเสี่ยง", () => {
  it("นับ GHQ-28 เสมอ ส่วนแบบสอบถามอื่นนับเมื่อมีเกณฑ์ตอนส่งคำตอบ", () => {
    assert.equal(isRiskAssessed({ instrument: "GHQ-28", scoringSnapshot: null }), true);
    assert.equal(isRiskAssessed({ instrument: "ความพร้อมก่อนฝึกงาน", scoringSnapshot: null }), false);
    assert.equal(isRiskAssessed({ instrument: "แบบวัดความเครียด", scoringSnapshot: { riskAssessed: true } }), true);
  });

  it("อ่านผลที่ส่งก่อนมีช่อง riskAssessed ได้", () => {
    const instrument = "ความพร้อมก่อนฝึกงาน";
    assert.equal(isRiskAssessed({ instrument, scoringSnapshot: { riskCutoffs: { medium: 0.34, high: 0.67 }, customCutoffsApplied: false } }), false);
    assert.equal(isRiskAssessed({ instrument, scoringSnapshot: { customCutoffsApplied: true } }), true);
    assert.equal(isRiskAssessed({ instrument, scoringSnapshot: { customCutoffsApplied: false, resultLabel: "ควรติดตาม" } }), true);
  });

  it("ผลเก่าที่ไม่ได้บันทึกชื่อเครื่องมือดูจากชื่อแบบประเมิน", () => {
    assert.equal(isRiskAssessed({ instrument: null, surveyTitle: ghq28Title, scoringSnapshot: null }), true);
    assert.equal(isRiskAssessed({ instrument: null, surveyTitle: "แบบสอบถามทั่วไป", scoringSnapshot: null }), false);
  });

  it("ผลที่ไม่ใช้วัดความเสี่ยงไม่ถูกนับเป็นปกติหรือเสี่ยง", () => {
    assert.equal(hasSurveyRiskResult({ totalScore: 4, riskLevel: RiskLevel.NORMAL, riskAssessed: false }), false);
    assert.equal(hasSurveyRiskResult({ totalScore: 4, riskLevel: RiskLevel.HIGH, riskAssessed: false }), false);
    assert.equal(hasSurveyRiskResult({ totalScore: 4, riskLevel: RiskLevel.NORMAL, riskAssessed: true }), true);
  });
});

describe("GHQ-28 answers about not wanting to live", () => {
  const prompts = new Map([
    [24, "รู้สึกไม่คุ้มค่าที่จะมีชีวิตอยู่ต่อไป"], [25, "คิดว่ามีความเป็นไปได้ที่อยากจบชีวิตตัวเอง"],
    [27, "พบว่าตัวเองรู้สึกอยากตายไปให้พ้น ๆ"], [28, "พบว่ามีความรู้สึกที่อยากจะทำลายชีวิตตัวเองเข้ามาอยู่ในความคิดเสมอ"],
  ]);
  const questions = ghq28Questions.map((question, index) => ({ ...question, prompt: prompts.get(index + 1) ?? "ข้อทั่วไป" }));
  const score = (choice: (order: number) => number, options?: Parameters<typeof enrichSurveyResponseScores>[3]) =>
    enrichSurveyResponseScores(ghq28Title, questions, questions.map(({ id }, index) => ({
      questionId: id, value: `q${index + 1}_${choice(index + 1) + 1}`,
    })), options);

  it("one such answer raises a low total to HIGH and never shows as normal", () => {
    for (const order of prompts.keys()) {
      const result = score((current) => current === order ? 2 : 0);
      assert.equal(result.totalScore, 2);
      assert.equal(result.riskLevel, RiskLevel.HIGH, `ข้อ ${order}`);
      assert.deepEqual([result.distressLevel, result.distressLabel, result.resultLabel], [null, null, CRITICAL_ANSWER_LABEL]);
    }
  });

  it("outranks a custom score band", () => {
    const scoringRules = { scoreBands: [{ min: 0, max: 84, label: "ปกติ", riskLevel: RiskLevel.NORMAL }] };
    const result = score((order) => order === 25 ? 3 : 0, { scoringRules, instrumentCode: SurveyInstrumentCode.GHQ28 });
    assert.deepEqual([result.riskLevel, result.resultLabel], [RiskLevel.HIGH, CRITICAL_ANSWER_LABEL]);
  });

  it("leaves the first two choices, other questions and already high totals to the total score", () => {
    assert.equal(score((order) => prompts.has(order) ? 1 : 0).riskLevel, RiskLevel.NORMAL);
    assert.equal(score((order) => order === 23 ? 3 : 0).riskLevel, RiskLevel.NORMAL);
    const severe = score(() => 3);
    assert.deepEqual([severe.riskLevel, severe.distressLevel, severe.resultLabel], [RiskLevel.HIGH, "SEVERE", null]);
    assert.equal(severe.urgent, true);
    assert.equal(score((order) => order === 23 ? 3 : 0).urgent, false);
  });

  it("still recognises the standard questions after their wording changes", () => {
    const standard = { ...questions[24], prompt: "ข้อความใหม่", options: [0, 1, 2, 3].map((index) => ({ label: `${index}`, score: index, value: `ghq28_q25_${index + 1}` })) };
    assert.equal(hasCriticalGhq28Answer([standard], [{ questionId: standard.id, value: "ghq28_q25_3" }]), true);
  });
});

describe("hasSurveyRiskResult", () => {
  it("ไม่ถือว่าคำตอบที่ไม่มีคะแนนเป็นผลปกติ", () => {
    assert.equal(hasSurveyRiskResult({ totalScore: null, riskLevel: RiskLevel.NORMAL, riskAssessed: true }), false);
  });
  it("คะแนน 0 และคำตอบที่ถูกยกระดับยังนับเป็นผลคัดกรอง", () => {
    assert.equal(hasSurveyRiskResult({ totalScore: 0, riskLevel: RiskLevel.NORMAL, riskAssessed: true }), true);
    assert.equal(hasSurveyRiskResult({ totalScore: null, riskLevel: RiskLevel.HIGH, riskAssessed: true }), true);
  });
});
