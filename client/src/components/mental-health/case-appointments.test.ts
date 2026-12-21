import assert from "node:assert/strict";
import test from "node:test";
import { getAppointmentsByReferral, getAvailableOutcomes, getUnlistedAlerts } from "./case-appointments";
import type { MentalHealthAlert, MentalHealthAppointment } from "./types";

const cases = [
  { referralId: "case-a", studentId: "student-a" },
  { referralId: "case-b", studentId: "student-b" },
];

const scheduled: MentalHealthAppointment = {
  id: "appointment",
  referralId: "case-a",
  studentId: "student-a",
  studentName: "นักศึกษาตัวอย่าง",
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
    [...getAppointmentsByReferral(cases, [scheduled, earlier, oldCase, otherCase])],
    [["case-a", earlier], ["case-b", otherCase]],
  );
});

test("allows a new booking when a previous appointment is awaiting or has an outcome", () => {
  for (const status of ["AWAITING_OUTCOME", "COMPLETED", "CANCELLED", "NO_SHOW"] as const) {
    assert.equal(getAppointmentsByReferral(cases, [{ ...scheduled, status }]).size, 0);
  }
});

test("matches legacy appointments without a referral to the student's active case", () => {
  const legacy = { ...scheduled, referralId: null };
  const unmatched = { ...legacy, id: "unmatched", studentId: "student-c" };

  assert.deepEqual([...getAppointmentsByReferral(cases, [legacy, unmatched])], [["case-a", legacy]]);
});

test("finds appointments awaiting an outcome without mixing in scheduled ones", () => {
  const awaiting = { ...scheduled, id: "awaiting", status: "AWAITING_OUTCOME" as const };
  assert.deepEqual([...getAppointmentsByReferral(cases, [scheduled, awaiting], "AWAITING_OUTCOME")], [["case-a", awaiting]]);
});

test("only allows cancelling before the appointment day", () => {
  assert.deepEqual(getAvailableOutcomes(scheduled, "2026-12-02"), ["CANCELLED"]);
  for (const today of ["2026-12-03", "2026-12-04"]) {
    assert.deepEqual(getAvailableOutcomes(scheduled, today), ["COMPLETED", "NO_SHOW", "CANCELLED"]);
  }
});

test("hides only the alerts whose request is already listed on the page", () => {
  const alert = (id: string, type: string, sourceId: string | null): MentalHealthAlert => ({
    id, type, sourceId, priority: "HIGH", title: "", message: "", status: "OPEN", createdAt: "2026-12-03T00:00:00Z",
  });
  const alerts = [
    alert("listed-sos", "SOS_OPENED", "sos"),
    alert("other-sos", "SOS_OPENED", "gone"),
    alert("listed-referral", "REFERRAL_RECEIVED", "referral"),
    alert("screening", "HIGH_RISK_SCREENING", "sos"),
    alert("no-source", "SOS_OPENED", null),
  ];
  assert.deepEqual(
    getUnlistedAlerts(alerts, [{ id: "sos" }], [{ id: "referral" }]).map(({ id }) => id),
    ["other-sos", "screening", "no-source"],
  );
});
