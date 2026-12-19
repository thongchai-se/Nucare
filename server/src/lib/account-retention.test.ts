import assert from "node:assert/strict";
import { test } from "node:test";
import { Role } from "@prisma/client";
import {
  accountRetentionCutoff, accountStatusData, expiredStudentAccountWhere, scheduledDeletionDate, upcomingDeletionWhere,
} from "./account-retention";

const now = new Date("2026-12-18T10:00:00.000Z");

test("deactivation date is set only when an open account closes and is cleared on reopening", () => {
  assert.deepEqual(accountStatusData(false, true, now), { isActive: false, deactivatedAt: now });
  assert.deepEqual(accountStatusData(false, false, now), { isActive: false });
  assert.deepEqual(accountStatusData(true, false, now), { isActive: true, deactivatedAt: null });
});

test("deletion is scheduled two calendar years after closing and only for closed students", () => {
  const closed = { role: Role.STUDENT, isActive: false, deactivatedAt: now };
  assert.equal(scheduledDeletionDate(closed)?.toISOString(), "2028-12-18T10:00:00.000Z");
  assert.equal(scheduledDeletionDate({ ...closed, isActive: true }), null);
  assert.equal(scheduledDeletionDate({ ...closed, role: Role.ADVISOR }), null);
  assert.equal(scheduledDeletionDate({ ...closed, deactivatedAt: null }), null);
  assert.equal(accountRetentionCutoff(now).toISOString(), "2024-12-18T10:00:00.000Z");
});

test("deletion scope requires a closed student-only account without open care", () => {
  const cutoff = accountRetentionCutoff(now);
  assert.deepEqual(expiredStudentAccountWhere(cutoff), {
    role: "STUDENT", additionalRoles: { isEmpty: true }, employeeId: null, isActive: false,
    deactivatedAt: { lte: cutoff },
    studentConsultationRequests: { none: { status: { in: ["PENDING", "ACCEPTED", "SCHEDULED"] } } },
    mentalHealthAppointmentsAsStudent: { none: { status: "SCHEDULED" } },
    studentReferrals: { none: { status: { not: "CLOSED" } } },
    studentEmergencyCases: { none: { status: { not: "RESOLVED" } } },
  });
  assert.deepEqual(upcomingDeletionWhere(now).deactivatedAt, { lte: new Date("2025-01-17T10:00:00.000Z") });
});
