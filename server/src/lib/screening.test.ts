import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AssessmentInstrument, Prisma } from "@prisma/client";
import { fakeDb } from "../test-support/fake-prisma";
import { createScreeningAlerts } from "./screening";

async function alertsFor(score: number, instrument: AssessmentInstrument) {
  const alerts: any[] = [];
  const tx = fakeDb<Prisma.TransactionClient>({
    studentAdvisorAssignment: { findMany: async () => [{ advisor: { id: "advisor", email: null } }] },
    caseReferral: { findMany: async () => [] },
    alert: { createMany: async ({ data }) => { alerts.push(...data); return { count: data.length }; } },
  });
  const send = await createScreeningAlerts(tx, "assessment", "student", score, instrument);
  return { send, alerts };
}

describe("screening alerts by score", () => {
  it("SC-01 9Q ระดับปานกลางและสูง และ 8Q ที่มีคะแนน สร้างแจ้งเตือนตามระดับ", async () => {
    for (const [score, instrument, type] of [
      [5, "Q9", "ADVISOR_FOLLOW_UP"], [9, "Q9", "ADVISOR_FOLLOW_UP"], [10, "Q9", "HIGH_RISK_SCREENING"], [1, "Q8", "HIGH_RISK_SCREENING"],
    ] as const) {
      const { send, alerts } = await alertsFor(score, instrument);
      assert.equal(typeof send, "function");
      assert.deepEqual(alerts.map((a) => [a.recipientUserId, a.type, a.sourceId]), [["advisor", type, "assessment"]]);
    }
  });

  it("SC-02 คะแนนต่ำกว่าเกณฑ์หรือเครื่องมือคัดกรองเบื้องต้นไม่สร้างแจ้งเตือน", async () => {
    for (const [score, instrument] of [[4, "Q9"], [0, "Q8"], [2, "Q2"], [15, "ST5"]] as const) {
      const { send, alerts } = await alertsFor(score, instrument);
      assert.equal(send, undefined);
      assert.equal(alerts.length, 0);
    }
  });
});
