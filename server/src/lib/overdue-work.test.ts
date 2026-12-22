import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Role, type Prisma } from "@prisma/client";
import { DAY_MS } from "./escalation-config";
import { claimOverdueReminder, nextOverdueCount, ownCaseId, type OverdueItem } from "./overdue-work";

const now = new Date("2026-12-20T09:00:00Z");
const daysAgo = (days: number) => new Date(+now - days * DAY_MS);
const owner = { id: "owner", name: "ผู้ดูแล", email: null, isActive: true, role: Role.MENTAL_HEALTH, additionalRoles: [] };
const item: OverdueItem = {
  kind: "CASE_IDLE", id: "case", since: daysAgo(15), student: { id: "student", name: "ชื่อสมมติ", studentId: null },
  owner, team: Role.MENTAL_HEALTH, remind: true,
};

function fixture(last: { escalationCount: number; lastEscalatedAt: Date } | null = null) {
  const created: Prisma.AlertCreateManyInput[] = [];
  const tx = {
    $queryRaw: async () => [],
    alert: {
      findFirst: async () => last,
      updateMany: async () => ({ count: 1 }),
      createMany: async ({ data }: { data: Prisma.AlertCreateManyInput[] }) => { created.push(...data); return { count: data.length }; },
    },
    user: {
      findMany: async ({ where }: Prisma.UserFindManyArgs) =>
        [{ id: JSON.stringify(where).includes('"MENTAL_HEALTH"') ? "team" : "staff", email: null }],
    },
  } as unknown as Prisma.TransactionClient;
  return { tx, created };
}

describe("overdue work", () => {
  it("links only to cases the staff team owns", () => {
    assert.equal(ownCaseId({ kind: "CASE_IDLE", id: "case", team: Role.STUDENT_DEVELOPMENT }), "case");
    assert.equal(ownCaseId({ kind: "CASE_IDLE", id: "case", team: Role.MENTAL_HEALTH }), null);
    assert.equal(ownCaseId({ kind: "CONSULTATION_UNANSWERED", id: "request", team: Role.STUDENT_DEVELOPMENT }), null);
  });

  it("reminds at once, then weekly, and starts over after progress", () => {
    const since = daysAgo(30);
    assert.equal(nextOverdueCount(since, null, now), 1);
    assert.equal(nextOverdueCount(since, { escalationCount: 1, lastEscalatedAt: daysAgo(6) }, now), null);
    assert.equal(nextOverdueCount(since, { escalationCount: 5, lastEscalatedAt: daysAgo(7) }, now), 6);
    assert.equal(nextOverdueCount(daysAgo(3), { escalationCount: 5, lastEscalatedAt: daysAgo(40) }, now), 1);
  });

  it("tells the owner first and adds staff from the second week", async () => {
    const first = fixture();
    await claimOverdueReminder(first.tx, item, now);
    assert.deepEqual(first.created.map((row) => row.recipientUserId), ["owner"]);
    const second = fixture({ escalationCount: 1, lastEscalatedAt: daysAgo(7) });
    await claimOverdueReminder(second.tx, item, now);
    assert.deepEqual(second.created.map((row) => row.recipientUserId), ["owner", "staff"]);
    const early = fixture({ escalationCount: 1, lastEscalatedAt: daysAgo(1) });
    assert.deepEqual(await claimOverdueReminder(early.tx, item, now), []);
    assert.equal(early.created.length, 0);
  });

  it("goes to the team when the owner is gone or nobody has accepted", async () => {
    for (const change of [{ ...owner, isActive: false }, null]) {
      const { tx, created } = fixture();
      await claimOverdueReminder(tx, { ...item, owner: change }, now);
      assert.deepEqual(created.map((row) => row.recipientUserId), ["team"]);
    }
  });
});
