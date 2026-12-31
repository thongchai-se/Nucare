import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Prisma } from "@prisma/client";
import { fakeDb } from "../test-support/fake-prisma";
import { advanceFollowUpAfterSession, followUpDueFrom } from "./case-follow-up";

const now = new Date("2026-12-20T09:00:00Z");
const session = new Date("2026-12-18T09:00:00Z");

async function advance(referral: object | null, sessionDate = session) {
  const writes: any[] = [];
  const tx = fakeDb<Prisma.TransactionClient>({ caseReferral: {
    findUnique: async () => referral,
    update: async (args) => { writes.push(args); return {}; },
  } });
  await advanceFollowUpAfterSession(tx, "case", sessionDate, now);
  return writes;
}

describe("follow-up after a session", () => {
  it("CF-10 เลื่อนกำหนดจากวันที่พบจริง และวันในอนาคตนับจากวันนี้", async () => {
    const [write] = await advance({ followUpDays: 7, followUpDueAt: null });
    assert.deepEqual(write, { where: { id: "case" }, data: { followUpDueAt: followUpDueFrom(session, 7) } });
    const [future] = await advance({ followUpDays: 7, followUpDueAt: null }, new Date("2027-02-01T00:00:00Z"));
    assert.deepEqual(future.data.followUpDueAt, followUpDueFrom(now, 7));
  });

  it("CF-11 ไม่ดึงกำหนดให้เร็วขึ้น และเคสที่ไม่มีรอบติดตามไม่เปลี่ยน", async () => {
    assert.deepEqual(await advance({ followUpDays: 7, followUpDueAt: followUpDueFrom(now, 90) }), []);
    assert.deepEqual(await advance({ followUpDays: null, followUpDueAt: null }), []);
    assert.deepEqual(await advance(null), []);
  });
});
