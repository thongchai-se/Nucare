import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Prisma } from "@prisma/client";
import {
  claimConsultationReminder, CONSULTATION_NOTICE_SOURCE, CONSULTATION_STAFF_SOURCE, notifyStaffOfConsultation, releaseUnavailableTeacherRequest,
} from "./consultation-reminder";
import { getEmailProvider } from "./email";
import { HOUR_MS, isReminderDue } from "./escalation-config";

const now = new Date("2026-12-20T09:00:00Z");
const hoursAgo = (hours: number) => new Date(+now - hours * HOUR_MS);
const user = (id: string) => ({ id, name: `ชื่อ ${id}`, email: `${id}@example.invalid` });

function fixture(input: { request?: object | null; released?: object[] }) {
  const created: Prisma.AlertCreateManyInput[] = [];
  const alertUpdates: unknown[] = [];
  let cancelledOffers = 0;
  const tx = {
    $queryRaw: async () => [],
    consultationRequest: {
      findFirst: async ({ where }: Prisma.ConsultationRequestFindFirstArgs) => {
        assert.equal(where?.status, "PENDING");
        return input.request === null ? null : {
          studentId: "student", createdAt: hoursAgo(25),
          alert: { id: "alert", escalationCount: 0, lastEscalatedAt: null },
          teacher: user("teacher"), student: user("student"), ...input.request,
        };
      },
      updateManyAndReturn: async () => input.released ?? [],
    },
    consultationScheduleOffer: { updateMany: async () => { cancelledOffers++; return { count: 1 }; } },
    alert: {
      update: async ({ data }: Prisma.AlertUpdateArgs) => { alertUpdates.push(data); },
      updateMany: async ({ data }: Prisma.AlertUpdateManyArgs) => { alertUpdates.push(data); return { count: 1 }; },
      createMany: async ({ data }: { data: Prisma.AlertCreateManyInput[] }) => { created.push(...data); return { count: data.length }; },
    },
    user: { findMany: async () => [user("staff")], findFirst: async () => user("student") },
  } as unknown as Prisma.TransactionClient;
  return { tx, created, alertUpdates, offers: () => cancelledOffers };
}

describe("reminder timing", () => {
  it("counts from the last reminder, then keeps going weekly after three", () => {
    const item = { createdAt: hoursAgo(100), escalationCount: 1, lastEscalatedAt: hoursAgo(23) };
    assert.equal(isReminderDue(item, 24 * HOUR_MS, now), false);
    assert.equal(isReminderDue({ ...item, lastEscalatedAt: hoursAgo(24) }, 24 * HOUR_MS, now), true);
    assert.equal(isReminderDue({ ...item, escalationCount: 3, lastEscalatedAt: hoursAgo(99) }, 24 * HOUR_MS, now), false);
    assert.equal(isReminderDue({ ...item, escalationCount: 3, lastEscalatedAt: hoursAgo(168) }, 24 * HOUR_MS, now), true);
    assert.equal(isReminderDue({ ...item, escalationCount: 9, lastEscalatedAt: hoursAgo(167) }, 24 * HOUR_MS, now), false);
  });
});

describe("telling the student development team about a new request", () => {
  it("names the student and the teacher in the system only, and keeps names out of the email", async (t) => {
    const mails: { subject: string; text: string }[] = [];
    t.mock.method(getEmailProvider(), "send", async (mail: { subject: string; text: string }) => { mails.push(mail); return { ok: true as const }; });
    const { tx, created } = fixture({});
    const { send, staffIds } = await notifyStaffOfConsultation(tx, { id: "request", student: user("student"), teacher: user("teacher") });
    await send();
    assert.deepEqual(staffIds, ["staff"]);
    assert.deepEqual(created.map((alert) => [alert.recipientUserId, alert.sourceType, alert.sourceId]), [["staff", CONSULTATION_NOTICE_SOURCE, "request"]]);
    assert.match(`${created[0].title}${created[0].message}`, /ชื่อ student.*ชื่อ teacher/);
    assert.equal(mails.length, 1);
    assert.doesNotMatch(`${mails[0].subject}${mails[0].text}`, /ชื่อ/);
  });
});

describe("consultation requests nobody has answered", () => {
  it("reminds only the teacher the first time", async () => {
    const { tx, created, alertUpdates } = fixture({});
    assert.ok(await claimConsultationReminder(tx, "request", now));
    assert.equal(created.length, 0);
    assert.deepEqual(alertUpdates, [{
      status: "OPEN", acknowledgedAt: null, priority: "HIGH", escalationCount: 1, lastEscalatedAt: now,
    }]);
  });

  it("tells staff and the student the second time, with no name in any email", async (t) => {
    const mails: { subject: string; text: string }[] = [];
    t.mock.method(getEmailProvider(), "send", async (mail: { subject: string; text: string }) => { mails.push(mail); return { ok: true as const }; });
    const { tx, created } = fixture({ request: { alert: { id: "alert", escalationCount: 1, lastEscalatedAt: hoursAgo(24) } } });
    const send = await claimConsultationReminder(tx, "request", now);
    await send?.();
    assert.deepEqual(created.map((alert) => [alert.recipientUserId, alert.sourceType]), [
      ["staff", CONSULTATION_STAFF_SOURCE], ["student", "ConsultationRequest"],
    ]);
    assert.equal(mails.length, 3);
    for (const mail of mails) assert.doesNotMatch(`${mail.subject}${mail.text}`, /ชื่อ/);
  });

  it("shows staff again in the weekly phase without telling the student twice", async () => {
    const { tx, created, alertUpdates } = fixture({ request: { alert: { id: "alert", escalationCount: 3, lastEscalatedAt: hoursAgo(168) } } });
    assert.ok(await claimConsultationReminder(tx, "request", now));
    assert.deepEqual(created.map((alert) => alert.recipientUserId), ["staff"]);
    assert.deepEqual(alertUpdates.at(-1), { status: "CLOSED", closedAt: now });
  });

  it("does nothing when answered or not yet due", async () => {
    assert.equal(await claimConsultationReminder(fixture({ request: null }).tx, "request", now), undefined);
    assert.equal(await claimConsultationReminder(fixture({ request: { createdAt: hoursAgo(5) } }).tx, "request", now), undefined);
  });
});

describe("requests whose teacher has left", () => {
  it("frees the student and tells both sides", async () => {
    const { tx, created, alertUpdates, offers } = fixture({
      released: [{ studentId: "student", alertId: "alert", student: { name: "ชื่อสมมติ" } }],
    });
    assert.ok(await releaseUnavailableTeacherRequest(tx, "request", now));
    assert.equal(offers(), 1);
    assert.deepEqual(alertUpdates, [{ status: "CLOSED", closedAt: now }]);
    assert.deepEqual(created.map(({ recipientUserId }) => recipientUserId), ["staff", "student"]);
  });

  it("leaves everything alone when the request was already closed", async () => {
    const { tx, created, offers } = fixture({});
    assert.equal(await releaseUnavailableTeacherRequest(tx, "request", now), undefined);
    assert.equal(created.length + offers(), 0);
  });
});
