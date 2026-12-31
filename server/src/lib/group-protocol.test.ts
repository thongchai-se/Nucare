import assert from "node:assert/strict";
import { test } from "node:test";
import { useFakePrisma, type FakeTables } from "../test-support/fake-prisma";
import { groupProtocolSchema, isGroupRoundDue, readGroupProtocol, runGroupProtocol } from "./group-protocol";
import { logger } from "./logger";

const days = { NORMAL: 180, MEDIUM: 30, HIGH: 30 };
const now = new Date("2027-01-31T03:00:00Z");
const ago = (count: number) => new Date(now.getTime() - count * 86_400_000);

test("ถึงรอบประเมินซ้ำตามกลุ่ม คนที่ยังไม่มีผลไม่ถูกส่ง", () => {
  assert.equal(isGroupRoundDue("NORMAL", ago(179), days, now), false);
  assert.equal(isGroupRoundDue("NORMAL", ago(180), days, now), true);
  assert.equal(isGroupRoundDue("MEDIUM", ago(29), days, now), false);
  assert.equal(isGroupRoundDue("MEDIUM", ago(30), days, now), true);
  assert.equal(isGroupRoundDue(null, ago(400), days, now), false);
  assert.equal(isGroupRoundDue(undefined, ago(400), days, now), false);
});

test("รับเฉพาะรอบที่กำหนดของแต่ละกลุ่ม", () => {
  assert.equal(groupProtocolSchema.safeParse({ enabled: true, days }).success, true);
  assert.equal(groupProtocolSchema.safeParse({ enabled: true, days: { ...days, NORMAL: 7 } }).success, false);
  assert.equal(groupProtocolSchema.safeParse({ enabled: true, days, extra: 1 }).success, false);
});

const settings = { groupRoundsEnabled: true, groupRoundNormalDays: 180, groupRoundMediumDays: 30, groupRoundHighDays: 14 };
/** นักศึกษาจำลอง: high ทำล่าสุด 20 วันก่อน, normal 20 วันก่อน, new ยังไม่เคยมีผล */
const tables = (row: object | null): FakeTables => ({
  siteSettings: { findUnique: async () => row },
  user: { findMany: async () => ["high", "normal", "new"].map((id) => ({ id, studyYear: 1, section: null })) },
  studentAssessment: { findMany: async () => [
    { studentId: "high", riskLevel: "HIGH", assessedAt: ago(20) }, { studentId: "normal", riskLevel: "NORMAL", assessedAt: ago(20) },
  ] },
  learningIssue: { groupBy: async () => [{ studentId: "normal" }] },
  survey: { findMany: async () => [{ id: "ghq", title: "Thai GHQ-28", instrumentCode: "GHQ28", _count: { questions: 28 } }] },
  surveyResponse: {
    findMany: async () => [],
    groupBy: async () => ["high", "normal"].map((studentId) => ({ studentId, _max: { submittedAt: ago(20) } })),
  },
  surveyWave: { findFirst: async () => ({ id: "wave" }) },
});

test("นับนักศึกษาแต่ละกลุ่มโดยไม่ส่งรายชื่อ และใช้ค่าเริ่มต้นเมื่อยังไม่ตั้ง", async (t) => {
  useFakePrisma(t, tables(null));
  assert.deepEqual(await readGroupProtocol(), {
    enabled: false, days: { NORMAL: 180, MEDIUM: 30, HIGH: 30 }, counts: { NORMAL: 1, MEDIUM: 0, HIGH: 1, LEARNING: 1 },
  });
});

test("เมื่อเปิดใช้ ส่ง GHQ-28 เฉพาะคนที่ครบรอบ และตั้งติดตามรายสัปดาห์ให้กลุ่มป่วย", async (t) => {
  const assigned: string[] = [];
  const followUps: any[] = [];
  useFakePrisma(t, {
    ...tables(settings),
    surveyAssignment: {
      findMany: async () => [],
      createMany: async ({ data }) => { assigned.push(...data.map((item: { studentId: string }) => item.studentId)); return { count: data.length }; },
    },
    caseReferral: { updateMany: async (args) => { followUps.push(args); return { count: 1 }; } },
  });
  assert.deepEqual(await runGroupProtocol(now), { assigned: 1, followUps: 1 });
  assert.deepEqual(assigned, ["high"]);
  assert.deepEqual(followUps[0].where.studentId, { in: ["high"] });
  assert.equal(followUps[0].where.careLevel, null);
  assert.equal(followUps[0].data.followUpDays, 7);
});

test("ปิดอยู่ไม่ทำอะไร และฐานข้อมูลล่มไม่ทำให้งานเบื้องหลังหยุด", async (t) => {
  useFakePrisma(t, { siteSettings: { findUnique: async () => ({ ...settings, groupRoundsEnabled: false }) } });
  assert.deepEqual(await runGroupProtocol(now), { assigned: 0, followUps: 0 });
  useFakePrisma(t, { siteSettings: { findUnique: async () => { throw new Error("down"); } } });
  const error = t.mock.method(logger, "error", () => undefined);
  assert.deepEqual(await runGroupProtocol(now), { assigned: 0, followUps: 0 });
  assert.equal(error.mock.callCount(), 1);
});
