import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { resetEmailProviderCache } from "./email";
import { prisma } from "./prisma";
import { notifyStudent, STUDENT_UPDATE_SOURCES, studentUpdateEmail, unreadStudentUpdateWhere } from "./student-notification";

const update = {
  actorUserId: "staff", sourceType: "CaseReferral" as const, sourceId: "referral",
  title: "ผู้เชี่ยวชาญรับคำขอปรึกษาแล้ว", message: "ข้อความในระบบ",
};

describe("student notifications", () => {
  const originalCreate = prisma.alert.create;
  const env = { ...process.env };
  const replaceCreate = (create: (input: { data: Record<string, unknown> }) => Promise<{ id: string }>) => {
    (prisma.alert as unknown as { create: typeof create }).create = create;
  };
  beforeEach(() => { process.env.EMAIL_PROVIDER = "disabled"; resetEmailProviderCache(); });
  afterEach(() => {
    (prisma.alert as { create: unknown }).create = originalCreate;
    process.env.EMAIL_PROVIDER = env.EMAIL_PROVIDER ?? "disabled";
    process.env.CLIENT_ORIGIN = env.CLIENT_ORIGIN ?? "";
    resetEmailProviderCache();
  });

  it("SN-01 email is neutral and links to the configured public origin", () => {
    process.env.CLIENT_ORIGIN = "https://nucare.example,https://other.example";
    const email = studentUpdateEmail();
    assert.match(email.text, /https:\/\/nucare\.example\/student$/);
    assert.doesNotMatch(`${email.subject} ${email.text}`, /ปรึกษา|สุขภาพ|จิต|ผู้เชี่ยวชาญ|อาจารย์|นัด|ประเมิน|เคส/);
  });

  it("SN-02 creates exactly one alert and succeeds when email is not configured", async () => {
    const rows: Array<Record<string, unknown>> = [];
    replaceCreate(async ({ data }) => { rows.push(data); return { id: "alert" }; });
    await notifyStudent({ id: "student", email: "student@example.test" }, update);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].recipientUserId, "student");
    assert.equal(rows[0].studentId, "student");
    assert.equal(rows[0].sourceType, "CaseReferral");
  });

  it("SN-03 a storage failure never fails the staff action", async () => {
    replaceCreate(async () => { throw new Error("database unavailable"); });
    await assert.doesNotReject(notifyStudent({ id: "student", email: null }, update));
  });

  it("SN-04 unread scope is the student's own open updates without survey reminders", () => {
    const where = unreadStudentUpdateWhere("student");
    assert.equal(where.recipientUserId, "student");
    assert.equal(where.status, "OPEN");
    assert.deepEqual(where.sourceType, { in: [...STUDENT_UPDATE_SOURCES] });
    assert.ok(!(STUDENT_UPDATE_SOURCES as readonly string[]).includes("SurveyWave"));
  });
});
