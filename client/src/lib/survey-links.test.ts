import assert from "node:assert/strict";
import { test } from "node:test";
import {
  describeIncomingLinks, describeLinkRule, findLinkProblem, layoutSurveyLinks, linkConditionOptions, parseLinkForm, surveyShortName,
  type SurveyLink, type SurveyLinkForm, type SurveyLinkNode,
} from "./survey-links";

const node = (id: string, input: Partial<SurveyLinkNode> = {}): SurveyLinkNode => ({
  id, title: `แบบ ${id}`, status: "PUBLISHED", instrumentCode: "CUSTOM", questionCount: 5, maxScore: 15, maxSymptoms: null,
  hasRiskCriteria: false, hasSafetyQuestion: false, selfStart: false, ...input,
});
const link = (fromSurveyId: string, toSurveyId: string, input: Partial<SurveyLink> = {}): SurveyLink => ({
  id: `${fromSurveyId}-${toSurveyId}`, fromSurveyId, toSurveyId, condition: "SCORE", minValue: 1, maxValue: null, minRiskLevel: null, orUrgent: false, ...input,
});
const ghq = node("g", { instrumentCode: "GHQ28", maxScore: 84, maxSymptoms: 28, hasRiskCriteria: true, hasSafetyQuestion: true });
const tor = [link("g", "s"), link("g", "q2"), link("q2", "q9"), link("q9", "q8")];

test("คำอ่านบนเส้นและที่มาของแบบ", () => {
  const symptoms = link("g", "s", { condition: "SYMPTOMS", minValue: 6, orUrgent: true });
  assert.equal(describeLinkRule(symptoms), "มีอาการตั้งแต่ 6 ข้อ หรือตอบว่าคิดทำร้ายตนเอง");
  assert.equal(describeLinkRule(link("a", "b", { minValue: 5, maxValue: 7 })), "ได้ 5–7 คะแนน");
  assert.equal(describeLinkRule(link("a", "b", { minValue: 2, maxValue: 2 })), "ได้ 2 คะแนน");
  assert.equal(describeLinkRule(link("a", "b", { condition: "RISK", minRiskLevel: "MEDIUM" })), "ผลเป็นเสี่ยงปานกลางขึ้นไป");
  assert.equal(describeLinkRule(link("a", "b", { condition: "ALWAYS", orUrgent: true })), "ทุกครั้งที่ทำเสร็จ");
  assert.deepEqual([surveyShortName(ghq), surveyShortName(node("s", { instrumentCode: "ST5" })), surveyShortName(node("c"))], ["GHQ-28", "ST-5", "แบบ c"]);
  assert.deepEqual(describeIncomingLinks({ surveys: [ghq, node("s")], links: [symptoms] }, "s"), ["ทำ GHQ-28 แล้วมีอาการตั้งแต่ 6 ข้อ หรือตอบว่าคิดทำร้ายตนเอง"]);
  assert.deepEqual(describeIncomingLinks({ surveys: [ghq, node("s")], links: [symptoms] }, "g"), []);
});

test("บอกเหตุผลเมื่อเส้นส่งแบบต่อไม่ได้", () => {
  assert.equal(findLinkProblem(link("g", "b"), ghq, node("b")), null);
  assert.match(findLinkProblem(link("g", "b"), ghq, node("b", { status: "DRAFT" }))!, /ฉบับร่าง/);
  assert.match(findLinkProblem(link("g", "b"), ghq, node("b", { status: "ARCHIVED" }))!, /เก็บถาวร/);
  assert.match(findLinkProblem(link("g", "b"), ghq, node("b", { questionCount: 0 }))!, /ไม่มีคำถาม/);
  assert.match(findLinkProblem(link("a", "b", { minValue: 16 }), node("a"), node("b"))!, /เกินคะแนนเต็ม/);
  assert.match(findLinkProblem(link("a", "b", { condition: "RISK", minRiskLevel: "HIGH" }), node("a"), node("b"))!, /เกณฑ์แปลผล/);
});

