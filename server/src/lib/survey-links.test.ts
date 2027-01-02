import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import { fakeDb } from "../test-support/fake-prisma";
import { logger } from "./logger";
import {
  addDefaultSurveyLinks, createsSurveyLoop, describeSurveyLinkRule, findLinkedSurveyIds, readSurveyLinkMap, saveSurveyLink,
  surveyLinkInputSchema, surveyLinkMatches, type SurveyLinkInput, type SurveyLinkRule,
} from "./survey-links";

type Tx = Prisma.TransactionClient;
const rule = (input: Partial<SurveyLinkRule>): SurveyLinkRule =>
  ({ condition: "SCORE", minValue: null, maxValue: null, minRiskLevel: null, orUrgent: false, ...input });
const result = { totalScore: 0, symptomCount: null, riskLevel: "NORMAL", riskAssessed: true, urgent: false } as const;

const question = (id: string, max: number) => ({
  id, type: "SINGLE_CHOICE", prompt: id, order: 1, minValue: null, maxValue: null, pointsWhenAnswered: null,
  options: [{ label: "ไม่มี", value: "0", score: 0 }, { label: "มี", value: "1", score: max }],
});
const survey = (id: string, input: object = {}) => ({
  id, title: `แบบ ${id}`, status: "PUBLISHED", instrumentCode: "CUSTOM", frequency: "ONE_SHOT",
  questions: [question(id, 10)], versions: [{ scoringRulesJson: null }], _count: { questions: 1 }, ...input,
});

test("เงื่อนไขเริ่มต้นตรงกับ TOR: GHQ-28 ตั้งแต่ 6 ข้อ, 2Q ตั้งแต่ 1, 9Q ตั้งแต่ 7 หรือคิดทำร้ายตนเอง", () => {
  const ghq = rule({ condition: "SYMPTOMS", minValue: 6, orUrgent: true });
  assert.equal(surveyLinkMatches(ghq, { ...result, totalScore: 50, symptomCount: 5 }), false);
  assert.equal(surveyLinkMatches(ghq, { ...result, symptomCount: 6 }), true);
  assert.equal(surveyLinkMatches(ghq, { ...result, symptomCount: 1, urgent: true }), true);
  const q9 = rule({ minValue: 7, orUrgent: true });
  assert.deepEqual([6, 7, 8].map((totalScore) => surveyLinkMatches(q9, { ...result, totalScore })), [false, true, true]);
  assert.equal(surveyLinkMatches(q9, { ...result, totalScore: 1, urgent: true }), true);
  assert.equal(surveyLinkMatches(rule({ minValue: 1 }), { ...result, urgent: true }), false, "ไม่เลือกช่องนี้ไว้จึงดูคะแนนอย่างเดียว");
});

test("เงื่อนไขช่วงคะแนน ระดับผล และทุกครั้ง", () => {
  const range = rule({ minValue: 5, maxValue: 7 });
  assert.deepEqual([4, 5, 7, 8].map((totalScore) => surveyLinkMatches(range, { ...result, totalScore })), [false, true, true, false]);
  assert.equal(surveyLinkMatches(rule({ minValue: 0 }), { ...result, totalScore: null }), false, "แบบที่ไม่มีคะแนนไม่นับเป็น 0");
  const medium = rule({ condition: "RISK", minRiskLevel: "MEDIUM" });
  assert.equal(surveyLinkMatches(medium, { ...result, riskLevel: "HIGH" }), true);
  assert.equal(surveyLinkMatches(medium, result), false);
  assert.equal(surveyLinkMatches(medium, { ...result, riskLevel: "HIGH", riskAssessed: false }), false);
  assert.equal(surveyLinkMatches(rule({ condition: "ALWAYS" }), { ...result, totalScore: null }), true);
});

test("คำอ่านของเงื่อนไขในประวัติ", () => {
  assert.equal(describeSurveyLinkRule(rule({ condition: "SYMPTOMS", minValue: 6, orUrgent: true })), "มีอาการตั้งแต่ 6 ข้อ หรือตอบว่าคิดทำร้ายตนเอง");
  assert.equal(describeSurveyLinkRule(rule({ minValue: 5, maxValue: 7 })), "ได้ 5–7 คะแนน");
  assert.equal(describeSurveyLinkRule(rule({ minValue: 2, maxValue: 2 })), "ได้ 2 คะแนน");
  assert.equal(describeSurveyLinkRule(rule({ condition: "RISK", minRiskLevel: "HIGH" })), "ผลเป็นเสี่ยงสูง");
  assert.equal(describeSurveyLinkRule(rule({ condition: "RISK", minRiskLevel: "MEDIUM" })), "ผลเป็นเสี่ยงปานกลางขึ้นไป");
  assert.equal(describeSurveyLinkRule(rule({ condition: "ALWAYS", orUrgent: true })), "ทุกครั้งที่ทำเสร็จ");
});

