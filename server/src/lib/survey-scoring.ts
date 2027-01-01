import { Prisma, RiskLevel, SurveyInstrumentCode, SurveyQuestionType } from "@prisma/client";
import { z } from "zod";
import { INSTRUMENT_LABEL, Q8_URGENT_SCORE } from "./survey-instruments";

const scoreBandSchema = z.object({
  min: z.number().int().min(-2147483648).max(2147483647),
  max: z.number().int().min(-2147483648).max(2147483647),
  label: z.string().trim().min(1).max(120),
  riskLevel: z.nativeEnum(RiskLevel),
}).strict().refine((band) => band.min <= band.max, { path: ["max"], message: "คะแนนสิ้นสุดต้องไม่น้อยกว่าคะแนนเริ่มต้น" });

/**
 * ใช้ช่วงคะแนนรวมก่อน แล้วจึงใช้เกณฑ์สำรองของแบบประเมินเมื่อคะแนนอยู่นอกช่วง
 */
export const surveyScoringRulesSchema = z
  .object({
    maxScore: z.number().int().positive().max(100000).optional(),
    riskCutoffs: z
      .object({
        medium: z.number().gt(0).lte(1),
        high: z.number().gt(0).lte(1),
      })
      .strict()
      .refine((cutoffs) => cutoffs.medium < cutoffs.high, {
        message: "คะแนนเริ่มต้นของระดับควรติดตามต้องต่ำกว่าระดับควรขอคำปรึกษา",
      })
      .optional(),
    note: z.string().trim().max(500).optional(),
    scoreBands: z.array(scoreBandSchema).max(20).optional(),
  })
  .strict()
  .refine(({ scoreBands }) => {
    const sorted = [...(scoreBands ?? [])].sort((first, second) => first.min - second.min);
    return sorted.every((band, index) => index === 0 || band.min > sorted[index - 1].max);
  }, { path: ["scoreBands"], message: "ช่วงคะแนนซ้อนกัน กรุณาปรับให้แต่ละคะแนนอยู่ในช่วงเดียว" });

export type SurveyScoringRules = z.infer<typeof surveyScoringRulesSchema>;
export type SurveyScoreBand = z.infer<typeof scoreBandSchema>;

/** จับคู่คะแนนรวมกับช่วงที่รวมค่าขอบทั้งสองด้าน */
export function findSurveyScoreBand(score: number | null, rules?: SurveyScoringRules | null): SurveyScoreBand | null {
  if (score === null) return null;
  return rules?.scoreBands?.find(({ min, max }) => score >= min && score <= max) ?? null;
}

/** อ่านชื่อผลที่ตรึงไว้ตอนส่งแบบสอบถาม */
export function readSurveyResultLabel(snapshot: unknown): string | null {
  if (typeof snapshot !== "object" || snapshot === null || !("resultLabel" in snapshot)) return null;
  const label = snapshot.resultLabel;
  return typeof label === "string" && label.length > 0 && label.length <= 120 ? label : null;
}

/** จำนวนข้อที่มีอาการของ GHQ-28 ที่ตรึงไว้ตอนส่ง ผลก่อนเปลี่ยนเกณฑ์ไม่มีค่านี้ */
export function readSymptomCount(snapshot: unknown): number | null {
  if (typeof snapshot !== "object" || snapshot === null || !("symptomCount" in snapshot)) return null;
  return typeof snapshot.symptomCount === "number" ? snapshot.symptomCount : null;
}

/** นักศึกษาเขียนขอความช่วยเหลือไว้ในข้อท้ายของแบบประเมินหรือไม่ */
export function hasHelpRequest(snapshot: unknown): boolean {
  return typeof snapshot === "object" && snapshot !== null && "helpRequested" in snapshot && snapshot.helpRequested === true;
}

