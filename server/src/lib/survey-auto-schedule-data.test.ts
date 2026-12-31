import assert from "node:assert/strict";
import test from "node:test";
import { SurveyWaveStatus } from "@prisma/client";
import { useFakePrisma } from "../test-support/fake-prisma";
import { materializeDueWaves, pickDueScheduledWaves } from "./survey-auto-schedule";

const now = new Date("2026-06-15T05:00:00.000Z");
const hourAgo = new Date("2026-06-15T04:00:00.000Z");

test("pickDueScheduledWaves: ข้ามรอบที่ยังไม่ถึงเวลา หมดเขต หรือเก่ากว่ารอบที่เคยเปิด", () => {
  const wave = (surveyId: string, opensAt: Date, closesAt: Date | null = null) => ({ surveyId, opensAt, closesAt });
  const picked = pickDueScheduledWaves(
    [wave("future", new Date(now.getTime() + 1)), wave("expired", hourAgo, now), wave("stale", hourAgo), wave("due", hourAgo)],
    new Map([["stale", now]]),
    now,
  );
  assert.deepEqual(picked.map((item) => item.surveyId), ["due"]);
});

test("materializeDueWaves: เปิดรอบที่ตั้งไว้ สร้างรอบตามความถี่ และแจ้งนักศึกษารอบที่เปิดอยู่", async (t) => {
  const previous = process.env.EMAIL_NOTIFY_ON_WAVE_OPEN;
  process.env.EMAIL_NOTIFY_ON_WAVE_OPEN = "false";
  t.after(() => {
    if (previous === undefined) delete process.env.EMAIL_NOTIFY_ON_WAVE_OPEN;
    else process.env.EMAIL_NOTIFY_ON_WAVE_OPEN = previous;
  });

  const createdWaves: any[] = [];
  const assigned: any[] = [];
  const alerts: any[] = [];
  const waveUpdates: any[] = [];
  const surveyUpdates: any[] = [];
  const version = { id: "v1", title: "แบบตัวอย่าง", description: null, instrumentCode: "CUSTOM", questions: [] };
  useFakePrisma(t, {
    $queryRaw: (async () => [{ locked: true }]) as never,
    surveyWave: {
      findMany: async ({ where }: any) => {
        if (where.status === SurveyWaveStatus.OPEN && where.closesAt) return [];
        if (where.status === SurveyWaveStatus.SCHEDULED && where.opensAt) {
          return [{
            id: "scheduled", surveyId: "s-once", opensAt: hourAgo, closesAt: null,
            survey: { id: "s-once", audienceType: "ALL_STUDENTS", eligibilityRule: null },
          }];
        }
        if (where.status === SurveyWaveStatus.SCHEDULED) return [];
        return [{ id: "scheduled", kind: "ROUND", survey: { audienceType: "ALL_STUDENTS", eligibilityRule: null } }];
      },
      groupBy: async () => [],
      updateManyAndReturn: async () => [{ id: "scheduled", surveyId: "s-once" }],
      updateMany: async (args: any) => { waveUpdates.push(args); return { count: 0 }; },
      update: async (args: any) => { waveUpdates.push(args); return {}; },
      findFirst: async ({ where }: any) => where.OR && where.surveyId ? null : where.surveyId
        ? { opensAt: hourAgo, closesAt: null }
        : {
          label: "รอบตัวอย่าง", kind: "ROUND", survey: { title: "แบบตัวอย่าง" },
          assignments: [{ completedAt: null, student: { id: "stu-1", email: "a@example.invalid", name: "นักศึกษา ตัวอย่าง" } }],
        },
      create: async ({ data }: any) => { createdWaves.push(data); return { id: "weekly-wave", ...data }; },
    },
    survey: {
      findMany: async () => [{
        id: "s-week", audienceType: "ALL_STUDENTS", eligibilityRule: null, startsAt: hourAgo,
        frequency: "WEEKLY", scheduleEvery: null, scheduleUnit: null,
      }],
      findUniqueOrThrow: async () => ({ title: "แบบตัวอย่าง", description: null, instrumentCode: "CUSTOM", questions: [] }),
      update: async (args: any) => { surveyUpdates.push(args); return {}; },
    },
    surveyVersion: { findFirst: async () => version },
    siteSettings: { findUnique: async () => null },
    user: { findMany: async () => [{ id: "stu-1", studyYear: 1, section: "1" }] },
    surveyAssignment: {
      findMany: async () => [],
      createMany: async ({ data }: any) => { assigned.push(...data); return { count: data.length }; },
    },
    alert: {
      findMany: async () => [],
      createMany: async ({ data }: any) => { alerts.push(...data); return { count: data.length }; },
    },
  });

  const result = await materializeDueWaves(now);

  assert.deepEqual(result, { closed: 0, created: 1, opened: 1, skipped: 0, notified: 1 });
  assert.equal(createdWaves.length, 1);
  assert.equal(createdWaves[0].surveyId, "s-week");
  assert.equal(createdWaves[0].status, SurveyWaveStatus.OPEN);
  assert.equal(createdWaves[0].opensAt.getTime(), hourAgo.getTime());
  assert.deepEqual(assigned.map((row) => row.waveId), ["scheduled", "weekly-wave", "scheduled"]);
  assert.deepEqual(waveUpdates.find((args) => args.data.versionId)?.data, { versionId: "v1" });
  assert.deepEqual(surveyUpdates.map((args) => args.where.id), ["s-once", "s-week"]);
  assert.equal(alerts[0].recipientUserId, "stu-1");
  assert.equal(alerts[0].sourceId, "scheduled");
});
