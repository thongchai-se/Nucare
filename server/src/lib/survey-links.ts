import { Prisma, RiskLevel, SurveyFrequency, SurveyInstrumentCode, SurveyLinkCondition, SurveyStatus, SurveyVersionStatus } from "@prisma/client";
import { z } from "zod";
import { logger } from "./logger";
import { findInstrumentSurveys } from "./survey-follow-up";
import { GHQ28_CHAIN_SCORE, Q9_CHAIN_SCORE, SELF_START_INSTRUMENTS } from "./survey-instruments";
import { calculateSurveyMaxScore, isGhq28SurveyTitle, parseSurveyScoringRules } from "./survey-scoring";

type Tx = Prisma.TransactionClient;

export type SurveyLinkRule = {
  condition: SurveyLinkCondition;
  minValue: number | null;
  maxValue: number | null;
  minRiskLevel: RiskLevel | null;
  orUrgent: boolean;
};

export type SurveyLinkResult = {
  totalScore: number | null;
  symptomCount: number | null;
  riskLevel: RiskLevel;
  /** false เมื่อแบบนี้ไม่มีเกณฑ์แปลผล riskLevel จึงใช้ตัดสินไม่ได้ */
  riskAssessed: boolean;
  urgent: boolean;
};

/** จำนวนข้อที่นับอาการของ GHQ-28 */
const GHQ28_SYMPTOM_ITEMS = 28;
const RISK_RANK: Record<RiskLevel, number> = { NORMAL: 0, MEDIUM: 1, HIGH: 2 };

/** ผลที่เพิ่งส่งเข้าเงื่อนไขของเส้นนี้หรือไม่ */
export function surveyLinkMatches(rule: SurveyLinkRule, result: SurveyLinkResult): boolean {
  if (rule.orUrgent && result.urgent) return true;
  if (rule.condition === SurveyLinkCondition.ALWAYS) return true;
  if (rule.condition === SurveyLinkCondition.RISK) {
    return result.riskAssessed && rule.minRiskLevel !== null && RISK_RANK[result.riskLevel] >= RISK_RANK[rule.minRiskLevel];
  }
  const value = rule.condition === SurveyLinkCondition.SYMPTOMS ? result.symptomCount : result.totalScore;
  return value !== null && value >= (rule.minValue ?? 0) && (rule.maxValue === null || value <= rule.maxValue);
}

/** เงื่อนไขเป็นคำอ่านสำหรับประวัติการใช้งาน ข้อความเดียวกับบนแผนผังในหน้าเว็บ */
export function describeSurveyLinkRule(rule: SurveyLinkRule): string {
  const urgent = rule.orUrgent && rule.condition !== SurveyLinkCondition.ALWAYS ? " หรือตอบว่าคิดทำร้ายตนเอง" : "";
  if (rule.condition === SurveyLinkCondition.ALWAYS) return "ทุกครั้งที่ทำเสร็จ";
  if (rule.condition === SurveyLinkCondition.RISK) {
    return (rule.minRiskLevel === RiskLevel.HIGH ? "ผลเป็นเสี่ยงสูง" : "ผลเป็นเสี่ยงปานกลางขึ้นไป") + urgent;
  }
  const [lead, unit] = rule.condition === SurveyLinkCondition.SYMPTOMS ? ["มีอาการ", "ข้อ"] : ["ได้", "คะแนน"];
  const min = rule.minValue ?? 0;
  const amount = rule.maxValue === null ? `ตั้งแต่ ${min}` : rule.maxValue === min ? ` ${min}` : ` ${min}–${rule.maxValue}`;
  return `${lead}${amount} ${unit}${urgent}`;
}

const surveyIds = { fromSurveyId: z.string().trim().min(1).max(64), toSurveyId: z.string().trim().min(1).max(64), orUrgent: z.boolean() };
const range = { minValue: z.number().int().min(0).max(100_000), maxValue: z.number().int().min(0).max(100_000).nullable() };

