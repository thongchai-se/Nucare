import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { remindUpcomingAppointments } from "./appointment-reminder";
import { getEmailProvider } from "./email";
import { logger } from "./logger";

const now = new Date("2026-12-20T09:00:00+07:00");
const scheduledAt = new Date("2026-12-21T10:00:00+07:00");
const student = { id: "student", email: "student@example.invalid" };

describe("appointment reminder run", () => {
  it("AR-10 เตือนนัดอาจารย์และผู้เชี่ยวชาญ ข้ามนัดที่ยกเลิกหรือแจ้งแล้ว และทำต่อเมื่อรายการหนึ่งล้ม", async (t) => {
    const mails: string[] = [];
    const errors: unknown[] = [];
    t.mock.method(getEmailProvider(), "send", async ({ to, text }: { to: string; text: string }) => { mails.push(`${to} ${text}`); return { ok: true as const }; });
    t.mock.method(logger, "error", (name: string) => errors.push(name));
    const alerts: any[] = [];
    useFakePrisma(t, {
      consultationRequest: {
        findMany: async () => [{ id: "ok" }, { id: "cancelled" }, { id: "broken" }],
        findFirst: async ({ where }) => {
          if (where.id === "broken") throw new Error("synthetic");
          return where.id === "ok" ? { scheduledAt, scheduleLocation: " ห้องตัวอย่าง ", teacher: { id: "teacher", name: "อาจารย์ ตัวอย่าง" }, student } : null;
        },
      },
      mentalHealthAppointment: {
        findMany: async () => [{ id: "visit" }, { id: "informed" }],
        findFirst: async () => ({ scheduledAt, location: null, mentalHealthUser: { id: "mh", name: "ผู้เชี่ยวชาญ ตัวอย่าง" }, student }),
      },
      alert: {
        findFirst: async ({ where }) => where.sourceId === "informed" ? { id: "a" } : null,
        createMany: async ({ data }) => { alerts.push(...data); return { count: data.length }; },
      },
    });
    await remindUpcomingAppointments(now);
    assert.deepEqual(alerts.map((a) => [a.sourceType, a.sourceId, a.recipientUserId]), [
      ["ConsultationRequest", "ok", "student"], ["MentalHealthAppointment", "visit", "student"],
    ]);
    assert.match(alerts[0].message, /อาจารย์ ตัวอย่าง · ห้องตัวอย่าง$/);
    assert.match(alerts[1].message, /ผู้เชี่ยวชาญ ตัวอย่าง$/);
    assert.deepEqual(errors, ["appointment.reminder_failed"]);
    assert.equal(mails.length, 2);
    assert.doesNotMatch(mails.join(" "), /ตัวอย่าง/);
  });

  it("AR-11 อ่านครบทุกหน้าเมื่อมีนัดเกินหนึ่งร้อยรายการ", async (t) => {
    const pages: any[] = [];
    let locked = 0;
    useFakePrisma(t, {
      consultationRequest: {
        findMany: async (args) => {
          pages.push(args);
          return args.cursor ? [{ id: "last" }] : Array.from({ length: 100 }, (_, index) => ({ id: `r${index}` }));
        },
        findFirst: async () => { locked++; return null; },
      },
      mentalHealthAppointment: { findMany: async () => [] },
    });
    await remindUpcomingAppointments(now);
    assert.equal(locked, 101);
    assert.deepEqual([pages[1].cursor, pages[1].skip], [{ id: "r99" }, 1]);
  });

  it("AR-12 ก่อน 8 โมงเช้าไม่อ่านนัดเลย", async (t) => {
    useFakePrisma(t, { consultationRequest: {}, mentalHealthAppointment: {} });
    await assert.doesNotReject(remindUpcomingAppointments(new Date("2026-12-20T07:00:00+07:00")));
  });
});