test("ฟอร์มตรวจค่าตามคะแนนเต็มของแบบแรก และส่งเฉพาะค่าที่ใช้", () => {
  const form: SurveyLinkForm = { fromSurveyId: "g", toSurveyId: "b", condition: "SYMPTOMS", minValue: "6", maxValue: "", minRiskLevel: "MEDIUM", orUrgent: true };
  const message = (input: Partial<SurveyLinkForm>, from = ghq) => parseLinkForm({ ...form, ...input }, from).error?.issues[0].message;
  assert.deepEqual(parseLinkForm(form, ghq).data, { fromSurveyId: "g", toSurveyId: "b", condition: "SYMPTOMS", minValue: 6, maxValue: null, orUrgent: true });
  assert.deepEqual(parseLinkForm({ ...form, condition: "ALWAYS" }, ghq).data, { fromSurveyId: "g", toSurveyId: "b", condition: "ALWAYS", orUrgent: false });
  assert.deepEqual(parseLinkForm({ ...form, condition: "RISK" }, ghq).data, { fromSurveyId: "g", toSurveyId: "b", condition: "RISK", minRiskLevel: "MEDIUM", orUrgent: true });
  assert.equal(parseLinkForm({ ...form, condition: "SCORE" }, node("g")).data?.orUrgent, false, "แบบที่ไม่มีข้อนี้ไม่ส่งค่าไป");
  assert.match(message({ toSurveyId: "" })!, /เลือกแบบที่ทำต่อ/);
  assert.match(message({ minValue: "29" })!, /ไม่เกิน 28/);
  assert.match(message({ minValue: "1.5" })!, /จำนวนเต็ม/);
  assert.match(message({ maxValue: "29" })!, /ไม่เกิน 28/);
  assert.match(message({ maxValue: "3" })!, /ไม่น้อยกว่า/);
  assert.deepEqual(linkConditionOptions(ghq).map(({ value }) => value), ["SYMPTOMS", "SCORE", "RISK", "ALWAYS"]);
  assert.deepEqual(linkConditionOptions(node("t", { maxScore: 0 })).map(({ value }) => value), ["ALWAYS"]);
});

/** ไม่มีสองช่องในชั้นเดียวกันที่ใกล้กันกว่าหนึ่งช่อง */
const assertNoOverlap = (layout: ReturnType<typeof layoutSurveyLinks>) => {
  const rows = new Map<number, number[]>();
  for (const { x, layer } of [...layout.nodes, ...layout.edges.flatMap(({ points }) => points.slice(1, -1))]) rows.set(layer, [...(rows.get(layer) ?? []), x]);
  for (const [layer, xs] of rows) {
    xs.sort((a, b) => a - b).forEach((x, index) => {
      assert.ok(x >= -1e-9 && x <= layout.columns - 1 + 1e-9, `ชั้น ${layer} หลุดขอบ`);
      if (index) assert.ok(x - xs[index - 1] >= 1 - 1e-9, `ชั้น ${layer} ทับกัน`);
    });
  }
};

test("แผนผังตาม TOR: GHQ-28 อยู่บนสุด แยกไป ST-5 กับ 2Q แล้วต่อ 9Q, 8Q", () => {
  const layout = layoutSurveyLinks(["g", "s", "q2", "q9", "q8", "alone"], tor);
  const at = new Map(layout.nodes.map(({ id, ...position }) => [id, position]));
  assert.deepEqual(["g", "s", "q2", "q9", "q8"].map((id) => at.get(id)!.layer), [0, 2, 2, 4, 6]);
  assert.equal(at.has("alone"), false);
  assert.equal(layout.columns, 2);
  assert.equal(at.get("g")!.x, 0.5, "ต้นทางอยู่กึ่งกลางของแบบที่ทำต่อ");
  assert.equal(at.get("q9")!.x, at.get("q8")!.x);
  assertNoOverlap(layout);
});

test("เส้นข้ามชั้น หลายต้นทาง และข้อมูลที่วนกลับไม่ทำให้ทับกันหรือค้าง", () => {
  const ids = ["g", "s", "q2", "q9", "q8", "a", "b"];
  const layout = layoutSurveyLinks(ids, [...tor, link("g", "q8"), link("s", "q8"), link("a", "q9"), link("a", "b")]);
  assertNoOverlap(layout);
  const long = layout.edges.find(({ id }) => id === "g-q8")!;
  assert.deepEqual(long.points.map(({ layer }) => layer), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(long.label.layer, 5);
  assert.deepEqual(layoutSurveyLinks(["a"], []), { columns: 0, layers: 0, nodes: [], edges: [] });
  assert.doesNotThrow(() => layoutSurveyLinks(["a", "b"], [link("a", "b"), link("b", "a")]));
  assert.equal(layoutSurveyLinks(["a", "b"], [link("a", "gone")]).nodes.length, 0);
});
