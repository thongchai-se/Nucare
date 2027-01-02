import { z } from "zod";
import { getFollowUpInstrumentLabel } from "@/lib/follow-up-instruments";
import { RISK_LABELS } from "@/lib/risk-labels";
import type { SurveyInstrumentCode, SurveyStatus } from "@/types/survey";

export type SurveyLinkCondition = "ALWAYS" | "SCORE" | "SYMPTOMS" | "RISK";

/** แบบสอบถามหนึ่งชุดบนแผนผัง พร้อมค่าที่ใช้ตั้งเงื่อนไขได้ */
export type SurveyLinkNode = {
  id: string;
  title: string;
  status: SurveyStatus;
  instrumentCode: SurveyInstrumentCode;
  questionCount: number;
  maxScore: number;
  maxSymptoms: number | null;
  hasRiskCriteria: boolean;
  hasSafetyQuestion: boolean;
  selfStart: boolean;
};

export type SurveyLink = {
  id: string;
  fromSurveyId: string;
  toSurveyId: string;
  condition: SurveyLinkCondition;
  minValue: number | null;
  maxValue: number | null;
  minRiskLevel: "MEDIUM" | "HIGH" | null;
  orUrgent: boolean;
};

export type SurveyLinkMap = { surveys: SurveyLinkNode[]; links: SurveyLink[] };
type Rule = Pick<SurveyLink, "condition" | "minValue" | "maxValue" | "minRiskLevel" | "orUrgent">;

/** ชื่อสั้นบนแผนผัง แบบมาตรฐานใช้ชื่อย่อที่เจ้าหน้าที่คุ้น */
export const surveyShortName = ({ instrumentCode, title }: Pick<SurveyLinkNode, "instrumentCode" | "title">): string =>
  instrumentCode === "GHQ28" ? "GHQ-28" : getFollowUpInstrumentLabel(instrumentCode) ?? title;

/** เงื่อนไขหลักของเส้นเป็นคำอ่าน ต้องตรงกับ describeSurveyLinkRule ฝั่งเซิร์ฟเวอร์ */
export function describeLinkCondition({ condition, minValue, maxValue, minRiskLevel }: Rule): string {
  if (condition === "ALWAYS") return "ทุกครั้งที่ทำเสร็จ";
  if (condition === "RISK") return minRiskLevel === "HIGH" ? `ผลเป็น${RISK_LABELS.high}` : `ผลเป็น${RISK_LABELS.medium}ขึ้นไป`;
  const [lead, unit] = condition === "SYMPTOMS" ? ["มีอาการ", "ข้อ"] : ["ได้", "คะแนน"];
  const min = minValue ?? 0;
  return `${lead}${maxValue === null ? `ตั้งแต่ ${min}` : maxValue === min ? ` ${min}` : ` ${min}–${maxValue}`} ${unit}`;
}

/** เส้นนี้ส่งแบบต่อเมื่อตอบว่าคิดทำร้ายตนเองด้วยหรือไม่ */
export const hasUrgentPath = (rule: Rule): boolean => rule.orUrgent && rule.condition !== "ALWAYS";

/** เงื่อนไขทั้งหมดของเส้นในประโยคเดียว */
export const describeLinkRule = (rule: Rule): string =>
  `${describeLinkCondition(rule)}${hasUrgentPath(rule) ? " หรือตอบว่าคิดทำร้ายตนเอง" : ""}`;

/** เหตุผลที่เส้นนี้ยังส่งแบบต่อไม่ได้ คืน null เมื่อใช้งานได้ */
export function findLinkProblem(link: SurveyLink, from: SurveyLinkNode, to: SurveyLinkNode): string | null {
  if (to.status === "ARCHIVED") return "แบบที่ทำต่อถูกเก็บถาวร";
  if (to.status === "DRAFT") return "แบบที่ทำต่อเป็นฉบับร่าง";
  if (!to.questionCount) return "แบบที่ทำต่อไม่มีคำถาม";
  const limit = link.condition === "SCORE" ? from.maxScore : link.condition === "SYMPTOMS" ? from.maxSymptoms ?? 0 : null;
  if (limit !== null && (link.minValue ?? 0) > limit) return "เงื่อนไขเกินคะแนนเต็ม";
  if (link.condition === "RISK" && !from.hasRiskCriteria) return "แบบแรกไม่มีเกณฑ์แปลผล";
  return null;
}

