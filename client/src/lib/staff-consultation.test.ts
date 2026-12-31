import assert from "node:assert/strict";
import { it } from "node:test";
import { consultationMessage, consultationState, MESSAGE_LIMIT } from "./staff-consultation";

it("describes a consultation from the side that is looking at it", () => {
  const waiting = { status: "WAITING_TEACHER" } as const;
  assert.equal(consultationState({ ...waiting, needsReply: true }, "TEACHER").label, "รอคุณตอบ");
  assert.equal(consultationState({ ...waiting, needsReply: false }, "STUDENT_DEVELOPMENT").label, "รออาจารย์");
  assert.equal(consultationState({ status: "WAITING_STUDENT_DEVELOPMENT", needsReply: false }, "TEACHER").label, "รองานพัฒนานักศึกษา");
  assert.equal(consultationState({ status: "CLOSED", needsReply: false }, "TEACHER").tone, "done");
});

it("accepts only a message with text and within the server limit", () => {
  assert.equal(consultationMessage.parse("  ช่วยดูแลต่อ "), "ช่วยดูแลต่อ");
  assert.equal(consultationMessage.safeParse("   ").success, false);
  assert.equal(consultationMessage.safeParse("ก".repeat(MESSAGE_LIMIT)).success, true);
  assert.equal(consultationMessage.safeParse("ก".repeat(MESSAGE_LIMIT + 1)).success, false);
});
