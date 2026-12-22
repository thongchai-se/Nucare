import assert from "node:assert/strict";
import { test } from "node:test";
import { reminderWindow } from "./appointment-reminder";

test("ช่วงเตือนคือวันพรุ่งนี้ตามเวลาไทย และเริ่ม 8 โมงเช้า", () => {
  const tomorrow = { gte: new Date("2026-12-21T00:00:00+07:00"), lt: new Date("2026-12-22T00:00:00+07:00") };
  assert.equal(reminderWindow(new Date("2026-12-20T00:10:00+07:00")), null);
  assert.equal(reminderWindow(new Date("2026-12-20T07:59:00+07:00")), null);
  assert.deepEqual(reminderWindow(new Date("2026-12-20T08:00:00+07:00")), tomorrow);
  assert.deepEqual(reminderWindow(new Date("2026-12-20T23:59:00+07:00")), tomorrow);
});