/** คำตอบสั้นที่แปลว่าไม่ขอความช่วยเหลือ เทียบทั้งข้อความเพื่อไม่ตัดประโยคอย่าง "ไม่มีใครให้คุย" ทิ้ง */
const NO_HELP_ANSWER = /^(?:[-–—.\s]*|(?:ไม่|ไม่มี|ไม่ต้องการ|ไม่ต้อง|ยังไม่มี|ยังไม่ต้องการ)\s*(?:ครับ|คับ|ค่ะ|คะ)?|no|none|n\/a)$/i;

/** คำตอบแบบข้อความของ GHQ-28 คือข้อที่ถามว่าต้องการให้ใครช่วยเรื่องใด */
export function isHelpRequestAnswer(question: { type: SurveyQuestionType }, value: unknown): boolean {
  return question.type === SurveyQuestionType.TEXTAREA && typeof value === "string" && !NO_HELP_ANSWER.test(value.trim());
}

/** ผลนี้มีคำตอบที่ต้องติดต่อโดยเร็วหรือไม่ ตรึงไว้ตอนส่งเพราะไม่ได้เก็บคำตอบรายข้อเสมอ */
export function isUrgentSurveyResult(snapshot: unknown): boolean {
  return typeof snapshot === "object" && snapshot !== null && "urgent" in snapshot && snapshot.urgent === true;
}

