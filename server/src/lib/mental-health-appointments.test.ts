import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Prisma } from "@prisma/client";
import { markPastAppointmentsAwaitingOutcome, nextAppointmentDayStart } from "./appointment-lifecycle";
import {
  buildScheduledAt,
  serializeMentalHealthAppointment,
  splitScheduledAt,
} from "./mental-health-appointments";

describe("mental-health appointments helpers", () => {
  it("MHA-01 buildScheduledAt accepts valid date and time", () => {
    const scheduledAt = buildScheduledAt("2026-10-22", "14:30");
    assert.ok(scheduledAt);
    assert.equal(scheduledAt.toISOString(), "2026-10-22T07:30:00.000Z");
  });

  it("MHA-02 buildScheduledAt rejects invalid inputs", () => {
    assert.equal(buildScheduledAt("22-10-2026", "14:30"), null);
    assert.equal(buildScheduledAt("2026-10-22", "2pm"), null);
    assert.equal(buildScheduledAt("", "14:30"), null);
    assert.equal(buildScheduledAt("2026-02-30", "14:30"), null);
  });

  it("MHA-03 splitScheduledAt round-trips local parts", () => {
    const scheduledAt = buildScheduledAt("2026-10-22", "09:05");
    assert.ok(scheduledAt);
    assert.deepEqual(splitScheduledAt(scheduledAt), { date: "2026-10-22", time: "09:05" });
  });

  it("MHA-04 serializeMentalHealthAppointment maps student-safe DTO fields", () => {
    const scheduledAt = buildScheduledAt("2026-10-22", "10:00");
    assert.ok(scheduledAt);

    const dto = serializeMentalHealthAppointment({
      id: "apt-1",
      studentId: "stu-1",
      scheduledAt,
      location: "ห้องให้คำปรึกษา 2",
      note: "นำบัตรนักศึกษามาด้วย",
      status: "SCHEDULED",
      referralId: "ref-1",
      student: { name: "นักศึกษา ทดสอบ" },
      mentalHealthUser: { name: "นักจิตวิทยา ก" },
    });

    assert.equal(dto.id, "apt-1");
    assert.equal(dto.studentName, "นักศึกษา ทดสอบ");
    assert.equal(dto.date, "2026-10-22");
    assert.equal(dto.time, "10:00");
    assert.equal(dto.location, "ห้องให้คำปรึกษา 2");
    assert.equal(dto.note, "นำบัตรนักศึกษามาด้วย");
    assert.equal(dto.providerName, "นักจิตวิทยา ก");
  });
});

describe("appointment rollover at Bangkok midnight", () => {
  it("identifies the next midnight and keeps current-day appointments scheduled", async () => {
    const midnight = new Date("2026-11-30T17:00:00.000Z");
    const oneMsBefore = new Date(midnight.getTime() - 1);
    assert.deepEqual(nextAppointmentDayStart(oneMsBefore), midnight);
    assert.equal(nextAppointmentDayStart(midnight).toISOString(), "2026-12-01T17:00:00.000Z");

    const appointmentAt = new Date("2026-11-30T08:00:00.000Z");
    const consultations = [{ id: "advisor", status: "SCHEDULED", scheduledAt: appointmentAt, alertId: "alert" },
      { id: "old", status: "CANCELLED", scheduledAt: appointmentAt, alertId: null },
      { id: "attended", status: "CLOSED", scheduledAt: appointmentAt, alertId: null }];
    const specialties = [{ referralId: "referral", status: "SCHEDULED", scheduledAt: appointmentAt }, { status: "NO_SHOW", scheduledAt: appointmentAt },
      { status: "SCHEDULED", scheduledAt: midnight }];
    let relatedWrites = 0;
    type Rollover = { where: { status: string; scheduledAt: { lt: Date } }; data: { status: string } };
    const transition = (items: { status: string; scheduledAt: Date }[], command: Rollover) => items.filter((item) => {
      if (item.status !== command.where.status || item.scheduledAt >= command.where.scheduledAt.lt) return false;
      assert.deepEqual(command.data, { status: "AWAITING_OUTCOME" });
      item.status = command.data.status;
      return true;
    });
    const tx = {
      consultationRequest: { updateManyAndReturn: async (command: Rollover) => transition(consultations, command) },
      mentalHealthAppointment: { updateManyAndReturn: async (command: Rollover) => transition(specialties, command) },
      consultationScheduleOffer: { updateMany: async (command: unknown) => {
        assert.deepEqual(command, { where: { requestId: { in: ["advisor"] }, status: "PENDING" }, data: { status: "CANCELLED" } });
        relatedWrites++;
      } },
      mentalHealthScheduleOffer: { updateMany: async (command: unknown) => {
        assert.deepEqual(command, { where: { referralId: { in: ["referral"] }, status: "PENDING" }, data: { status: "CANCELLED" } });
        relatedWrites++;
      } },
    } as unknown as Prisma.TransactionClient;
    await markPastAppointmentsAwaitingOutcome(tx, oneMsBefore);
    assert.equal(consultations[0].status, "SCHEDULED");
    assert.equal(specialties[0].status, "SCHEDULED");
    await markPastAppointmentsAwaitingOutcome(tx, midnight);
    await markPastAppointmentsAwaitingOutcome(tx, midnight);
    assert.deepEqual(consultations.map(({ status }) => status), ["AWAITING_OUTCOME", "CANCELLED", "CLOSED"]);
    assert.deepEqual(specialties.map(({ status }) => status), ["AWAITING_OUTCOME", "NO_SHOW", "SCHEDULED"]);
    assert.equal(consultations[0].scheduledAt, appointmentAt);
    assert.equal(relatedWrites, 2);
  });
});
