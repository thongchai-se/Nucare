import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { fakeDb } from "../test-support/fake-prisma";
import { ADVISOR_APPOINTMENT_TOPIC, advisorAppointmentSchema, createAdvisorAppointment } from "./advisor-appointment";

const now = new Date("2026-12-20T02:00:00Z");
const at = new Date("2026-12-22T03:00:00Z");
const input = { advisorId: "advisor", studentId: "student", scheduledAt: at, scheduleLocation: "ห้อง 101", channel: "IN_PERSON" as const };

function setup(options: { open?: object; busy?: Date; specialist?: number } = {}) {
  const created: any[] = [];
  const db = fakeDb<PrismaClient>({
    consultationRequest: {
      findFirst: async () => options.open ?? null,
      findMany: async () => options.busy ? [{ id: "other", scheduledAt: options.busy }] : [],
      count: async () => 0,
      create: async ({ data }) => { created.push(data); return { id: "request" }; },
    },
    mentalHealthAppointment: { count: async () => options.specialist ?? 0 },
    auditLog: { create: async () => ({}) },
  });
  return { db, created };
}

test("นัดก่อนได้ เป็นคำขอที่นัดแล้วและบอกว่าอาจารย์เป็นคนนัด", async () => {
  const { db, created } = setup({ specialist: 1 });
  assert.deepEqual(await createAdvisorAppointment(db, input, now), { ok: true, requestId: "request", overlapsOther: true });
  assert.deepEqual([created[0].status, created[0].topic, created[0].teacherKind, created[0].scheduledAt], ["SCHEDULED", ADVISOR_APPOINTMENT_TOPIC, "ADVISOR", at]);
});

test("ไม่นัดซ้ำ ไม่ทับเวลานัดอื่น และไม่นัดย้อนหลัง", async () => {
  for (const [options, changed, status] of [[{ open: { id: "x" } }, {}, 409], [{ busy: new Date(+at + 30 * 60_000) }, {}, 409], [{}, { scheduledAt: now }, 400]] as const) {
    const { db, created } = setup(options);
    const result = await createAdvisorAppointment(db, { ...input, ...changed }, now);
    assert.deepEqual([result.ok, "status" in result && result.status, created.length], [false, status, 0]);
  }
});

test("ต้องระบุเวลา สถานที่ และวิธีพบที่รองรับ", () => {
  const body = { scheduledAt: "2026-12-22T10:00:00+07:00", scheduleLocation: "ห้อง 101", channel: "PHONE" };
  assert.equal(advisorAppointmentSchema.safeParse(body).success, true);
  for (const changed of [{ scheduleLocation: " " }, { channel: "MESSAGE" }, { scheduledAt: "พรุ่งนี้" }, { studentId: "x" }]) {
    assert.equal(advisorAppointmentSchema.safeParse({ ...body, ...changed }).success, false);
  }
});