/** แบบนี้ได้รับมาจากเส้นใดบ้าง ใช้บอกเจ้าหน้าที่ในหน้าแก้ไข */
export function describeIncomingLinks({ surveys, links }: SurveyLinkMap, surveyId: string): string[] {
  const byId = new Map(surveys.map((survey) => [survey.id, survey]));
  return links.flatMap((link) => {
    const from = link.toSurveyId === surveyId ? byId.get(link.fromSurveyId) : undefined;
    return from ? [`ทำ ${surveyShortName(from)} แล้ว${describeLinkRule(link)}`] : [];
  });
}

const wholeNumber = (message: string) => z.string().trim().regex(/^\d{1,6}$/, message).transform(Number);

/** ค่าที่กรอกในฟอร์ม ตัวเลขเก็บเป็นข้อความจนกว่าจะบันทึก */
export type SurveyLinkForm = {
  fromSurveyId: string;
  toSurveyId: string;
  condition: SurveyLinkCondition;
  minValue: string;
  maxValue: string;
  minRiskLevel: "MEDIUM" | "HIGH";
  orUrgent: boolean;
};

/** ตรวจฟอร์มด้วยค่าสูงสุดจริงของแบบแรก คืนข้อมูลที่ส่งให้เซิร์ฟเวอร์ได้ทันที */
export function parseLinkForm(form: SurveyLinkForm, from: SurveyLinkNode | undefined) {
  const base = {
    fromSurveyId: z.string().min(1, "เลือกแบบที่ทำก่อน"),
    toSurveyId: z.string().min(1, "เลือกแบบที่ทำต่อ"),
    orUrgent: z.boolean().transform((value) => value && Boolean(from?.hasSafetyQuestion) && form.condition !== "ALWAYS"),
  };
  if (form.condition === "ALWAYS") return z.object({ ...base, condition: z.literal("ALWAYS") }).safeParse(form);
  if (form.condition === "RISK") {
    return z.object({ ...base, condition: z.literal("RISK"), minRiskLevel: z.enum(["MEDIUM", "HIGH"]) }).safeParse(form);
  }
  const limit = (form.condition === "SYMPTOMS" ? from?.maxSymptoms : from?.maxScore) ?? 0;
  const withinLimit = (value: number | null) => value === null || value <= limit;
  return z.object({
    ...base,
    condition: z.enum(["SCORE", "SYMPTOMS"]),
    minValue: wholeNumber("ใส่ค่าเริ่มต้นเป็นจำนวนเต็ม").refine(withinLimit, `ค่าเริ่มต้นต้องไม่เกิน ${limit}`),
    maxValue: z.union([z.literal("").transform(() => null), wholeNumber("ใส่ค่าสิ้นสุดเป็นจำนวนเต็ม หรือเว้นว่าง")])
      .refine(withinLimit, `ค่าสิ้นสุดต้องไม่เกิน ${limit}`),
  }).refine(({ minValue, maxValue }) => maxValue === null || maxValue >= minValue, "ค่าสิ้นสุดต้องไม่น้อยกว่าค่าเริ่มต้น").safeParse(form);
}

/** เงื่อนไขที่แบบแรกใช้ได้จริง เรียงตามที่ใช้บ่อย */
export function linkConditionOptions(from: SurveyLinkNode | undefined): { value: SurveyLinkCondition; label: string }[] {
  return [
    ...(from?.maxSymptoms ? [{ value: "SYMPTOMS" as const, label: "จำนวนข้อที่มีอาการ" }] : []),
    ...(from?.maxScore ? [{ value: "SCORE" as const, label: "คะแนนรวม" }] : []),
    ...(from?.hasRiskCriteria ? [{ value: "RISK" as const, label: "ระดับความเสี่ยง" }] : []),
    { value: "ALWAYS", label: "ทุกครั้งที่ทำเสร็จ" },
  ];
}

type Cell = { key: string; layer: number; parents: Cell[]; children: Cell[]; x: number };
export type SurveyLinkLayout = {
  /** จำนวนช่องแนวนอน ตำแหน่ง x ทุกค่าอยู่ระหว่าง 0 ถึง columns - 1 */
  columns: number;
  /** ชั้นเลขคู่เป็นแบบสอบถาม ชั้นเลขคี่เป็นเงื่อนไขบนเส้น */
  layers: number;
  nodes: { id: string; x: number; layer: number }[];
  edges: { id: string; points: { x: number; layer: number }[]; label: { x: number; layer: number } }[];
};

