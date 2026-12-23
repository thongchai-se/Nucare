import assert from "node:assert/strict";
import { test } from "node:test";
import { canStudentCancelConsultation } from "./student-dashboard";

test("นักศึกษายกเลิกคำขอที่ยังรอ และนัดที่ยืนยันแล้วก่อนถึงเวลา", () => {
  const now = Date.parse("2027-01-10T03:00:00.000Z");
  const before = "2027-01-10T03:01:00.000Z";
  assert.equal(canStudentCancelConsultation({ status: "PENDING", scheduledAt: null }, now), true);
  assert.equal(canStudentCancelConsultation({ status: "ACCEPTED", scheduledAt: null }, now), true);
  assert.equal(canStudentCancelConsultation({ status: "SCHEDULED", scheduledAt: before }, now), true);
  assert.equal(canStudentCancelConsultation({ status: "SCHEDULED", scheduledAt: "2027-01-10T03:00:00.000Z" }, now), false);
  assert.equal(canStudentCancelConsultation({ status: "SCHEDULED", scheduledAt: null }, now), false);
  for (const status of ["AWAITING_OUTCOME", "CANCEL_REQUESTED", "CLOSED", "CANCELLED"] as const) {
    assert.equal(canStudentCancelConsultation({ status, scheduledAt: before }, now), false, status);
  }
});
