import assert from "node:assert/strict";
import { test } from "node:test";
import { followUpDaysOf, recordedAppointment } from "./advisor-follow-up";

const now = new Date("2027-01-01T05:00:00Z");
const format = (value: string) => value;

test("เลือกนัดพบหรือส่งต่อแล้วยังมีวันติดตามสำรอง", () => {
  assert.deepEqual([followUpDaysOf("FOLLOW_UP", 30), followUpDaysOf("APPOINTMENT", 30), followUpDaysOf("REFER", 14), followUpDaysOf("DONE", 7)], [30, 7, 7, undefined]);
});

test("เติมช่องทางและวันที่จากนัดให้เอง ตามวันในไทย", () => {
  const past = recordedAppointment({ id: "r", scheduledAt: "2026-12-30T18:00:00Z", preferredChannel: "PHONE" }, now, format);
  assert.deepEqual([past?.date, past?.contactType, past?.past], ["2026-12-31", "โทรศัพท์", true]);
  const early = recordedAppointment({ id: "r", scheduledAt: "2027-01-04T03:00:00Z", preferredChannel: "IN_PERSON" }, now, format);
  assert.deepEqual([early?.date, early?.past], ["2027-01-01", false]);
  assert.equal(recordedAppointment({ id: "r", scheduledAt: null, preferredChannel: "MESSAGE" }, now, format), undefined);
  assert.equal(recordedAppointment(undefined, now, format), undefined);
});
