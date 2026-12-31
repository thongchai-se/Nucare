import assert from "node:assert/strict";
import test from "node:test";
import { fakeDb } from "../test-support/fake-prisma";
import { buildScoringSnapshot, getLatestPublishedVersion, snapshotQuestionsFromSurvey } from "./survey-versioning";

const question = (id: string, order: number) => ({
  id, type: "SHORT_TEXT", prompt: `ข้อ ${order}`, description: null, isRequired: true, order,
  options: null, minValue: null, maxValue: null,
});

test("buildScoringSnapshot: เก็บธงเร่งด่วน จำนวนอาการ และคำขอความช่วยเหลือเฉพาะเมื่อมี", () => {
  const base = { versionId: "v", version: 1, instrumentCode: "CUSTOM" as const, rules: null, riskAssessed: true };
  const flagged = buildScoringSnapshot({ ...base, urgent: true, symptomCount: 0, helpRequested: true, resultLabel: "ผล" });
  assert.deepEqual(
    [flagged.urgent, flagged.symptomCount, flagged.helpRequested, flagged.resultLabel, flagged.riskCutoffs],
    [true, 0, true, "ผล", undefined],
  );
  const plain = buildScoringSnapshot(base);
  assert.equal("urgent" in plain || "symptomCount" in plain || "helpRequested" in plain, false);
});

test("snapshotQuestionsFromSurvey: สร้างเวอร์ชันถัดไปพร้อมคำถามเรียงลำดับ", async () => {
  let data: any;
  const db = fakeDb<any>({
    survey: {
      findUnique: async () => ({
        title: "แบบตัวอย่าง", description: null, instrumentCode: "CUSTOM", questions: [question("q2", 2), question("q1", 1)],
      }),
    },
    surveyVersion: {
      findMany: async () => [{ version: 1 }, { version: 3 }],
      create: async (args: any) => { data = args.data; return { id: "v4" }; },
    },
  });
  assert.deepEqual(await snapshotQuestionsFromSurvey("s1", db, { status: "PUBLISHED", actorUserId: "staff" }), { id: "v4" });
  assert.deepEqual([data.version, data.status, data.createdById], [4, "PUBLISHED", "staff"]);
  assert.ok(data.publishedAt instanceof Date);
  assert.deepEqual(data.questions.create.map((row: any) => row.sourceQuestionId), ["q1", "q2"]);
});

test("snapshotQuestionsFromSurvey: ปฏิเสธเมื่อไม่พบแบบหรือยังไม่มีคำถาม", async () => {
  const run = (survey: unknown) => snapshotQuestionsFromSurvey("s1", fakeDb<any>({ survey: { findUnique: async () => survey } }));
  await assert.rejects(run(null), /Survey not found/);
  await assert.rejects(run({ questions: [] }), /no questions/);
});

test("getLatestPublishedVersion: ขอเฉพาะ PUBLISHED เลขสูงสุด และคืน null เมื่อไม่มี", async () => {
  let args: any;
  const db = fakeDb<any>({ surveyVersion: { findFirst: async (input: any) => { args = input; return null; } } });
  assert.equal(await getLatestPublishedVersion("s1", db), null);
  assert.deepEqual(args.where, { surveyId: "s1", status: "PUBLISHED" });
  assert.deepEqual(args.orderBy, { version: "desc" });
});