/** ข้อมูลเส้นโยงจากหน้าเว็บ แต่ละเงื่อนไขรับเฉพาะค่าที่ใช้จริง */
export const surveyLinkInputSchema = z.discriminatedUnion("condition", [
  z.strictObject({ ...surveyIds, condition: z.literal(SurveyLinkCondition.ALWAYS) }),
  z.strictObject({ ...surveyIds, condition: z.literal(SurveyLinkCondition.RISK), minRiskLevel: z.enum([RiskLevel.MEDIUM, RiskLevel.HIGH]) }),
  z.strictObject({ ...surveyIds, ...range, condition: z.literal(SurveyLinkCondition.SCORE) }),
  z.strictObject({ ...surveyIds, ...range, condition: z.literal(SurveyLinkCondition.SYMPTOMS) }),
]);
export type SurveyLinkInput = z.infer<typeof surveyLinkInputSchema>;

/** ข้อผิดพลาดที่เจ้าหน้าที่แก้ได้เอง ข้อความแสดงบนหน้าเว็บได้ทันที */
export class SurveyLinkError extends Error {
  constructor(readonly status: 400 | 404 | 409, message: string) {
    super(message);
    this.name = "SurveyLinkError";
  }
}

type Edge = { fromSurveyId: string; toSurveyId: string };

/** เส้นใหม่ทำให้วนกลับมาที่แบบเดิมหรือไม่ ตรวจโดยเดินจากปลายทางไปตามเส้นที่มี */
export function createsSurveyLoop(edges: readonly Edge[], added: Edge): boolean {
  const next = new Map<string, string[]>();
  for (const { fromSurveyId, toSurveyId } of edges) next.set(fromSurveyId, [...(next.get(fromSurveyId) ?? []), toSurveyId]);
  const seen = new Set<string>();
  const queue = [added.toSurveyId];
  while (queue.length) {
    const id = queue.pop()!;
    if (id === added.fromSurveyId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    queue.push(...(next.get(id) ?? []));
  }
  return false;
}

const nodeSelect = {
  id: true, title: true, status: true, instrumentCode: true, frequency: true,
  questions: { orderBy: { order: "asc" } },
  versions: { where: { status: SurveyVersionStatus.PUBLISHED }, orderBy: { version: "desc" }, take: 1, select: { scoringRulesJson: true } },
} satisfies Prisma.SurveySelect;
type NodeRow = Prisma.SurveyGetPayload<{ select: typeof nodeSelect }>;

/** ค่าที่ใช้ตั้งเงื่อนไขของแบบนี้ได้ หน้าเว็บและการบันทึกใช้ชุดเดียวกัน */
function describeSurveyNode({ questions, versions, ...survey }: NodeRow) {
  const ghq28 = survey.instrumentCode === SurveyInstrumentCode.GHQ28 || isGhq28SurveyTitle(survey.title);
  const rules = parseSurveyScoringRules(versions[0]?.scoringRulesJson);
  return {
    id: survey.id,
    title: survey.title,
    status: survey.status,
    instrumentCode: ghq28 ? SurveyInstrumentCode.GHQ28 : survey.instrumentCode,
    questionCount: questions.length,
    maxScore: calculateSurveyMaxScore(questions, ghq28 ? "GHQ-28" : survey.title),
    maxSymptoms: ghq28 ? GHQ28_SYMPTOM_ITEMS : null,
    hasRiskCriteria: ghq28 || Boolean(rules?.scoreBands?.length || rules?.riskCutoffs),
    hasSafetyQuestion: ghq28 || survey.instrumentCode === SurveyInstrumentCode.Q9,
  };
}

const linkSelect = {
  id: true, fromSurveyId: true, toSurveyId: true, condition: true, minValue: true, maxValue: true, minRiskLevel: true, orUrgent: true,
} satisfies Prisma.SurveyLinkSelect;

/** แผนผังทั้งหมด: แบบทุกชุดที่ยังใช้หรือยังมีเส้นโยงอยู่ และเส้นระหว่างกัน */
export async function readSurveyLinkMap(db: Tx) {
  const [surveys, links, selfStart] = await Promise.all([
    db.survey.findMany({
      where: { OR: [{ status: { not: SurveyStatus.ARCHIVED } }, { outgoingLinks: { some: {} } }, { incomingLinks: { some: {} } }] },
      orderBy: { createdAt: "asc" }, select: nodeSelect,
    }),
    db.surveyLink.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: linkSelect }),
    findInstrumentSurveys(db, SELF_START_INSTRUMENTS),
  ]);
  const selfStartIds = new Set([...selfStart.values()].map(({ id }) => id));
  return { surveys: surveys.map((survey) => ({ ...describeSurveyNode(survey), selfStart: selfStartIds.has(survey.id) })), links };
}

