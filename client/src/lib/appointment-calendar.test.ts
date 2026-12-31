import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAppointmentMonthWeeks, getAppointmentDateKey, groupConfirmedStudentAppointments, shiftAppointmentMonth } from "./appointment-calendar";
import type { StudentConsultationRequest } from "./student-dashboard";

test("lists confirmed appointments from both teams, in Bangkok date and time order", () => {
  const advisor = { id: "advisor", status: "SCHEDULED", scheduledAt: "2026-12-31T18:00:00Z" } as StudentConsultationRequest;
  const mentalHealth = { id: "specialist", scheduledAt: "2026-12-31T17:10:00Z", location: null, providerName: "ทีมสุขภาพจิต" };
  const earlier = { ...mentalHealth, id: "earlier", scheduledAt: "2026-12-31T16:59:00Z" };
  const pending = { ...advisor, id: "pending", status: "PENDING" } as const;
  const past = { ...advisor, id: "past", status: "AWAITING_OUTCOME" } as const;
  const invalid = { ...advisor, id: "invalid", scheduledAt: "invalid" };
  const byDay = groupConfirmedStudentAppointments([advisor, pending, past, invalid], [mentalHealth, earlier]);

  assert.deepEqual([...byDay], [
    ["2026-12-31", [{ kind: "mh", appointment: earlier }]],
    ["2027-01-01", [{ kind: "mh", appointment: mentalHealth }, { kind: "consult", request: advisor }]],
  ]);
  assert.equal(groupConfirmedStudentAppointments([], []).size, 0);
});

test("groups appointments by Bangkok date across UTC midnight and rejects invalid dates", () => {
  assert.equal(getAppointmentDateKey("2026-12-31T16:59:00Z"), "2026-12-31");
  assert.equal(getAppointmentDateKey("2026-12-31T17:00:00Z"), "2027-01-01");
  assert.equal(getAppointmentDateKey("2027-01-01T00:15:00+07:00"), "2027-01-01");
  assert.equal(getAppointmentDateKey(null), null);
  assert.equal(getAppointmentDateKey("invalid"), null);
});

test("moves across year boundaries in both directions", () => {
  assert.equal(shiftAppointmentMonth("2026-12", 1), "2027-01");
  assert.equal(shiftAppointmentMonth("2027-01", -1), "2026-12");
});

test("aligns weekdays and includes February 29 only in a leap year", () => {
  const weeks = buildAppointmentMonthWeeks("2024-02");
  assert.deepEqual(weeks[0], [null, null, null, null, 1, 2, 3]);
  assert.deepEqual(weeks.at(-1), [25, 26, 27, 28, 29, null, null]);
  assert.equal(buildAppointmentMonthWeeks("2026-02").flat().filter(Boolean).length, 28);
});

test("renders all six weeks when the end of the month requires them", () => {
  const weeks = buildAppointmentMonthWeeks("2026-08");
  assert.equal(weeks.length, 6);
  assert.deepEqual(weeks.at(-1), [30, 31, null, null, null, null, null]);
});

test("นัดพบจากงานพัฒนานักศึกษาขึ้นในวันตามเวลาไทย", () => {
  const byDay = groupConfirmedStudentAppointments([], [], [
    { id: "m1", scheduledAt: "2027-01-04T18:00:00.000Z", location: "ห้อง 101" },
  ]);
  assert.deepEqual([...byDay.keys()], ["2027-01-05"]);
  assert.equal(byDay.get("2027-01-05")?.[0].kind, "staff");
});
