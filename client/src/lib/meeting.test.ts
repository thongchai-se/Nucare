import assert from "node:assert/strict";
import test from "node:test";
import { toBangkokDateTime, toMeetingPayload, type MeetingFormValues } from "./meeting";

const now = new Date("2027-01-01T03:00:00.000Z");
const values: MeetingFormValues = { date: "2027-01-05", time: "10:00", place: " ห้อง 101 ", channel: "BOTH" };

test("วันเวลาที่กรอกถือเป็นเวลาไทย และตัดช่องว่างของสถานที่", () => {
  assert.deepEqual(toMeetingPayload(values, now), {
    ok: true, payload: { meetAt: "2027-01-05T03:00:00.000Z", place: "ห้อง 101", channel: "BOTH" },
  });
  assert.deepEqual(toBangkokDateTime("2027-01-05T03:00:00.000Z"), { date: "2027-01-05", time: "10:00" });
});

test("ช่องว่างหรือเวลาที่ผ่านไปแล้วบอกสิ่งที่ต้องแก้", () => {
  const message = (patch: Partial<MeetingFormValues>) => {
    const result = toMeetingPayload({ ...values, ...patch }, now);
    return result.ok ? "" : result.message;
  };
  assert.equal(message({ date: "" }), "เลือกวันที่");
  assert.equal(message({ time: "" }), "เลือกเวลา");
  assert.equal(message({ place: "  " }), "ระบุสถานที่");
  assert.equal(message({ date: "2026-12-31" }), "เลือกวันและเวลาที่ยังมาไม่ถึง");
});
