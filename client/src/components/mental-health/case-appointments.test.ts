import assert from "node:assert/strict";
import test from "node:test";
import { getScheduledAppointmentsByReferral } from "./case-appointments";
import type { MentalHealthAppointment } from "./types";

const cases = [
  { referralId: "case-a", studentId: "student-a" },
  { referralId: "case-b", studentId: "student-b" },
];

const scheduled: MentalHealthAppointment = {
  id: "appointment",
  referralId: "case-a",
  studentId: "student-a",
  studentName: "นิสิตตัวอย่าง",
  date: "2026-12-03",
  time: "13:00",
  location: "ห้องให้คำปรึกษา",
  note: "",
  status: "SCHEDULED",
};

test("shows the earliest scheduled appointment for the linked case", () => {
  const earlier = { ...scheduled, id: "earlier", time: "12:00" };
  const otherCase = { ...scheduled, id: "other", referralId: "case-b", studentId: "student-b" };
  const oldCase = { ...scheduled, id: "closed", referralId: "closed-case", time: "11:00" };

  assert.deepEqual(
    [...getScheduledAppointmentsByReferral(cases, [scheduled, earlier, oldCase, otherCase])],
    [["case-a", earlier], ["case-b", otherCase]],
  );
});

test("allows a new booking when a previous appointment is awaiting or has an outcome", () => {
  for (const status of ["AWAITING_OUTCOME", "COMPLETED", "CANCELLED", "NO_SHOW"] as const) {
    assert.equal(getScheduledAppointmentsByReferral(cases, [{ ...scheduled, status }]).size, 0);
  }
});

test("matches legacy appointments without a referral to the student's active case", () => {
  const legacy = { ...scheduled, referralId: null };
  const unmatched = { ...legacy, id: "unmatched", studentId: "student-c" };

  assert.deepEqual([...getScheduledAppointmentsByReferral(cases, [legacy, unmatched])], [["case-a", legacy]]);
});
