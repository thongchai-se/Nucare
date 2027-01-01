import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Prisma } from "@prisma/client";
import { fakeDb } from "../test-support/fake-prisma";
import { followUpDueFrom, recordVisitFollowUp, VISIT_CONTACT, visitFollowUpSchema } from "./case-follow-up";

const now = new Date("2026-12-20T09:00:00Z");
const session = new Date("2026-12-18T09:00:00Z");
const scope = { referralId: "case", target: "COUNSELING_CENTER", actorUserId: "me" } as const;

async function visit(referral: object | null, changed: object = {}) {
  const cases: any[] = [];
  const entries: any[] = [];
  const tx = fakeDb<Prisma.TransactionClient>({
    $queryRaw: async () => [],
    caseReferral: { findFirst: async () => referral, update: async (args: any) => { cases.push(args); return {}; } },
    caseFollowUp: { create: async (args: any) => { entries.push(args.data); return { id: args.data.id }; } },
  });
  const result = await recordVisitFollowUp(tx, scope, {
    careRecordId: "note", sessionDate: session, careLevel: "RED", followUpDays: 7, outcome: "มาตามนัด", ...changed,
  }, now);
  return { result, due: cases[0]?.data.followUpDueAt, cases, entries };
}
const fresh = { id: "case", careLevel: null, followUpDays: null, followUpDueAt: null };

describe("follow-up after a session", () => {
  it("CF-10 ตั้งสีและนับรอบจากวันที่พบจริง วันในอนาคตนับจากวันนี้", async () => {
    const { due, cases, entries } = await visit(fresh);
    assert.deepEqual(due, followUpDueFrom(session, 7));
    assert.equal(cases[0].data.careLevel, "RED");
    assert.deepEqual([entries[0].id, entries[0].contactType, entries[0].outcome, entries[0].symptoms], ["note", VISIT_CONTACT, "มาตามนัด", null]);
    assert.deepEqual((await visit(fresh, { sessionDate: new Date("2027-02-01T00:00:00Z") })).due, followUpDueFrom(now, 7));
  });

  it("CF-11 สีและรอบเดิมไม่ดึงกำหนดให้เร็วขึ้น แต่เปลี่ยนสีแล้วใช้รอบใหม่ทันที", async () => {
    const later = followUpDueFrom(now, 20);
    assert.deepEqual((await visit({ ...fresh, careLevel: "RED", followUpDays: 7, followUpDueAt: later })).due, later);
    assert.deepEqual((await visit({ ...fresh, careLevel: "YELLOW", followUpDays: 90, followUpDueAt: later })).due, followUpDueFrom(session, 7));
    assert.equal((await visit({ ...fresh, careLevel: "RED", followUpDays: 7, followUpDueAt: later }, { careLevel: "GREEN", followUpDays: null })).due, null);
  });

  it("CF-12 เคสที่ไม่ได้ดูแลหรือปิดแล้วไม่บันทึก และรอบต้องตรงกับสี", async () => {
    const { result, cases, entries } = await visit(null);
    assert.deepEqual([result, cases, entries], [null, [], []]);
    const valid = { careLevel: "RED", followUpDays: 7, outcome: "มาตามนัด" };
    assert.equal(visitFollowUpSchema.safeParse(valid).success, true);
    for (const changed of [{ followUpDays: 90 }, { followUpDays: null }, { careLevel: "GREEN" }, { outcome: " " }, { note: "ลับ" }]) {
      assert.equal(visitFollowUpSchema.safeParse({ ...valid, ...changed }).success, false);
    }
  });
});