/** แปลงค่า JSON จากฐานข้อมูลเป็นกฎคะแนนที่ผ่านการตรวจแล้ว; ค่าไม่ถูกต้องคืน null (ใช้เกณฑ์เริ่มต้น) */
export function parseSurveyScoringRules(raw: unknown): SurveyScoringRules | null {
  if (raw === null || raw === undefined) {
    return null;
  }

  const parsed = surveyScoringRulesSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export type SurveyQuestionForScore = {
  id: string;
  type: SurveyQuestionType;
  prompt?: string;
  options: Prisma.JsonValue | null;
  minValue: number | null;
  maxValue: number | null;
  pointsWhenAnswered?: number | null;
};

export type SurveyAnswerForScore = {
  questionId: string;
  value: unknown;
};

export type Ghq28DistressLevel = "NORMAL" | "MILD" | "MODERATE" | "SEVERE";

export type Ghq28DistressResult = {
  level: Ghq28DistressLevel;
  labelTh: string;
  labelEn: string;
};

type ScoredSurveyQuestionOption = {
  label: string;
  score: number | null;
  value: string;
};

export const GHQ28_MAX_SCORE = 84;

const normalizeNullableNumber = (value: unknown): number | null => {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const getChoiceOptions = (question: SurveyQuestionForScore): ScoredSurveyQuestionOption[] => {
  if (!Array.isArray(question.options)) {
    return [];
  }

  return question.options.flatMap((option) => {
    if (typeof option !== "object" || option === null || Array.isArray(option)) {
      return [];
    }

    const record = option as Record<string, unknown>;
    const label = typeof record.label === "string" ? record.label.trim() : "";
    const value = typeof record.value === "string" ? record.value.trim() : "";
    const score = normalizeNullableNumber(record.score);

    return label && value ? [{ label, score, value }] : [];
  });
};

const getOptionNumericScore = (option: ScoredSurveyQuestionOption | undefined): number => {
  if (!option) {
    return 0;
  }

  if (typeof option.score === "number" && Number.isFinite(option.score)) {
    return option.score;
  }

  const parsedValue = Number(option.value);
  return Number.isFinite(parsedValue) ? parsedValue : 0;
};

export const isGhq28SurveyTitle = (title: string | null | undefined): boolean =>
  /GHQ\s*-?\s*28/i.test(title || "") || (title || "").includes("แบบทดสอบสุขภาพทั่วไป");

export const getGhq28OptionScore = (
  options: ScoredSurveyQuestionOption[],
  selectedValue: string
): number => {
  const index = options.findIndex((option) => option.value === selectedValue);
  return index >= 0 ? index : 0;
};

/** ผลที่แสดงเมื่อคำตอบรายข้อเข้าเกณฑ์ติดตามทันทีแม้คะแนนรวมไม่สูง ไม่บอกว่าเป็นข้อใด */
export const CRITICAL_ANSWER_LABEL = "ควรขอคำปรึกษาโดยเร็ว";

/** ข้อ 24, 25, 27, 28 ถามเรื่องไม่อยากมีชีวิตอยู่ จับจากข้อความด้วยเพราะค่าตัวเลือกเปลี่ยนได้เมื่อแก้แบบประเมิน */
const CRITICAL_GHQ28_PROMPT = /มีชีวิตอยู่ต่อ|จบชีวิต|อยากตาย|ทำลายชีวิต|ฆ่าตัวตาย/;
const CRITICAL_GHQ28_VALUE = /^ghq28_q(24|25|27|28)_/;
/** ลำดับตัวเลือกที่ GHQ นับว่ามีอาการ (0-0-1-1) คือตั้งแต่ตัวเลือกที่สามขึ้นไป */
const GHQ28_SYMPTOM_OPTION = 2;

/** มีคำตอบเรื่องไม่อยากมีชีวิตอยู่ที่ต้องมีคนติดต่อ ไม่ว่าคะแนนรวมเท่าไร */
export function hasCriticalGhq28Answer(questions: SurveyQuestionForScore[], answers: SurveyAnswerForScore[]): boolean {
  const questionById = new Map(questions.map((question) => [question.id, question]));
  return answers.some(({ questionId, value }) => {
    const question = questionById.get(questionId);
    if (question?.type !== SurveyQuestionType.SINGLE_CHOICE || typeof value !== "string") return false;
    const options = getChoiceOptions(question);
    const critical = CRITICAL_GHQ28_PROMPT.test(question.prompt ?? "")
      || options.some((option) => CRITICAL_GHQ28_VALUE.test(option.value));
    return critical && getGhq28OptionScore(options, value) >= GHQ28_SYMPTOM_OPTION;
  });
}

const CRITICAL_Q9_PROMPT = /ทำร้ายตนเอง|ทำร้ายตัวเอง|ตายไป/;

/** ข้อ 9 ของ 9Q ถามเรื่องคิดทำร้ายตนเอง ตอบว่ามีแม้บางวันต้องมีคนติดต่อ */
export function hasCriticalQ9Answer(questions: SurveyQuestionForScore[], answers: SurveyAnswerForScore[]): boolean {
  const questionById = new Map(questions.map((question) => [question.id, question]));
  return answers.some(({ questionId, value }) => {
    const question = questionById.get(questionId);
    if (!question || !CRITICAL_Q9_PROMPT.test(question.prompt ?? "")) return false;
    return getOptionNumericScore(getChoiceOptions(question).find((option) => option.value === value)) > 0;
  });
}

/** จำนวนข้อที่ตอบว่ามีอาการขึ้นไปที่ถือว่าควรติดตาม ตามจุดตัด 5/6 ของ GHQ-28 ฉบับภาษาไทย */
export const GHQ28_SYMPTOM_CUTOFF = 6;
/** คะแนนรวม 0-84 ที่ถือว่าเสี่ยงสูง */
export const GHQ28_SEVERE_SCORE = 43;

/** นับข้อที่ตอบว่ามีอาการ (0-0-1-1) คำตอบ "เหมือนปกติ" จึงไม่ถูกนับเป็นอาการ */
export function countGhq28Symptoms(questions: SurveyQuestionForScore[], answers: SurveyAnswerForScore[]): number {
  const questionById = new Map(questions.map((question) => [question.id, question]));
  return answers.filter(({ questionId, value }) => {
    const question = questionById.get(questionId);
    return question?.type === SurveyQuestionType.SINGLE_CHOICE && typeof value === "string"
      && getGhq28OptionScore(getChoiceOptions(question), value) >= GHQ28_SYMPTOM_OPTION;
  }).length;
}

/** คะแนนเต็มของ GHQ-28 แบบที่แสดงให้บุคลากร ตรงกับเกณฑ์ 6 คะแนนใน TOR */
export const GHQ28_SYMPTOM_MAX = 28;

/** คะแนน GHQ-28 เต็ม 28 จากผลที่บันทึก คืน null เมื่อผลเก่ามีแต่คะแนนรวมแบบ 84 ซึ่งแปลงย้อนหลังไม่ได้ */
export function ghq28SymptomScore({ totalScore, maxScore, scoringSnapshot }: { totalScore: number | null; maxScore: number; scoringSnapshot: unknown }): number | null {
  return readSymptomCount(scoringSnapshot) ?? (maxScore === GHQ28_SYMPTOM_MAX ? totalScore : null);
}

/**
 * ระดับที่แสดงของ GHQ-28 เมื่อรู้ระดับความเสี่ยงที่บันทึกไว้ ต้องไม่ขัดกัน
 * คะแนนรวมจึงใช้แบ่งระดับน้อยกับปานกลางเท่านั้น ถ้าไม่มีระดับความเสี่ยงจะใช้ช่วงคะแนนรวมเดิม
 */
export const getGhq28DistressLevel = (score: number | null, riskLevel?: RiskLevel | null): Ghq28DistressResult | null => {
  if (score === null) {
    return null;
  }

  if (riskLevel ? riskLevel === RiskLevel.NORMAL : score <= 14) {
    return {
      level: "NORMAL",
      labelTh: "ปกติ",
      labelEn: "Normal",
    };
  }

  if (riskLevel !== RiskLevel.HIGH && score <= 28) {
    return {
      level: "MILD",
      labelTh: "มีความทุกข์ใจระดับน้อย",
      labelEn: "Mild Distress",
    };
  }

  if (riskLevel ? riskLevel === RiskLevel.MEDIUM : score < GHQ28_SEVERE_SCORE) {
    return {
      level: "MODERATE",
      labelTh: "มีความทุกข์ใจระดับปานกลาง",
      labelEn: "Moderate Distress",
    };
  }

  return {
    level: "SEVERE",
    labelTh: "มีความทุกข์ใจระดับรุนแรง",
    labelEn: "Severe Distress",
  };
};

/** เสี่ยงสูงตัดสินจากคะแนนรวม ปกติหรือควรติดตามตัดสินจากจำนวนข้อที่มีอาการ ผลเก่าที่เหลือแค่คะแนนรวมใช้เกณฑ์เดิม */
export const getGhq28RiskLevel = (score: number | null, symptomCount?: number): RiskLevel => {
  if (score !== null && symptomCount !== undefined) {
    if (score >= GHQ28_SEVERE_SCORE) return RiskLevel.HIGH;
    return symptomCount >= GHQ28_SYMPTOM_CUTOFF ? RiskLevel.MEDIUM : RiskLevel.NORMAL;
  }

  const distress = getGhq28DistressLevel(score);
  if (!distress) {
    return RiskLevel.NORMAL;
  }

  switch (distress.level) {
    case "SEVERE":
      return RiskLevel.HIGH;
    case "MILD":
    case "MODERATE":
      return RiskLevel.MEDIUM;
    default:
      return RiskLevel.NORMAL;
  }
};

export const getSurveyQuestionMaxScore = (
  question: SurveyQuestionForScore,
  surveyTitle?: string | null
): number => {
  if (!isGhq28SurveyTitle(surveyTitle) && question.pointsWhenAnswered != null) return Math.max(0, question.pointsWhenAnswered);
  if (question.type === SurveyQuestionType.SCALE || question.type === SurveyQuestionType.NUMBER) {
    return Math.max(0, question.maxValue ?? (question.type === SurveyQuestionType.SCALE ? 5 : 0));
  }

  const options = getChoiceOptions(question);

  if (question.type === SurveyQuestionType.SINGLE_CHOICE) {
    if (isGhq28SurveyTitle(surveyTitle) && options.length >= 2) {
      return options.length - 1;
    }

    return Math.max(0, ...options.map((option) => getOptionNumericScore(option)));
  }

  if (question.type === SurveyQuestionType.MULTIPLE_CHOICE) {
    return options.reduce((total, option) => {
      const optionScore = getOptionNumericScore(option);
      return optionScore > 0 ? total + optionScore : total;
    }, 0);
  }

  return 0;
};

export const calculateSurveyMaxScore = (
  questions: SurveyQuestionForScore[],
  surveyTitle?: string | null
): number =>
  questions.reduce((total, question) => total + getSurveyQuestionMaxScore(question, surveyTitle), 0);

/** คำนวณย้อนหลังให้ข้อมูลเก่าเท่านั้น เพราะผลที่ให้คะแนนแล้วอาจเก็บคำตอบเพียงบางข้อ */
export function needsLegacySurveyScore({ totalScore, maxScore, scoredAt }: {
  totalScore: number | null;
  maxScore: number;
  scoredAt: Date | null;
}): boolean {
  return totalScore === null || (scoredAt === null && maxScore <= 0);
}

const riskSnapshotSchema = z.object({
  riskAssessed: z.boolean().optional(),
  instrumentCode: z.string().optional(),
  customCutoffsApplied: z.boolean().optional(),
  resultLabel: z.string().optional(),
});

/**
 * ผล GHQ-28 ใช้วัดความเสี่ยงเสมอ แบบสอบถามอื่นใช้ได้เมื่อคะแนนเข้าเกณฑ์ที่คณะกำหนดไว้ก่อนนักศึกษาส่ง
 * ผลที่ส่งก่อนมี riskAssessed ดูจากเกณฑ์ที่ตรึงไว้แทน
 */
export function isRiskAssessed({ instrument, surveyTitle, scoringSnapshot }: {
  instrument: string | null;
  surveyTitle?: string;
  scoringSnapshot: unknown;
}): boolean {
  if (isGhq28SurveyTitle(instrument ?? surveyTitle)) return true;
  const snapshot = riskSnapshotSchema.safeParse(scoringSnapshot);
  if (!snapshot.success) return false;
  const { riskAssessed, instrumentCode, customCutoffsApplied, resultLabel } = snapshot.data;
  return riskAssessed
    ?? (instrumentCode === SurveyInstrumentCode.GHQ28 || customCutoffsApplied === true || Boolean(resultLabel));
}

/** เงื่อนไขเดียวกับ isRiskAssessed สำหรับเลือกผลในฐานข้อมูล ไม่ให้แบบสอบถามทั่วไปทับผลสุขภาพจิต */
export const riskAssessedResponseWhere = {
  OR: [
    { instrument: { contains: "GHQ-28" } },
    { survey: { instrumentCode: SurveyInstrumentCode.GHQ28 } },
    { survey: { title: { contains: "GHQ-28", mode: "insensitive" } } },
    { survey: { title: { contains: "แบบทดสอบสุขภาพทั่วไป" } } },
    { scoringSnapshot: { path: ["riskAssessed"], equals: true } },
    { scoringSnapshot: { path: ["customCutoffsApplied"], equals: true } },
    { scoringSnapshot: { path: ["resultLabel"], string_contains: "" } },
  ],
} satisfies Prisma.SurveyResponseWhereInput;

/** ผลที่ไม่มีคะแนน คะแนนที่เข้ารหัสอยู่ในคอลัมน์คู่ จึงต้องว่างทั้งสองคอลัมน์ */
export const noStoredScoreWhere = { totalScore: null, totalScoreEnc: null } satisfies Prisma.SurveyResponseWhereInput;

/**
 * แบบสอบถามที่ไม่มีคะแนนหรือไม่ใช้วัดความเสี่ยงเก็บระดับ NORMAL เป็นค่าเริ่มต้น จึงไม่ใช่ผลคัดกรอง
 * ห้ามนำไปแสดงหรือนับเป็น "ปกติ"
 */
export function hasSurveyRiskResult({ totalScore, riskLevel, riskAssessed }: {
  totalScore: number | null;
  riskLevel: RiskLevel;
  riskAssessed: boolean;
}): boolean {
  return riskAssessed && (totalScore !== null || riskLevel !== RiskLevel.NORMAL);
}

export const calculateSurveyScorePercent = (score: number | null, maxScore: number): number | null => {
  if (score === null || maxScore <= 0) {
    return null;
  }

  return Math.max(0, Math.min(100, Math.round((score / maxScore) * 100)));
};

export const calculateSurveyResponseScore = (
  questions: SurveyQuestionForScore[],
  answers: SurveyAnswerForScore[],
  surveyTitle?: string | null
): number | null => {
  const useGhq28Scoring = isGhq28SurveyTitle(surveyTitle);
  const questionById = new Map(questions.map((question) => [question.id, question]));
  let hasScoredAnswer = false;

  const total = answers.reduce((score, answer) => {
    const question = questionById.get(answer.questionId);
    if (!question) return score;
    if (!useGhq28Scoring && question.pointsWhenAnswered != null) {
      hasScoredAnswer = true;
      return score + question.pointsWhenAnswered;
    }

    if (question.type === SurveyQuestionType.SCALE || question.type === SurveyQuestionType.NUMBER) {
      if (getSurveyQuestionMaxScore(question, surveyTitle) <= 0) return score;
      const numericValue = Number(answer.value);
      if (!Number.isFinite(numericValue)) {
        return score;
      }

      hasScoredAnswer = true;
      return score + numericValue;
    }

    const options = getChoiceOptions(question);
    if (useGhq28Scoring ? options.length < 2 : !options.some((option) => option.score !== null || getOptionNumericScore(option) !== 0)) return score;

    if (question.type === SurveyQuestionType.SINGLE_CHOICE && typeof answer.value === "string") {
      hasScoredAnswer = true;

      if (useGhq28Scoring) {
        return score + getGhq28OptionScore(options, answer.value);
      }

      const selectedOption = options.find((option) => option.value === answer.value);
      return score + getOptionNumericScore(selectedOption);
    }

    if (question.type === SurveyQuestionType.MULTIPLE_CHOICE && Array.isArray(answer.value)) {
      hasScoredAnswer = true;
      const choiceScore = answer.value.reduce<number>((totalScore, value) => {
        if (useGhq28Scoring) {
          return totalScore + getGhq28OptionScore(options, String(value));
        }

        const selectedOption = options.find((option) => option.value === String(value));
        return totalScore + getOptionNumericScore(selectedOption);
      }, 0);
      return score + choiceScore;
    }

    return score;
  }, 0);

  return hasScoredAnswer ? Math.round(total) : null;
};

const DEFAULT_RISK_CUTOFFS = { medium: 0.34, high: 0.67 } as const;

/** เลือกเกณฑ์สัดส่วนความเสี่ยง: ใช้ค่าแอดมินเฉพาะ CUSTOM ที่มี riskCutoffs ถูกต้อง ไม่เช่นนั้นใช้ค่าเริ่มต้น */
export function resolveRiskCutoffs(
  scoringRules: SurveyScoringRules | null | undefined,
  instrumentCode?: SurveyInstrumentCode | null
): { medium: number; high: number } {
  if (instrumentCode === SurveyInstrumentCode.GHQ28 || !scoringRules?.riskCutoffs) {
    return DEFAULT_RISK_CUTOFFS;
  }

  return scoringRules.riskCutoffs;
}

export const getSurveyRiskLevel = (
  surveyTitle: string,
  score: number | null,
  maxScore: number,
  scoringRules?: SurveyScoringRules | null,
  instrumentCode?: SurveyInstrumentCode | null,
  ghq28SymptomCount?: number
): RiskLevel => {
  if (score === null) return RiskLevel.NORMAL;
  const band = findSurveyScoreBand(score, scoringRules);
  if (band) return band.riskLevel;
  if (isGhq28SurveyTitle(surveyTitle) || instrumentCode === SurveyInstrumentCode.GHQ28) {
    return maxScore > 0 ? getGhq28RiskLevel(score, ghq28SymptomCount) : RiskLevel.NORMAL;
  }

  // คะแนนสูงของแบบสอบถามทั่วไปอาจหมายถึงเรื่องดี จึงจัดระดับเมื่อคณะกำหนดเกณฑ์แล้วเท่านั้น
  if (maxScore <= 0 || !scoringRules?.riskCutoffs) return RiskLevel.NORMAL;

  const cutoffs = resolveRiskCutoffs(scoringRules, instrumentCode);
  const ratio = score / maxScore;
  if (ratio >= cutoffs.high) {
    return RiskLevel.HIGH;
  }

  if (ratio >= cutoffs.medium) {
    return RiskLevel.MEDIUM;
  }

  return RiskLevel.NORMAL;
};

export const getSurveyInstrumentLabel = (surveyTitle: string, instrumentCode?: SurveyInstrumentCode | null): string => {
  if (isGhq28SurveyTitle(surveyTitle)) return INSTRUMENT_LABEL.GHQ28;
  return instrumentCode && instrumentCode !== SurveyInstrumentCode.CUSTOM ? INSTRUMENT_LABEL[instrumentCode] : surveyTitle;
};

export const enrichSurveyResponseScores = (
  surveyTitle: string,
  questions: SurveyQuestionForScore[],
  answers: SurveyAnswerForScore[],
  options?: { scoringRules?: SurveyScoringRules | null; instrumentCode?: SurveyInstrumentCode | null }
): {
  totalScore: number | null;
  maxScore: number;
  scorePercent: number | null;
  riskLevel: RiskLevel;
  distressLevel: Ghq28DistressLevel | null;
  distressLabel: string | null;
  resultLabel: string | null;
  /** มีคำตอบที่ต้องติดต่อโดยเร็ว แม้คะแนนรวมสูงอยู่แล้ว */
  urgent: boolean;
  /** จำนวนข้อที่ตอบว่ามีอาการ มีเฉพาะ GHQ-28 */
  symptomCount: number | null;
  /** GHQ-28 หรือคะแนนเข้าเกณฑ์ที่คณะกำหนด จึงใช้ riskLevel ได้ */
  riskAssessed: boolean;
} => {
  const ghq28 = options?.instrumentCode === SurveyInstrumentCode.GHQ28 || isGhq28SurveyTitle(surveyTitle);
  const scoringTitle = ghq28 ? "GHQ-28" : surveyTitle;
  const maxScore = calculateSurveyMaxScore(questions, scoringTitle);
  const totalScore = calculateSurveyResponseScore(questions, answers, scoringTitle);
  const scorePercent = calculateSurveyScorePercent(totalScore, maxScore);
  const band = findSurveyScoreBand(totalScore, options?.scoringRules);
  const symptomCount = ghq28 && totalScore !== null ? countGhq28Symptoms(questions, answers) : null;
  const scoreRisk = getSurveyRiskLevel(
    scoringTitle, totalScore, maxScore, options?.scoringRules, options?.instrumentCode, symptomCount ?? undefined,
  );
  // คำตอบรายข้อมีน้ำหนักกว่าคะแนนรวมและช่วงคะแนนที่ผู้ดูแลตั้งเอง
  const urgent = ghq28 ? hasCriticalGhq28Answer(questions, answers)
    : options?.instrumentCode === SurveyInstrumentCode.Q9 ? hasCriticalQ9Answer(questions, answers)
      : options?.instrumentCode === SurveyInstrumentCode.Q8 && (totalScore ?? 0) >= Q8_URGENT_SCORE;
  const raised = urgent && scoreRisk !== RiskLevel.HIGH;
  const distress = ghq28 && !band && !raised ? getGhq28DistressLevel(totalScore, scoreRisk) : null;

  return {
    totalScore,
    maxScore,
    scorePercent,
    riskLevel: raised ? RiskLevel.HIGH : scoreRisk,
    distressLevel: distress?.level ?? null,
    distressLabel: distress?.labelTh ?? null,
    resultLabel: raised ? CRITICAL_ANSWER_LABEL : band?.label ?? null,
    urgent,
    symptomCount,
    riskAssessed: ghq28 || Boolean(band || options?.scoringRules?.riskCutoffs),
  };
};

const STUDENT_FACING_RISK_LABEL: Record<RiskLevel, string> = {
  [RiskLevel.NORMAL]: "ระดับปกติ",
  [RiskLevel.MEDIUM]: "ระดับที่ควรติดตาม",
  [RiskLevel.HIGH]: "ระดับที่ควรขอคำปรึกษา",
};

export type StudentSurveyAdvice = "SPECIALIST" | "ADVISOR" | "SELF_CARE";

/** คำแนะนำหลังรู้ผลตามกลุ่มใน TOR ข้อ 6.4 คืน null เมื่อแบบนี้ไม่ใช้วัดความเสี่ยง */
const resolveSurveyAdvice = (riskLevel: RiskLevel | null): StudentSurveyAdvice | null =>
  riskLevel === null ? null
    : riskLevel === RiskLevel.HIGH ? "SPECIALIST" : riskLevel === RiskLevel.MEDIUM ? "ADVISOR" : "SELF_CARE";

/** ตรวจว่าผลแบบประเมินควรแสดงทางเลือกขอความช่วยเหลือทันทีหลังส่งหรือไม่ (เฉพาะความเสี่ยงระดับสูง) */
export function isSurveySupportRecommended(riskLevel: RiskLevel | null | undefined): boolean {
  return riskLevel === RiskLevel.HIGH;
}

/** สรุปผลแบบประเมินที่ส่งกลับให้นิสิตดูเอง — ไม่รวมข้อมูลผู้อื่น */
export function buildStudentFacingSurveyResult(input: {
  id: string;
  submittedAt: Date | string;
  totalScore: number | null;
  maxScore: number;
  surveyTitle: string;
  /** null หมายถึงผลนี้ไม่ใช้วัดความเสี่ยง จึงไม่แสดงระดับ */
  riskLevel?: RiskLevel | null;
  resultLabel?: string | null;
  instrumentCode?: SurveyInstrumentCode | null;
}): {
  id: string;
  submittedAt: string;
  totalScore: number | null;
  maxScore: number;
  distressLevel: Ghq28DistressLevel | null;
  distressLabel: string | null;
  advice: StudentSurveyAdvice | null;
} {
  const distress =
    !input.resultLabel && input.totalScore != null && isGhq28SurveyTitle(input.surveyTitle)
      ? getGhq28DistressLevel(input.totalScore, input.riskLevel)
      : null;
  const resolvedRisk =
    input.riskLevel ??
    (isGhq28SurveyTitle(input.surveyTitle) && input.totalScore != null && input.maxScore > 0
      ? getSurveyRiskLevel(input.surveyTitle, input.totalScore, input.maxScore)
      : null);
  const riskLabel =
    resolvedRisk != null ? STUDENT_FACING_RISK_LABEL[resolvedRisk] : null;
  // 8Q บอกนักศึกษาเฉพาะสิ่งที่ควรทำต่อ ไม่แสดงคะแนนหรือระดับความเสี่ยง
  const guarded = input.instrumentCode === SurveyInstrumentCode.Q8;
  const guardedLabel = resolvedRisk === RiskLevel.NORMAL ? "บันทึกคำตอบแล้ว" : CRITICAL_ANSWER_LABEL;

  return {
    id: input.id,
    submittedAt:
      typeof input.submittedAt === "string"
        ? input.submittedAt
        : input.submittedAt.toISOString(),
    totalScore: guarded ? null : input.totalScore,
    maxScore: input.maxScore,
    distressLevel: distress?.level ?? null,
    distressLabel: guarded ? guardedLabel : input.resultLabel ?? distress?.labelTh ?? riskLabel,
    advice: resolveSurveyAdvice(resolvedRisk),
  };
}