test("จับเส้นที่วนกลับ แต่ยอมให้สองเส้นมาบรรจบกัน", () => {
  const edges = [["a", "b"], ["b", "c"], ["a", "c"]].map(([fromSurveyId, toSurveyId]) => ({ fromSurveyId, toSurveyId }));
  assert.equal(createsSurveyLoop(edges, { fromSurveyId: "c", toSurveyId: "a" }), true);
  assert.equal(createsSurveyLoop(edges, { fromSurveyId: "c", toSurveyId: "d" }), false);
  assert.equal(createsSurveyLoop(edges, { fromSurveyId: "b", toSurveyId: "d" }), false);
});

test("รับเฉพาะค่าที่เงื่อนไขนั้นใช้", () => {
  const base = { fromSurveyId: "a", toSurveyId: "b", orUrgent: false };
  assert.equal(surveyLinkInputSchema.safeParse({ ...base, condition: "ALWAYS" }).success, true);
  assert.equal(surveyLinkInputSchema.safeParse({ ...base, condition: "ALWAYS", minValue: 1 }).success, false);
  assert.equal(surveyLinkInputSchema.safeParse({ ...base, condition: "SCORE", minValue: 1.5, maxValue: null }).success, false);
  assert.equal(surveyLinkInputSchema.safeParse({ ...base, condition: "RISK", minRiskLevel: "NORMAL" }).success, false);
});

function saving(surveys: object[], links: object[] = []) {
  const written: any[] = [];
  const published: string[] = [];
  const tx = fakeDb<Tx>({
    survey: { findMany: async () => surveys, update: async ({ where }) => { published.push(where.id); return {}; } },
    surveyLink: {
      findMany: async () => links,
      create: async ({ data }) => { written.push(data); return { id: "new" }; },
      update: async ({ data, where }) => { written.push({ ...data, id: where.id }); return { id: where.id }; },
    },
  });
  return { tx, written, published };
}
const input = (extra: object = {}) => ({ fromSurveyId: "a", toSurveyId: "b", orUrgent: false, condition: "SCORE", minValue: 3, maxValue: null, ...extra }) as SurveyLinkInput;

test("บันทึกเส้นใหม่ แก้เส้นเดิม และฉบับร่างพร้อมส่งโดยไม่เปิดรอบ", async () => {
  const draft = saving([survey("a"), survey("b", { status: "DRAFT" })]);
  assert.deepEqual(await saveSurveyLink(draft.tx, input({ orUrgent: true })), { id: "new", summary: "โยง แบบ a ไป แบบ b เมื่อได้ตั้งแต่ 3 คะแนน" });
  assert.deepEqual(draft.published, ["b"]);
  assert.equal(draft.written[0].orUrgent, false, "แบบ a ไม่มีข้อเรื่องทำร้ายตนเอง");
  const old = { id: "x", fromSurveyId: "a", toSurveyId: "b" };
  const edit = saving([survey("a", { instrumentCode: "Q9" }), survey("b")], [old]);
  await saveSurveyLink(edit.tx, { fromSurveyId: "a", toSurveyId: "b", condition: "ALWAYS", orUrgent: true }, "x");
  assert.deepEqual([edit.written[0].id, edit.written[0].condition, edit.written[0].orUrgent, edit.published.length], ["x", "ALWAYS", true, 0]);
});

test("ไม่บันทึกเส้นที่ใช้งานไม่ได้", async () => {
  const pair = [survey("a"), survey("b")];
  const link = (fromSurveyId: string, toSurveyId: string, id = "x") => ({ id, fromSurveyId, toSurveyId });
  const cases: [RegExp, object[], SurveyLinkInput, object[]?, string?][] = [
    [/ต่างจากแบบแรก/, pair, input({ toSurveyId: "a" })],
    [/ไม่พบแบบสอบถาม/, [survey("a")], input()],
    [/เก็บถาวร/, [survey("a"), survey("b", { status: "ARCHIVED" })], input()],
    [/ยังไม่มีคำถาม/, [survey("a"), survey("b", { questions: [] })], input()],
    [/เปิดรอบซ้ำเอง/, [survey("a"), survey("b", { status: "DRAFT", frequency: "WEEKLY" })], input()],
    [/เกินค่าสูงสุด 10/, pair, input({ minValue: 11 })],
    [/เกินค่าสูงสุด 10/, pair, input({ maxValue: 11 })],
    [/ไม่น้อยกว่า/, pair, input({ maxValue: 2 })],
    [/ไม่มีคะแนน/, pair, input({ condition: "SYMPTOMS" })],
    [/เกณฑ์แปลผล/, pair, { fromSurveyId: "a", toSurveyId: "b", orUrgent: false, condition: "RISK", minRiskLevel: "HIGH" }],
    [/โยงกันอยู่แล้ว/, pair, input(), [link("a", "b")]],
    [/วนกลับ/, pair, input(), [link("b", "a")]],
    [/ไม่พบเส้นโยง/, pair, input(), [], "gone"],
  ];
  for (const [message, surveys, value, links, id] of cases) {
    const { tx, written } = saving(surveys, links);
    await assert.rejects(saveSurveyLink(tx, value, id), { name: "SurveyLinkError", message });
    assert.deepEqual(written, []);
  }
});