/** บันทึกเส้นใหม่หรือแก้เส้นเดิม แบบปลายทางที่ยังเป็นฉบับร่างจะพร้อมส่งทันทีโดยไม่เปิดรอบให้ทุกคน */
export async function saveSurveyLink(tx: Tx, input: SurveyLinkInput, linkId?: string) {
  // ล็อกทั้งแผนผัง ไม่เช่นนั้นสองคนที่บันทึกพร้อมกันอาจทำให้เส้นวนกลับ
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('survey-links'))::text`;
  const { fromSurveyId, toSurveyId } = input;
  const [rows, links] = await Promise.all([
    tx.survey.findMany({ where: { id: { in: [fromSurveyId, toSurveyId] } }, select: nodeSelect }),
    tx.surveyLink.findMany({ select: { id: true, fromSurveyId: true, toSurveyId: true } }),
  ]);
  if (linkId && !links.some(({ id }) => id === linkId)) throw new SurveyLinkError(404, "ไม่พบเส้นโยงนี้ อาจมีคนลบไปแล้ว");
  if (fromSurveyId === toSurveyId) throw new SurveyLinkError(400, "เลือกแบบที่ทำต่อให้ต่างจากแบบแรก");
  const [from, to] = [fromSurveyId, toSurveyId].map((id) => rows.find((row) => row.id === id));
  if (!from || !to) throw new SurveyLinkError(404, "ไม่พบแบบสอบถามที่เลือก กรุณาเลือกใหม่");
  const source = describeSurveyNode(from);
  if (from.status === SurveyStatus.ARCHIVED || to.status === SurveyStatus.ARCHIVED) {
    throw new SurveyLinkError(409, "แบบที่เก็บถาวรแล้วใช้โยงไม่ได้ ดึงกลับมาก่อน");
  }
  if (!to.questions.length) throw new SurveyLinkError(409, "แบบที่ทำต่อยังไม่มีคำถาม");
  if (to.status === SurveyStatus.DRAFT && to.frequency !== SurveyFrequency.ONE_SHOT) {
    throw new SurveyLinkError(409, "แบบที่ทำต่อเป็นฉบับร่างที่ตั้งให้เปิดรอบซ้ำเอง เปลี่ยนความถี่เป็นเปิดครั้งเดียวก่อน จึงจะไม่ถูกส่งให้ทุกคน");
  }
  if ("minValue" in input) {
    const limit = input.condition === SurveyLinkCondition.SYMPTOMS ? source.maxSymptoms : source.maxScore;
    if (!limit) throw new SurveyLinkError(400, "แบบแรกไม่มีคะแนนให้ใช้ เลือกเงื่อนไขอื่น");
    if (input.minValue > limit || (input.maxValue ?? 0) > limit) throw new SurveyLinkError(400, `ค่าที่ใส่เกินค่าสูงสุด ${limit}`);
    if (input.maxValue !== null && input.maxValue < input.minValue) throw new SurveyLinkError(400, "ค่าสิ้นสุดต้องไม่น้อยกว่าค่าเริ่มต้น");
  }
  if (input.condition === SurveyLinkCondition.RISK && !source.hasRiskCriteria) {
    throw new SurveyLinkError(400, "แบบแรกยังไม่ได้ตั้งเกณฑ์แปลผล ตั้งเกณฑ์คะแนนก่อน");
  }
  const others = links.filter(({ id }) => id !== linkId);
  if (others.some((link) => link.fromSurveyId === fromSurveyId && link.toSurveyId === toSurveyId)) {
    throw new SurveyLinkError(409, "สองแบบนี้โยงกันอยู่แล้ว แก้เงื่อนไขที่เส้นเดิมได้เลย");
  }
  if (createsSurveyLoop(others, input)) throw new SurveyLinkError(409, "เส้นนี้ทำให้แบบสอบถามวนกลับมาที่เดิม เลือกแบบอื่น");

  const data = {
    fromSurveyId, toSurveyId, condition: input.condition,
    minValue: "minValue" in input ? input.minValue : null,
    maxValue: "maxValue" in input ? input.maxValue : null,
    minRiskLevel: "minRiskLevel" in input ? input.minRiskLevel : null,
    orUrgent: input.orUrgent && source.hasSafetyQuestion,
  };
  if (to.status === SurveyStatus.DRAFT) await tx.survey.update({ where: { id: to.id }, data: { status: SurveyStatus.PUBLISHED } });
  const saved = linkId
    ? await tx.surveyLink.update({ where: { id: linkId }, data, select: { id: true } })
    : await tx.surveyLink.create({ data, select: { id: true } });
  return { id: saved.id, summary: `โยง ${from.title} ไป ${to.title} เมื่อ${describeSurveyLinkRule(data)}` };
}

/** แบบที่ต้องทำต่อจากผลที่เพิ่งส่ง ข้ามปลายทางที่ส่งไม่ได้และบันทึกไว้ให้ตามแก้ */
export async function findLinkedSurveyIds(tx: Tx, surveyId: string, result: SurveyLinkResult): Promise<string[]> {
  const links = await tx.surveyLink.findMany({
    where: { fromSurveyId: surveyId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { ...linkSelect, toSurvey: { select: { status: true, _count: { select: { questions: true } } } } },
  });
  return links.filter((link) => surveyLinkMatches(link, result)).flatMap(({ id, toSurveyId, toSurvey }) => {
    if (toSurvey.status === SurveyStatus.PUBLISHED && toSurvey._count.questions > 0) return [toSurveyId];
    logger.error("survey-link.target_unavailable", { linkId: id, status: toSurvey.status });
    return [];
  });
}

/** เส้นโยงตาม TOR 6.3.1 ที่ใส่ให้เมื่อเพิ่มแบบมาตรฐาน หลังจากนั้นเจ้าหน้าที่แก้หรือลบได้ */
const DEFAULT_LINKS = [
  { from: "GHQ28", to: "ST5", condition: "SYMPTOMS", minValue: GHQ28_CHAIN_SCORE, orUrgent: true },
  { from: "GHQ28", to: "Q2", condition: "SYMPTOMS", minValue: GHQ28_CHAIN_SCORE, orUrgent: true },
  { from: "Q2", to: "Q9", condition: "SCORE", minValue: 1, orUrgent: false },
  { from: "Q9", to: "Q8", condition: "SCORE", minValue: Q9_CHAIN_SCORE, orUrgent: true },
] as const;

/** ใส่เส้นมาตรฐานเฉพาะที่แตะแบบที่เพิ่งเพิ่ม เส้นของแบบเดิมที่เจ้าหน้าที่ลบไปแล้วจึงไม่กลับมา */
export async function addDefaultSurveyLinks(tx: Tx, newSurveyIds: readonly string[]): Promise<void> {
  if (!newSurveyIds.length) return;
  const added = new Set(newSurveyIds);
  const [targets, surveys] = await Promise.all([
    findInstrumentSurveys(tx, DEFAULT_LINKS.map(({ to }) => to)),
    tx.survey.findMany({
      where: { status: { not: SurveyStatus.ARCHIVED } }, select: { id: true, title: true, instrumentCode: true },
    }),
  ]);
  const data = DEFAULT_LINKS.flatMap(({ from, to, ...rule }) => {
    const target = targets.get(to);
    if (!target) return [];
    return surveys
      .filter(({ id, title, instrumentCode }) => (isGhq28SurveyTitle(title) ? "GHQ28" : instrumentCode) === from
        && (added.has(id) || added.has(target.id)))
      .map(({ id }) => ({ ...rule, fromSurveyId: id, toSurveyId: target.id }));
  });
  if (data.length) await tx.surveyLink.createMany({ data, skipDuplicates: true });
}
