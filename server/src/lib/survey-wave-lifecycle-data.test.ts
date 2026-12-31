import assert from "node:assert/strict";
import test from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { closeExpiredOpenWaves } from "./survey-wave-lifecycle";

test("closeExpiredOpenWaves: ปิดรอบหมดเขตและซิงก์แบบประเมินละครั้ง", async (t) => {
  const closed: any[] = [];
  const surveys: any[] = [];
  useFakePrisma(t, {
    surveyWave: {
      findMany: async () => [{ id: "w1", surveyId: "s" }, { id: "w2", surveyId: "s" }],
      updateMany: async (args: any) => { closed.push(args); return { count: 2 }; },
      findFirst: async () => null,
    },
    survey: { update: async (args: any) => { surveys.push(args); return {}; } },
  });
  assert.equal(await closeExpiredOpenWaves(new Date()), 2);
  assert.deepEqual(closed, [{ where: { id: { in: ["w1", "w2"] }, status: "OPEN" }, data: { status: "CLOSED" } }]);
  assert.equal(surveys.length, 1);
  assert.equal(surveys[0].data.isActive, false);
});

test("closeExpiredOpenWaves: ไม่มีรอบหมดเขตจะไม่เขียนอะไร", async (t) => {
  useFakePrisma(t, { surveyWave: { findMany: async () => [] } });
  assert.equal(await closeExpiredOpenWaves(), 0);
});