test("เลือกแบบที่ทำต่อจากเส้น ข้ามปลายทางที่ส่งไม่ได้พร้อมบันทึก", async (t) => {
  const error = t.mock.method(logger, "error", () => undefined);
  const to = (toSurveyId: string, minValue: number, status = "PUBLISHED", questions = 1) =>
    ({ id: toSurveyId, toSurveyId, ...rule({ minValue }), toSurvey: { status, _count: { questions } } });
  const tx = fakeDb<Tx>({ surveyLink: { findMany: async () => [to("b", 3), to("c", 9), to("d", 1, "ARCHIVED"), to("e", 1, "PUBLISHED", 0)] } });
  assert.deepEqual(await findLinkedSurveyIds(tx, "a", { ...result, totalScore: 5 }), ["b"]);
  assert.equal(error.mock.callCount(), 2);
});

test("แผนผังบอกคะแนนเต็ม เกณฑ์ที่ใช้ได้ และแบบที่นักศึกษาเริ่มเอง", async () => {
  const ghq = survey("g", { title: "Thai GHQ-28" });
  const banded = survey("s", { instrumentCode: "ST5", versions: [{ scoringRulesJson: { scoreBands: [{ min: 0, max: 10, label: "ก", riskLevel: "NORMAL" }] } }] });
  // การหาแบบมาตรฐานกรองด้วย status ที่ระบุตรง ๆ ส่วนแผนผังใช้ OR
  const findMany = async ({ where }: any) => where.status === "PUBLISHED" ? [ghq, banded] : [ghq, banded, survey("c")];
  const tx = fakeDb<Tx>({ survey: { findMany }, surveyLink: { findMany: async () => [] } });
  const { surveys } = await readSurveyLinkMap(tx);
  assert.deepEqual(surveys.map(({ id, instrumentCode, maxSymptoms, hasRiskCriteria, hasSafetyQuestion, selfStart }) =>
    [id, instrumentCode, maxSymptoms, hasRiskCriteria, hasSafetyQuestion, selfStart]), [
    ["g", "GHQ28", 28, true, true, true], ["s", "ST5", null, true, false, true], ["c", "CUSTOM", null, false, false, false],
  ]);
  assert.equal(surveys[2].maxScore, 10);
  assert.equal("questions" in surveys[2], false, "ไม่ส่งตัวคำถามไปกับแผนผัง");
});

test("เส้นมาตรฐานใส่เฉพาะที่แตะแบบที่เพิ่งเพิ่ม", async () => {
  const created: any[] = [];
  const all = [["g", "GHQ28"], ["s", "ST5"], ["q2", "Q2"], ["q9", "Q9"], ["q8", "Q8"]].map(([id, instrumentCode]) => survey(id, { instrumentCode }));
  const tx = fakeDb<Tx>({ survey: { findMany: async () => all }, surveyLink: { createMany: async ({ data }) => { created.push(data); return {}; } } });
  const pairs = () => created.at(-1).map(({ fromSurveyId, toSurveyId, minValue }: any) => `${fromSurveyId}>${toSurveyId}:${minValue}`);
  await addDefaultSurveyLinks(tx, []);
  assert.equal(created.length, 0);
  await addDefaultSurveyLinks(tx, all.map(({ id }) => id));
  assert.deepEqual(pairs(), ["g>s:6", "g>q2:6", "q2>q9:1", "q9>q8:7"]);
  await addDefaultSurveyLinks(tx, ["g"]);
  assert.deepEqual(pairs(), ["g>s:6", "g>q2:6"], "เส้น 9Q ไป 8Q ที่เจ้าหน้าที่ลบแล้วไม่กลับมา");
});