/** วางเซลล์ในชั้นเดียวให้ใกล้ตำแหน่งที่ต้องการที่สุดโดยไม่ทับกัน กลุ่มที่ชนกันเฉลี่ยตำแหน่งร่วมกัน */
function placeLayer(cells: Cell[], desired: (cell: Cell, index: number) => number): void {
  const sorted = cells.map((cell, index) => ({ cell, want: desired(cell, index), index }))
    .sort((left, right) => left.want - right.want || left.index - right.index);
  const blocks: { start: number; count: number; sum: number }[] = [];
  sorted.forEach(({ want }, index) => {
    blocks.push({ start: index, count: 1, sum: want - index });
    for (let last = blocks.length - 1; last > 0 && blocks[last - 1].sum / blocks[last - 1].count > blocks[last].sum / blocks[last].count; last -= 1) {
      const merged = blocks.pop()!;
      blocks[last - 1].count += merged.count;
      blocks[last - 1].sum += merged.sum;
    }
  });
  for (const { start, count, sum } of blocks) {
    for (let index = start; index < start + count; index += 1) sorted[index].cell.x = sum / count + index;
  }
}

const center = (cells: Cell[], fallback: number) =>
  cells.length ? cells.reduce((sum, { x }) => sum + x, 0) / cells.length : fallback;

/** จัดแผนผังจากบนลงล่าง ทุกเส้นมีช่องของตัวเองในชั้นเงื่อนไข ป้ายจึงไม่ทับกันและเส้นไม่ลากผ่านแบบอื่น */
export function layoutSurveyLinks(surveyIds: readonly string[], allLinks: readonly SurveyLink[]): SurveyLinkLayout {
  const known = new Set(surveyIds);
  const links = allLinks.filter(({ fromSurveyId, toSurveyId }) => known.has(fromSurveyId) && known.has(toSurveyId));
  const linked = new Set(links.flatMap(({ fromSurveyId, toSurveyId }) => [fromSurveyId, toSurveyId]));
  const ids = surveyIds.filter((id) => linked.has(id));
  const depth = new Map(ids.map((id) => [id, 0]));
  // จำกัดรอบไว้ตามจำนวนแบบ ข้อมูลที่วนกลับจึงไม่ทำให้หน้าเว็บค้าง
  for (let pass = 0, moved = true; moved && pass < ids.length; pass += 1) {
    moved = false;
    for (const { fromSurveyId, toSurveyId } of links) {
      const next = depth.get(fromSurveyId)! + 1;
      if (depth.get(toSurveyId)! < next) { depth.set(toSurveyId, next); moved = true; }
    }
  }

  const layers: Cell[][] = [];
  const addCell = (key: string, layer: number): Cell => {
    const cell: Cell = { key, layer, parents: [], children: [], x: 0 };
    (layers[layer] ??= []).push(cell);
    return cell;
  };
  const join = (parent: Cell, child: Cell) => { parent.children.push(child); child.parents.push(parent); };
  const nodes = new Map(ids.map((id) => [id, addCell(id, depth.get(id)! * 2)]));
  // เส้นที่ย้อนขึ้นมีได้เฉพาะข้อมูลที่วนกลับ ซึ่งเซิร์ฟเวอร์ไม่ให้บันทึก
  const downward = links.filter(({ fromSurveyId, toSurveyId }) => depth.get(toSurveyId)! > depth.get(fromSurveyId)!);
  const chains = downward.map((link) => {
    const [from, to] = [nodes.get(link.fromSurveyId)!, nodes.get(link.toSurveyId)!];
    const chain = [from];
    for (let layer = from.layer + 1; layer < to.layer; layer += 1) {
      const cell = addCell(`${link.id}:${layer}`, layer);
      join(chain[chain.length - 1], cell);
      chain.push(cell);
    }
    join(chain[chain.length - 1], to);
    chain.push(to);
    return { id: link.id, chain };
  });

  const down = () => layers.forEach((cells, layer) => placeLayer(cells, (cell, index) => center(cell.parents, layer ? cell.x : cell.x || index)));
  const up = () => Array.from(layers, (cells) => cells ?? []).reverse().forEach((cells) => placeLayer(cells, (cell) => center(cell.children, cell.x)));
  down(); up(); down(); up();

  const all = layers.flat();
  const left = all.length ? Math.min(...all.map(({ x }) => x)) : 0;
  const right = all.length ? Math.max(...all.map(({ x }) => x)) : 0;
  const at = ({ x, layer }: Cell) => ({ x: x - left, layer });
  return {
    columns: all.length ? right - left + 1 : 0,
    layers: layers.length,
    nodes: [...nodes].map(([id, cell]) => ({ id, ...at(cell) })),
    edges: chains.map(({ id, chain }) => ({ id, points: chain.map(at), label: at(chain[chain.length - 2]) })),
  };
}
