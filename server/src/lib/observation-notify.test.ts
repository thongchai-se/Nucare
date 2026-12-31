import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Prisma } from "@prisma/client";
import { HOUR_MS } from "./escalation-config";
import { claimObservationReminder, observationSavedMessage } from "./observation-notify";

const now = new Date("2026-12-20T09:00:00Z");
const hoursAgo = (hours: number) => new Date(+now - hours * HOUR_MS);
const copy = (id: string, data: object = {}, isActive = true) => ({
  id: `alert-${id}`, status: "OPEN", escalationCount: 0, lastEscalatedAt: null,
  recipient: { id, email: `${id}@example.invalid`, isActive }, ...data,
});

function fixture(copies: object[], createdAt = hoursAgo(25)) {
  const created: Prisma.AlertCreateManyInput[] = [];
  const updates: unknown[] = [];
  const tx = {
    $queryRaw: async () => [],
    behaviorRecord: { findFirst: async () => ({
      id: "record", studentId: "student", instructorId: "reporter", category: "การเรียน", details: "ข้อความสมมติ",
      createdAt, student: { name: "ชื่อสมมติ" },
    }) },
    alert: {
      findMany: async () => copies,
      updateMany: async ({ data }: Prisma.AlertUpdateManyArgs) => { updates.push(data); return { count: 1 }; },
      createMany: async ({ data }: { data: Prisma.AlertCreateManyInput[] }) => { created.push(...data); return { count: data.length }; },
    },
    user: { findMany: async () => [{ id: "staff", email: null }] },
  } as unknown as Prisma.TransactionClient;
  return { tx, created, updates };
}

describe("severe observations nobody has taken", () => {
  it("reminds the advisor first and adds staff the second time", async () => {
    const first = fixture([copy("advisor")]);
    assert.ok(await claimObservationReminder(first.tx, "record", now));
    assert.equal(first.created.length, 0);
    assert.deepEqual(first.updates, [{ escalationCount: 1, lastEscalatedAt: now }]);

    const second = fixture([copy("advisor", { escalationCount: 1, lastEscalatedAt: hoursAgo(24) })]);
    assert.ok(await claimObservationReminder(second.tx, "record", now));
    assert.deepEqual(second.created.map((alert) => [alert.recipientUserId, alert.escalationCount]), [["staff", 2]]);
  });

  it("goes to staff at once when the advisor has left", async () => {
    const { tx, created } = fixture([copy("advisor", {}, false)]);
    assert.ok(await claimObservationReminder(tx, "record", now));
    assert.deepEqual(created.map(({ recipientUserId }) => recipientUserId), ["staff"]);
  });

  it("does not add a second copy for staff who already have one", async () => {
    const { tx, created } = fixture([copy("staff", { escalationCount: 2, lastEscalatedAt: hoursAgo(24) })]);
    assert.ok(await claimObservationReminder(tx, "record", now));
    assert.equal(created.length, 0);
  });

  it("stops once anyone has taken it, before the time, or after three reminders", async () => {
    for (const { tx, updates } of [
      fixture([copy("a"), copy("b", { status: "ACKNOWLEDGED" })]),
      fixture([copy("a")], hoursAgo(5)),
      fixture([copy("a", { escalationCount: 3, lastEscalatedAt: hoursAgo(90) })]),
      fixture([]),
    ]) {
      assert.equal(await claimObservationReminder(tx, "record", now), undefined);
      assert.equal(updates.length, 0);
    }
  });
});

it("tells the reporter who really received the observation", () => {
  assert.match(observationSavedMessage({ notifiedAdvisorCount: 1, notifiedStaffCount: 0 }), /ที่ปรึกษาของนักศึกษาแล้ว/);
  assert.match(observationSavedMessage({ notifiedAdvisorCount: 0, notifiedStaffCount: 2 }), /งานพัฒนานักศึกษาดูแล/);
  assert.match(observationSavedMessage({ notifiedAdvisorCount: 0, notifiedStaffCount: 0 }), /ยังไม่มีผู้รับเรื่อง/);
});

it("does not remind about a record that is gone or not severe enough", async () => {
  const tx = {
    $queryRaw: async () => [],
    behaviorRecord: { findFirst: async ({ where }: Prisma.BehaviorRecordFindFirstArgs) => {
      assert.equal(where?.severity, "HIGH");
      return null;
    } },
  } as unknown as Prisma.TransactionClient;
  assert.equal(await claimObservationReminder(tx, "record", now), undefined);
});
