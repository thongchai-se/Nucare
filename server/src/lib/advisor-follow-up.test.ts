import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import { fakeDb } from "../test-support/fake-prisma";
import { advisorCareOutcome, loadAdvisorCare } from "./advisor-follow-up";

const due = new Date("2026-12-20T17:00:00Z");

test("รวมวันติดตามที่รออยู่กับการคุยล่าสุดของแต่ละคน", async () => {
  const db = fakeDb<Prisma.TransactionClient>({ careRecord: { findMany: async ({ distinct }) => distinct
    ? [{ studentId: "a", careDate: new Date("2026-12-13"), progress: "BETTER" }]
    : [{ studentId: "a", nextDueAt: due }, { studentId: "b", nextDueAt: due }] } });
  const careOf = await loadAdvisorCare(db, ["a", "b", "c"]);
  assert.deepEqual(careOf("a"), { nextFollowUpDueAt: due, lastTalkedAt: new Date("2026-12-13"), lastProgress: "BETTER" });
  assert.deepEqual([careOf("b").nextFollowUpDueAt, careOf("b").lastTalkedAt], [due, null]);
  assert.deepEqual(careOf("c"), { nextFollowUpDueAt: null, lastTalkedAt: null, lastProgress: null });
});

test("ประวัติบอกอาการเทียบครั้งก่อนและวันติดตาม", () => {
  assert.equal(advisorCareOutcome({ progress: "WORSE", nextDueAt: due, nextDoneAt: null }), "อาการแย่ลงกว่าครั้งก่อน · ติดตามอีกครั้ง 21 ธ.ค. 2569");
  assert.equal(advisorCareOutcome({ progress: null, nextDueAt: null, nextDoneAt: null }), "");
  assert.match(advisorCareOutcome({ progress: null, nextDueAt: due, nextDoneAt: new Date("2026-12-22") }), /ติดตามอีกครั้ง/);
  assert.equal(advisorCareOutcome({ progress: "BETTER", nextDueAt: due, nextDoneAt: new Date("2026-12-14") }), "อาการดีขึ้นกว่าครั้งก่อน");
});
