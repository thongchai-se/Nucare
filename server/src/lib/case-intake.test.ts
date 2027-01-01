import assert from "node:assert/strict";
import { test } from "node:test";
import { roomIntakeSchema, specialistIntakeSchema, staffIntakeSchema } from "./case-intake";

const base = { studentId: "s1", channel: "นักศึกษาโทรมา", reason: " เรื่องสมมติ " };

test("accepts a known channel and trims the reason", () => {
  assert.deepEqual(specialistIntakeSchema.parse(base), { ...base, reason: "เรื่องสมมติ" });
  assert.equal(specialistIntakeSchema.safeParse({ ...base, channel: "ขอความช่วยเหลือด่วนในระบบ" }).success, true);
  assert.equal(specialistIntakeSchema.safeParse({ ...base, channel: "อื่น" }).success, false);
  assert.equal(specialistIntakeSchema.safeParse({ ...base, reason: "  " }).success, false);
});

test("the browser cannot choose the owner, target or room student", () => {
  assert.equal(specialistIntakeSchema.safeParse({ ...base, acceptedByUserId: "x" }).success, false);
  assert.equal(staffIntakeSchema.safeParse({ ...base, destination: "SELF", target: "COUNSELING_CENTER" }).success, false);
  assert.equal(roomIntakeSchema.safeParse({ roomId: "r", reason: "x", studentId: "s1" }).success, false);
});

test("only cases sent to the specialist team can be urgent", () => {
  assert.equal(staffIntakeSchema.safeParse({ ...base, destination: "COUNSELING", isUrgent: true }).success, true);
  assert.equal(staffIntakeSchema.safeParse({ ...base, destination: "SELF", isUrgent: true }).success, false);
});
