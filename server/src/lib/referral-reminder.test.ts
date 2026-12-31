import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Prisma } from "@prisma/client";
import { getEmailProvider } from "./email";
import { HOUR_MS } from "./escalation-config";
import { claimReferralReminder, isReferralReminderDue, referralReminderInterval } from "./referral-reminder";

const now = new Date("2026-12-20T09:00:00Z");
const hoursAgo = (hours: number) => new Date(+now - hours * HOUR_MS);
const user = (id: string) => ({ id, email: `${id}@example.invalid` });

function fixture(input: {
  referral?: object | null;
  last?: { escalationCount: number; lastEscalatedAt: Date };
  team?: ReturnType<typeof user>[];
  declined?: string[];
}) {
  const created: Prisma.AlertCreateManyInput[] = [];
  let closed = 0;
  let cleared = 0;
  const referral = input.referral === null ? null : {
    studentId: "student", advisorId: "advisor", target: "COUNSELING_CENTER", isUrgent: false, createdAt: hoursAgo(25),
    student: { name: "ชื่อสมมติ" }, declines: (input.declined ?? []).map((userId) => ({ userId })), ...input.referral,
  };
  const tx = {
    $queryRaw: async () => [],
    caseReferral: {
      findFirst: async ({ where }: Prisma.CaseReferralFindFirstArgs) => {
        assert.equal(where?.status, "PENDING");
        assert.deepEqual(where?.advisorId, { not: null });
        return referral;
      },
    },
    alert: {
      findFirst: async () => input.last ?? null,
      updateMany: async () => { closed++; return { count: 1 }; },
      createMany: async ({ data }: { data: Prisma.AlertCreateManyInput[] }) => { created.push(...data); return { count: data.length }; },
    },
    user: {
      findFirst: async () => user("advisor"),
      findMany: async ({ where }: Prisma.UserFindManyArgs) => {
        return JSON.stringify(where).includes('"ADMIN"') ? [user("admin")] : input.team ?? [user("mh")];
      },
    },
    caseReferralDecline: { deleteMany: async () => { cleared++; return { count: 1 }; } },
  } as unknown as Prisma.TransactionClient;
  return { tx, created, closedCount: () => closed, clearedCount: () => cleared };
}

describe("referred cases nobody has accepted", () => {
  it("urgent cases wait less than ordinary ones", () => {
    assert.equal(referralReminderInterval(true), 4 * HOUR_MS);
    assert.equal(referralReminderInterval(false), 24 * HOUR_MS);
    assert.equal(isReferralReminderDue({ isUrgent: true, createdAt: hoursAgo(4) }, null, now), true);
    assert.equal(isReferralReminderDue({ isUrgent: false, createdAt: hoursAgo(4) }, null, now), false);
  });

  it("counts from the last reminder, then keeps going weekly after three", () => {
    const referral = { isUrgent: false, createdAt: hoursAgo(100) };
    assert.equal(isReferralReminderDue(referral, { escalationCount: 1, lastEscalatedAt: hoursAgo(23) }, now), false);
    assert.equal(isReferralReminderDue(referral, { escalationCount: 2, lastEscalatedAt: hoursAgo(24) }, now), true);
    assert.equal(isReferralReminderDue(referral, { escalationCount: 3, lastEscalatedAt: hoursAgo(99) }, now), false);
    assert.equal(isReferralReminderDue(referral, { escalationCount: 3, lastEscalatedAt: hoursAgo(168) }, now), true);
  });

  it("reminds the team and the sender, with no student detail in any message", async (t) => {
    const mails: string[] = [];
    t.mock.method(getEmailProvider(), "send", async ({ to, subject, text }: Record<string, string>) => {
      mails.push(`${to} ${subject} ${text}`);
      return { ok: true };
    });
    const { tx, created, closedCount } = fixture({ referral: { isUrgent: true } });
    const send = await claimReferralReminder(tx, "case", now);
    assert.deepEqual(created.map((row) => [row.recipientUserId, row.type]), [
      ["mh", "REFERRAL_RECEIVED"], ["advisor", "ADVISOR_FOLLOW_UP"],
    ]);
    assert.match(created[1].title, /ชื่อสมมติ/);
    assert.equal(created[0].escalationCount, 1);
    assert.equal(created[0].isEscalation, true);
    assert.equal(closedCount(), 1);
    assert.equal(mails.length, 0);
    await send?.();
    assert.equal(mails.length, 2);
    assert.doesNotMatch(mails.join(" "), /student|case|ชื่อสมมติ/);
  });

  it("skips people who declined while someone else can still accept", async () => {
    const { tx, created, clearedCount } = fixture({ team: [user("mh"), user("mh2")], declined: ["mh"] });
    await claimReferralReminder(tx, "case", now);
    assert.deepEqual(created.map((row) => row.recipientUserId), ["mh2", "advisor"]);
    assert.equal(clearedCount(), 0);
  });

  it("puts the case back in the queue when everyone left has declined, and tells an admin", async () => {
    const { tx, created, clearedCount } = fixture({ team: [user("mh")], declined: ["mh", "former"] });
    await claimReferralReminder(tx, "case", now);
    assert.deepEqual(created.map((row) => row.recipientUserId), ["mh", "admin", "advisor"]);
    assert.equal(clearedCount(), 1);
  });

  it("tells an admin when the team has no active member", async () => {
    const { tx, created } = fixture({ team: [] });
    await claimReferralReminder(tx, "case", now);
    assert.deepEqual(created.map((row) => row.recipientUserId), ["admin", "advisor"]);
  });

  it("does nothing once accepted or before the deadline", async () => {
    for (const input of [{ referral: null }, { referral: { createdAt: hoursAgo(23) } }]) {
      const { tx, created } = fixture(input);
      assert.equal(await claimReferralReminder(tx, "case", now), undefined);
      assert.equal(created.length, 0);
    }
  });
});

it("reminds only the team when the sender is no longer active", async (t) => {
  t.mock.method(getEmailProvider(), "send", async () => ({ ok: true as const }));
  const { tx, created } = fixture({});
  (tx.user as unknown as { findFirst: () => Promise<null> }).findFirst = async () => null;
  await claimReferralReminder(tx, "case", now);
  assert.deepEqual(created.map((row) => row.recipientUserId), ["mh"]);
});
