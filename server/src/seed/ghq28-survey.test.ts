import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { ensureGhq28Survey, GHQ28_SURVEY_DESCRIPTION, GHQ28_SURVEY_TITLE, ghq28Questions } from "./ghq28-survey";
import { isGhq28SurveyTitle } from "../lib/survey-scoring";

function fixture(existing: { id: string } | null) {
  const created: unknown[] = [];
  const tx = {
    $queryRaw: async () => [],
    survey: {
      findFirst: async () => existing,
      create: async ({ data }: { data: unknown }) => { created.push(data); return { id: "new" }; },
      findMany: async () => [],
    },
  };
  return { created, prisma: { $transaction: async (run: (value: typeof tx) => unknown) => run(tx) } as unknown as PrismaClient };
}

test("GHQ-28 ที่ติดตั้งมาให้มี 28 ข้อที่คิดคะแนนและไม่บอกเกณฑ์คะแนนกับนักศึกษา", () => {
  const scored = ghq28Questions.filter(({ options }) => options);
  assert.equal(scored.length, 28);
  assert.ok(scored.every(({ options }) => options?.map(({ score }) => score).join() === "0,1,2,3"));
  assert.deepEqual(ghq28Questions.map(({ order }) => order), Array.from({ length: 29 }, (_, index) => index + 1));
  assert.ok(isGhq28SurveyTitle(GHQ28_SURVEY_TITLE));
  assert.doesNotMatch(GHQ28_SURVEY_DESCRIPTION, /คะแนน|Likert|\d/);
});

test("เพิ่มเมื่อยังไม่มี และไม่แตะแบบเดิมเมื่อมีแล้ว", async () => {
  const empty = fixture(null);
  assert.deepEqual(await ensureGhq28Survey(empty.prisma), { id: "new", created: true });
  assert.equal(empty.created.length, 1);
  const installed = fixture({ id: "old" });
  assert.deepEqual(await ensureGhq28Survey(installed.prisma), { id: "old", created: false });
  assert.equal(installed.created.length, 0);
});
