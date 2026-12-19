import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MentalHealthAppointmentStatus } from "@prisma/client";
import { canUpdateMentalHealthAppointmentStatus } from "./mental-health-appointment-status";

describe("mental-health appointment status", () => {
  it("MHA-S01 จาก SCHEDULED ไป COMPLETED / NO_SHOW / CANCELLED ได้", () => {
    assert.equal(
      canUpdateMentalHealthAppointmentStatus(
        MentalHealthAppointmentStatus.SCHEDULED,
        MentalHealthAppointmentStatus.COMPLETED
      ),
      true
    );
    assert.equal(
      canUpdateMentalHealthAppointmentStatus(
        MentalHealthAppointmentStatus.SCHEDULED,
        MentalHealthAppointmentStatus.NO_SHOW
      ),
      true
    );
    assert.equal(
      canUpdateMentalHealthAppointmentStatus(
        MentalHealthAppointmentStatus.SCHEDULED,
        MentalHealthAppointmentStatus.CANCELLED
      ),
      true
    );
  });

  it("MHA-S02 จากสถานะจบแล้วเปลี่ยนต่อไม่ได้", () => {
    assert.equal(
      canUpdateMentalHealthAppointmentStatus(
        MentalHealthAppointmentStatus.COMPLETED,
        MentalHealthAppointmentStatus.CANCELLED
      ),
      false
    );
    assert.equal(
      canUpdateMentalHealthAppointmentStatus(
        MentalHealthAppointmentStatus.CANCELLED,
        MentalHealthAppointmentStatus.SCHEDULED
      ),
      false
    );
  });
});

it("เจ้าของนัดรอบันทึกผลเปลี่ยนสถานะได้ครั้งเดียว ผู้เชี่ยวชาญคนอื่นไม่มีสิทธิ์", async (context) => {
  const row = {
    id: "appointment", mentalHealthUserId: "owner", studentId: "student",
    status: "AWAITING_OUTCOME" as MentalHealthAppointmentStatus,
    scheduledAt: new Date("2026-01-01T00:00:00Z"), student: { name: "Student", email: null },
    mentalHealthUser: { name: "Specialist" }, location: "Room", referralId: null, note: null,
  };
  const tx = {
    consultationRequest: { updateManyAndReturn: async () => [] },
    mentalHealthAppointment: {
      updateManyAndReturn: async () => [],
      findUnique: async () => row,
      update: async ({ where, data }: { where: unknown; data: Partial<typeof row> }) => {
        assert.deepEqual(where, { id: row.id, mentalHealthUserId: "owner", status: "AWAITING_OUTCOME" });
        return Object.assign(row, data);
      },
    },
    auditLog: { create: async () => ({}) },
    alert: { create: async () => ({ id: "notice" }) },
  };
  const shared = globalThis as typeof globalThis & { prisma?: unknown };
  const original = shared.prisma;
  shared.prisma = { ...tx, $transaction: async (run: (db: typeof tx) => Promise<unknown>) => run(tx) };
  context.after(() => { shared.prisma = original; });
  const { updateMentalHealthAppointmentStatus } = await import("../controllers/mental-health.controller");
  const update = async (userId: string, status: MentalHealthAppointmentStatus) => {
    const req = {
      user: { userId, role: "MENTAL_HEALTH", roles: ["MENTAL_HEALTH"] },
      params: { appointmentId: row.id }, body: { status }, ip: "127.0.0.1",
    } as unknown as import("express").Request;
    const res = { statusCode: 0, status(code: number) { this.statusCode = code; return this; }, json() {} };
    await updateMentalHealthAppointmentStatus(req, res as unknown as import("express").Response);
    return res.statusCode;
  };
  for (const outcome of ["COMPLETED", "NO_SHOW", "CANCELLED"] as const) {
    row.status = "AWAITING_OUTCOME";
    assert.equal(await update("other", outcome), 403);
    assert.equal(row.status, "AWAITING_OUTCOME");
    assert.equal(await update("owner", outcome), 200);
    assert.equal(row.status, outcome);
    assert.equal(await update("owner", outcome), 400);
  }
  assert.equal(canUpdateMentalHealthAppointmentStatus("AWAITING_OUTCOME", "SCHEDULED"), false);
  assert.equal(canUpdateMentalHealthAppointmentStatus("AWAITING_OUTCOME", "AWAITING_OUTCOME"), false);
});
