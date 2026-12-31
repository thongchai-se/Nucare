import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import { fakeDb, useFakePrisma } from "../test-support/fake-prisma";
import { logger } from "./logger";
import {
  assignDueGhq28, assignInstruments, bangkokWeekStart, findNextAssessment, listSelfAssessments, repeatAvailableFrom, shouldAlertFollowUp,
} from "./survey-follow-up";

type Tx = Prisma.TransactionClient;
const now = new Date("2027-01-06T03:00:00Z");
const DAY = 86_400_000;
const survey = (id: string, instrumentCode: string, questions = 5) => ({ id, title: `แบบ ${id}`, instrumentCode, _count: { questions } });

function fixture(options: { surveys?: object[]; pending?: object | null; recent?: object | null; wave?: object | null; rows?: object[]; latest?: object[]; waiting?: object[] } = {}) {
  const assigned: any[] = [];
  const waves: any[] = [];
  const content = { title: "แบบ st5", description: null, instrumentCode: "ST5", questions: [] };
  const tx = fakeDb<Tx>({
    survey: { findMany: async () => options.surveys ?? [survey("st5", "ST5"), survey("q2", "Q2", 2)], findUniqueOrThrow: async () => content },
    surveyVersion: { findFirst: async () => ({ id: "version", ...content }) },
    surveyWave: {
      findFirst: async () => options.wave === undefined ? { id: "wave" } : options.wave,
      create: async ({ data }) => { waves.push(data); return { id: "new-wave" }; },
    },
    surveyAssignment: {
      findFirst: async () => options.pending ?? null,
      findMany: async () => options.waiting ?? options.rows ?? [],
      createMany: async ({ data }) => { const rows = [data].flat(); assigned.push(...rows); return { count: rows.length }; },
    },
    surveyResponse: { findFirst: async () => options.recent ?? null, groupBy: async () => options.latest ?? [], findMany: async () => options.rows ?? [] },
  });
  return { tx, assigned, waves };
}

test("สัปดาห์เริ่มเที่ยงคืนวันจันทร์ตามเวลาไทย และทำซ้ำได้เมื่อครบ 7 วัน", () => {
  assert.equal(bangkokWeekStart(now).toISOString(), "2027-01-03T17:00:00.000Z");
  // อาทิตย์ 23:30 น. ยังเป็นสัปดาห์เดิม จันทร์ 00:00 น. เป็นสัปดาห์ใหม่
  assert.equal(bangkokWeekStart(new Date("2027-01-10T16:30:00Z")).toISOString(), "2027-01-03T17:00:00.000Z");
  assert.equal(bangkokWeekStart(new Date("2027-01-10T17:00:00Z")).toISOString(), "2027-01-10T17:00:00.000Z");
  assert.equal(repeatAvailableFrom(null, now), null);
  assert.equal(repeatAvailableFrom(new Date(+now - 7 * DAY), now), null);
  assert.equal(repeatAvailableFrom(new Date(+now - 6 * DAY), now)?.getTime(), +now + DAY);
});

test("มอบแบบต่อเนื่องให้คนเดียว ใช้รอบของสัปดาห์นี้ถ้ามีแล้ว", async () => {
  const { tx, assigned, waves } = fixture();
  assert.deepEqual(await assignInstruments(tx, { studentId: "s", instruments: ["ST5", "Q2"], now }), ["wave", "wave"]);
  assert.deepEqual(assigned, [{ waveId: "wave", studentId: "s", eligibleAt: now }, { waveId: "wave", studentId: "s", eligibleAt: now }]);
  assert.deepEqual(waves, []);
  assert.deepEqual(await assignInstruments(tx, { studentId: "s", instruments: [], now }), []);
});

test("สร้างรอบใหม่เปิดสองสัปดาห์เมื่อเป็นคนแรกของสัปดาห์", async () => {
  const { tx, waves } = fixture({ wave: null });
  assert.deepEqual(await assignInstruments(tx, { studentId: "s", instruments: ["ST5"], now }), ["new-wave"]);
  assert.equal(waves[0].kind, "FOLLOW_UP");
  assert.equal(waves[0].closesAt - waves[0].opensAt, 14 * DAY);
});

