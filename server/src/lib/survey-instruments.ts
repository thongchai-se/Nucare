import { Prisma, SurveyInstrumentCode, SurveyWaveKind } from "@prisma/client";
import type { SurveyScoringRules } from "./survey-scoring";

/** แบบที่ทำต่อจากผลก่อนหน้า เรียงตามลำดับที่ให้นักศึกษาทำ */
export const FOLLOW_UP_INSTRUMENTS = [
  SurveyInstrumentCode.ST5, SurveyInstrumentCode.Q2, SurveyInstrumentCode.Q9, SurveyInstrumentCode.Q8,
] as const;

/** แบบที่นักศึกษาเริ่มเองได้ ส่วน 9Q และ 8Q เปิดเมื่อผลก่อนหน้าถึงเกณฑ์เท่านั้น */
export const SELF_START_INSTRUMENTS = [
  SurveyInstrumentCode.GHQ28, SurveyInstrumentCode.ST5, SurveyInstrumentCode.Q2,
] as const;

export const INSTRUMENT_LABEL: Record<Exclude<SurveyInstrumentCode, "CUSTOM">, string> = {
  GHQ28: "GHQ-28", ST5: "ST-5", Q2: "2Q", Q9: "9Q", Q8: "8Q",
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** TOR 6.3.1 ทำแบบเดิมซ้ำได้เมื่อพ้นหนึ่งสัปดาห์ */
export const REPEAT_AFTER_MS = 7 * DAY_MS;

/** TOR 6.3.1.1 จำนวนข้อที่มีอาการของ GHQ-28 ที่ต้องทำ ST-5 และ 2Q ต่อ */
export const GHQ28_CHAIN_SCORE = 6;
/** กรมสุขภาพจิตให้ทำ 8Q ตั้งแต่ 7 คะแนน จึงครอบเงื่อนไข "มากกว่า 7" ของ TOR 6.3.1.4 */
export const Q9_CHAIN_SCORE = 7;
/** 8Q ตั้งแต่ระดับปานกลางต้องมีคนติดต่อโดยเร็ว */
export const Q8_URGENT_SCORE = 9;

export function isFollowUpInstrument(code: SurveyInstrumentCode | null | undefined): boolean {
  return (FOLLOW_UP_INSTRUMENTS as readonly SurveyInstrumentCode[]).includes(code as SurveyInstrumentCode);
}

/** เลือกแบบที่ต้องทำต่อจากผลที่เพิ่งส่ง คำตอบเรื่องทำร้ายตัวเองให้ทำต่อเสมอแม้คะแนนไม่ถึง */
export function nextInstruments(result: {
  instrumentCode: SurveyInstrumentCode;
  totalScore: number | null;
  symptomCount: number | null;
  urgent: boolean;
}): SurveyInstrumentCode[] {
  const score = result.totalScore ?? 0;
  switch (result.instrumentCode) {
    case SurveyInstrumentCode.GHQ28:
      return result.urgent || (result.symptomCount ?? 0) >= GHQ28_CHAIN_SCORE
        ? [SurveyInstrumentCode.ST5, SurveyInstrumentCode.Q2] : [];
    case SurveyInstrumentCode.Q2:
      return score >= 1 ? [SurveyInstrumentCode.Q9] : [];
    case SurveyInstrumentCode.Q9:
      return result.urgent || score >= Q9_CHAIN_SCORE ? [SurveyInstrumentCode.Q8] : [];
    default:
      return [];
  }
}

type GroupRow = { instrumentCode: SurveyInstrumentCode; submittedAt: Date; riskLevel: "NORMAL" | "MEDIUM" | "HIGH" };
const RISK_RANK = { NORMAL: 0, MEDIUM: 1, HIGH: 2 } as const;

/**
 * เลือกผลที่ใช้จัดกลุ่มนักศึกษาหนึ่งคนจากผลล่าสุดของแต่ละแบบ
 * ผลของ ST-5, 2Q, 9Q, 8Q ยกระดับกลุ่มได้แต่ลดกลุ่มไม่ได้ ต้องทำ GHQ-28 ใหม่จึงจะลดลง
 */
export function selectGroupResult<T extends GroupRow>(rows: readonly T[]): T | null {
  const newest = (left: T, right: T) => (right.submittedAt > left.submittedAt ? right : left);
  const main = rows.filter((row) => !isFollowUpInstrument(row.instrumentCode));
  const base = main.length ? main.reduce(newest) : null;
  const since = base ? base.submittedAt.getTime() - REPEAT_AFTER_MS : -Infinity;
  const followUps = rows
    .filter((row) => isFollowUpInstrument(row.instrumentCode) && row.submittedAt.getTime() >= since)
    .sort((left, right) => right.submittedAt.getTime() - left.submittedAt.getTime());
  let selected = base;
  for (const row of followUps) {
    if (!selected || RISK_RANK[row.riskLevel] > RISK_RANK[selected.riskLevel]) selected = row;
  }
  return selected;
}

/** แบบต่อเนื่องที่ส่งภายในช่วงนี้นับเป็นการประเมินครั้งเดียวกับแบบแรก เท่ากับเวลาที่เปิดให้ทำ */
const SAME_SCREENING_MS = 14 * DAY_MS;

/** รวมแบบที่ทำต่อกันเป็นการประเมินครั้งเดียว ระดับที่ได้คือกลุ่มหลังทำครบ รายงานจึงไม่นับซ้ำและไม่ลดกลุ่มเพราะแบบสุดท้ายคะแนนต่ำ */
export function toScreeningEvents<T extends GroupRow & { studentId: string; surveyId: string }>(rows: readonly T[]) {
  const events: { studentId: string; submittedAt: Date; riskLevel: T["riskLevel"] }[] = [];
  const students = new Map<string, { latest: Map<string, T>; event: (typeof events)[number] | null }>();
  for (const row of [...rows].sort((left, right) => left.submittedAt.getTime() - right.submittedAt.getTime())) {
    const student = students.get(row.studentId) ?? { latest: new Map<string, T>(), event: null };
    students.set(row.studentId, student);
    student.latest.set(row.surveyId, row);
    const riskLevel = selectGroupResult([...student.latest.values()])?.riskLevel ?? row.riskLevel;
    const { event } = student;
    if (event && isFollowUpInstrument(row.instrumentCode)
      && row.submittedAt.getTime() - event.submittedAt.getTime() <= SAME_SCREENING_MS) {
      event.riskLevel = riskLevel;
      continue;
    }
    student.event = { studentId: row.studentId, submittedAt: row.submittedAt, riskLevel };
    events.push(student.event);
  }
  return events;
}

/** ช่วงคะแนนตามคู่มือกรมสุขภาพจิต คณะแก้ได้ในหน้าแบบประเมินก่อนเปิดใช้กับนักศึกษาจริง */
export const INSTRUMENT_SCORE_BANDS: Record<(typeof FOLLOW_UP_INSTRUMENTS)[number], NonNullable<SurveyScoringRules["scoreBands"]>> = {
  ST5: [
    { min: 0, max: 4, label: "เครียดน้อย", riskLevel: "NORMAL" },
    { min: 5, max: 7, label: "เครียดปานกลาง", riskLevel: "NORMAL" },
    { min: 8, max: 9, label: "เครียดมาก", riskLevel: "MEDIUM" },
    { min: 10, max: 15, label: "เครียดมากที่สุด", riskLevel: "MEDIUM" },
  ],
  Q2: [
    { min: 0, max: 0, label: "ไม่พบแนวโน้มซึมเศร้า", riskLevel: "NORMAL" },
    { min: 1, max: 2, label: "มีแนวโน้มซึมเศร้า ควรทำ 9Q ต่อ", riskLevel: "MEDIUM" },
  ],
  Q9: [
    { min: 0, max: 6, label: "ไม่มีอาการหรือมีน้อยมาก", riskLevel: "NORMAL" },
    { min: 7, max: 12, label: "อาการซึมเศร้าระดับน้อย", riskLevel: "MEDIUM" },
    { min: 13, max: 18, label: "อาการซึมเศร้าระดับปานกลาง", riskLevel: "HIGH" },
    { min: 19, max: 27, label: "อาการซึมเศร้าระดับรุนแรง", riskLevel: "HIGH" },
  ],
  Q8: [
    { min: 0, max: 0, label: "ไม่มีแนวโน้มในปัจจุบัน", riskLevel: "NORMAL" },
    { min: 1, max: 8, label: "แนวโน้มทำร้ายตัวเองระดับน้อย", riskLevel: "HIGH" },
    { min: 9, max: 16, label: "แนวโน้มทำร้ายตัวเองระดับปานกลาง", riskLevel: "HIGH" },
    { min: 17, max: 52, label: "แนวโน้มทำร้ายตัวเองระดับรุนแรง", riskLevel: "HIGH" },
  ],
};

/** รอบที่ใช้เทียบภาพรวม GHQ-28 นับเฉพาะรอบทั้งกลุ่ม ส่วนแบบต่อเนื่องมีแต่รอบรายบุคคลจึงนับทุกรอบ */
export const comparableWaveWhere = {
  OR: [{ kind: SurveyWaveKind.ROUND }, { survey: { instrumentCode: { in: [...FOLLOW_UP_INSTRUMENTS] } } }],
} satisfies Prisma.SurveyWaveWhereInput;
