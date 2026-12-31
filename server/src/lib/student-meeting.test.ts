import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canManageMeeting, cancelMeeting, meetingMessage, scheduleMeeting, scheduleMeetingSchema,
  type ScheduleMeetingInput,
} from "./student-meeting";

type Deps = NonNullable<Parameters<typeof scheduleMeeting>[3]>;
const now = new Date("2027-01-01T03:00:00.000Z");
const meetAt = new Date("2027-01-05T03:00:00.000Z");
const input: ScheduleMeetingInput = { studentId: "stu", meetAt, place: "ห้อง 101", channel: "BOTH" };

/** ฐานข้อมูลจำลองเท่าที่การนัดใช้ เก็บสิ่งที่ถูกเขียนไว้ตรวจ */
function fake({ current = null as null | { id: string; createdByUserId: string | null }, ownsCase = false, emailSent = true } = {}) {
  const log = { created: [] as unknown[], cancelled: [] as string[], closedAlerts: [] as string[], notified: [] as { channels: unknown }[] };
  const studentMeeting = {
    findFirst: async () => current && {
      ...current, createdBy: { name: "สมหญิง" }, meetAt, place: "ห้อง 101", notifyInApp: false, notifyEmail: true,
      student: { id: "stu", email: "stu@example.test" },
    },
    update: async ({ where }: { where: { id: string } }) => { log.cancelled.push(where.id); },
    create: async ({ data }: { data: unknown }) => { log.created.push(data); return { id: "new" }; },
  };
  const db = {
    user: { findFirst: async () => ({ id: "stu", email: "stu@example.test" }) },
    studentMeeting,
    caseReferral: { findMany: async () => (ownsCase ? [{ studentId: "stu" }] : []) },
    alert: { updateMany: async ({ where }: { where: { sourceId: string } }) => { log.closedAlerts.push(where.sourceId); } },
    $transaction: async (run: (tx: { studentMeeting: typeof studentMeeting }) => unknown) => run({ studentMeeting }),
  };
  const notify = async (value: { channels: unknown }) => {
    log.notified.push(value);
    return { alertId: "a", emailSent, emailSkipped: !emailSent };
  };
  return { log, deps: { db, notify } as unknown as Deps };
}

describe("student meeting", () => {
  it("SM-01 ตรวจรูปแบบคำขอ ช่องทางต้องเป็นค่าที่รองรับ และไม่รับช่องเกิน", () => {
    const body = { studentId: "stu", meetAt: meetAt.toISOString(), place: " ห้อง 101 ", channel: "EMAIL" };
    assert.equal(scheduleMeetingSchema.parse(body).place, "ห้อง 101");
    assert.equal(scheduleMeetingSchema.safeParse({ ...body, channel: "LINE" }).success, false);
    assert.equal(scheduleMeetingSchema.safeParse({ ...body, place: "  " }).success, false);
    assert.equal(scheduleMeetingSchema.safeParse({ ...body, createdByUserId: "x" }).success, false);
  });

  it("SM-02 นัดใหม่บันทึกช่องทางที่เลือกและแจ้งนักศึกษา", async () => {
    const { log, deps } = fake();
    const result = await scheduleMeeting("sd-1", { ...input, channel: "EMAIL" }, now, deps);
    assert.deepEqual(result, { ok: true, meetingId: "new", emailFailed: false });
    assert.deepEqual(log.notified[0].channels, { inApp: false, email: true });
    assert.equal(log.cancelled.length, 0);
  });

  it("SM-03 เวลาที่ผ่านมาแล้วถูกปฏิเสธ ไม่บันทึกและไม่แจ้ง", async () => {
    const { log, deps } = fake();
    const result = await scheduleMeeting("sd-1", { ...input, meetAt: now }, now, deps);
    assert.equal(result.ok, false);
    assert.equal(log.created.length + log.notified.length, 0);
  });

  it("SM-04 คนอื่นนัดไว้แล้วและเราไม่ใช่ผู้รับเคส ตอบ 409", async () => {
    const { log, deps } = fake({ current: { id: "old", createdByUserId: "sd-2" } });
    const result = await scheduleMeeting("sd-1", input, now, deps);
    assert.equal(!result.ok && result.status, 409);
    assert.equal(log.created.length, 0);
  });

  it("SM-05 เลื่อนนัดของตนเอง ยกเลิกนัดเดิมและปิดแจ้งเตือนเดิม", async () => {
    const { log, deps } = fake({ current: { id: "old", createdByUserId: "sd-1" } });
    await scheduleMeeting("sd-1", input, now, deps);
    assert.deepEqual(log.cancelled, ["old"]);
    assert.deepEqual(log.closedAlerts, ["old"]);
    assert.equal(log.created.length, 1);
  });

  it("SM-06 เลือกอีเมลแต่ส่งไม่ได้ บอกผู้นัด", async () => {
    const { deps } = fake({ emailSent: false });
    const result = await scheduleMeeting("sd-1", input, now, deps);
    assert.equal(result.ok && result.emailFailed, true);
  });

  it("SM-07 ยกเลิกได้เฉพาะผู้นัดหรือผู้รับเคส และแจ้งทางช่องทางเดิม", async () => {
    const other = fake({ current: { id: "old", createdByUserId: "sd-2" } });
    const denied = await cancelMeeting("sd-1", "old", now, other.deps);
    assert.equal(!denied.ok && denied.status, 403);
    assert.equal(other.log.cancelled.length, 0);

    const owner = fake({ current: { id: "old", createdByUserId: "sd-2" }, ownsCase: true });
    assert.equal((await cancelMeeting("sd-1", "old", now, owner.deps)).ok, true);
    assert.deepEqual(owner.log.notified[0].channels, { inApp: false, email: true });
  });

  it("SM-08 ข้อความมีวันเวลาและสถานที่ ไม่มีเรื่องที่คุย", () => {
    const content = meetingMessage("new", meetAt, "ห้อง 101");
    assert.match(content.email.text, /10:00 น\.[\s\S]*ห้อง 101/);
    assert.equal(canManageMeeting(null, "sd-1", false), true);
    assert.equal(canManageMeeting("sd-2", "sd-1", false), false);
  });
});