test("ไม่มอบซ้ำเมื่อยังค้างทำหรือเพิ่งทำ และบันทึกเมื่อไม่มีแบบนั้นในระบบ", async (t) => {
  const pending = fixture({ pending: { waveId: "waiting" } });
  assert.deepEqual(await assignInstruments(pending.tx, { studentId: "s", instruments: ["ST5"], now }), ["waiting"]);
  const recent = fixture({ recent: { id: "r" } });
  assert.deepEqual(await assignInstruments(recent.tx, { studentId: "s", instruments: ["ST5"], now }), []);
  const error = t.mock.method(logger, "error", () => undefined);
  const missing = fixture({ surveys: [survey("st5", "ST5", 0)] });
  assert.deepEqual(await assignInstruments(missing.tx, { studentId: "s", instruments: ["ST5"], now }), []);
  assert.equal(error.mock.callCount(), 1);
  assert.deepEqual([...pending.assigned, ...recent.assigned, ...missing.assigned], []);
});

test("ส่ง GHQ-28 เฉพาะคนที่ถึงรอบและไม่มีแบบค้าง", async () => {
  const latest = ["due", "waiting", "early"].map((studentId) => ({ studentId, _max: { submittedAt: new Date(+now - 40 * DAY) } }));
  const ghq = { id: "ghq", title: "แบบทดสอบสุขภาพทั่วไป Thai GHQ-28", instrumentCode: "CUSTOM", _count: { questions: 28 } };
  const { tx, assigned } = fixture({ surveys: [ghq], latest, waiting: [{ studentId: "waiting" }] });
  const isDue = (studentId: string) => studentId !== "early";
  assert.equal(await assignDueGhq28(tx, { isDue, now }), 1);
  assert.deepEqual(assigned.map(({ studentId }) => studentId), ["due"]);
  assert.equal(await assignDueGhq28(fixture({ surveys: [] }).tx, { isDue, now }), 0);
  assert.equal(await assignDueGhq28(fixture({ surveys: [ghq], latest }).tx, { isDue: () => false, now }), 0);
});

test("แบบถัดไปเรียง ST-5, 2Q, 9Q, 8Q ไม่ว่าฐานข้อมูลส่งมาลำดับใด", async () => {
  const row = (id: string, code: string) => ({ waveId: `w-${id}`, wave: { survey: survey(id, code) } });
  const { tx } = fixture({ rows: [row("q8", "Q8"), row("q2", "Q2"), row("st5", "ST5")] });
  assert.deepEqual(await findNextAssessment(tx, "s", now), { id: "st5", waveId: "w-st5", title: "แบบ st5", questionCount: 5, remaining: 3 });
  assert.equal(await findNextAssessment(fixture().tx, "s", now), null);
});

test("ผลต่อเนื่องแจ้งทีมเมื่อเสี่ยงขึ้นหรือด่วน ไม่แจ้งซ้ำระดับเดิม", async () => {
  const ask = (instrumentCode: any, riskLevel: any, urgent = false, rows: object[] = []) =>
    shouldAlertFollowUp(fixture({ rows }).tx, { studentId: "s", instrumentCode, riskLevel, urgent, now });
  const told = (riskLevel: string, urgent = false) => [{ riskLevel, scoringSnapshot: { urgent } }];
  assert.equal(await ask("GHQ28", "MEDIUM"), true);
  assert.equal(await ask("Q9", "NORMAL"), false);
  assert.equal(await ask("Q2", "MEDIUM"), false);
  assert.equal(await ask("Q9", "MEDIUM"), true);
  assert.equal(await ask("Q9", "MEDIUM", false, told("MEDIUM")), false);
  assert.equal(await ask("Q9", "HIGH", false, told("MEDIUM")), true);
  assert.equal(await ask("Q9", "HIGH", false, told("HIGH")), false);
  // คำตอบเรื่องทำร้ายตัวเองต้องแจ้ง แม้เคยแจ้งระดับสูงที่ไม่ด่วนไปแล้ว
  assert.equal(await ask("Q9", "HIGH", true, told("HIGH")), true);
  assert.equal(await ask("Q8", "HIGH", true, told("HIGH", true)), true);
});

test("แบบที่เริ่มเองได้ไม่มี 9Q และ 8Q ซ่อนแบบที่ค้าง และบอกวันทำซ้ำ", async (t) => {
  useFakePrisma(t, {
    survey: { findMany: async () => [survey("st5", "ST5"), survey("q2", "Q2", 2), survey("q9", "Q9", 9)] },
    surveyResponse: { groupBy: async () => [{ surveyId: "q2", _max: { submittedAt: new Date(+now - DAY) } }] },
  });
  const list = await listSelfAssessments("s", new Set(["st5"]), now);
  assert.deepEqual(list.map(({ instrument, availableFrom }) => [instrument, availableFrom]), [["Q2", new Date(+now + 6 * DAY).toISOString()]]);
});
