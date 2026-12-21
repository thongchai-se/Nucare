import assert from "node:assert/strict";
import { test } from "node:test";
import { buildIntakeRequest } from "./case-intake";

const form = { studentId: "s1", channel: "โทรศัพท์", destination: "SELF" as const, isUrgent: false, reason: " เรื่องสมมติ " };

test("asks for the first missing field", () => {
  const error = (result: ReturnType<typeof buildIntakeRequest>) => "error" in result ? result.error : "";
  assert.match(error(buildIntakeRequest({ kind: "specialist" }, { ...form, studentId: undefined })), /นักศึกษา/);
  assert.match(error(buildIntakeRequest({ kind: "staff", studentId: "s1" }, { ...form, channel: null })), /ช่องทาง/);
  assert.match(error(buildIntakeRequest({ kind: "room", roomId: "r" }, { ...form, channel: null, reason: "  " })), /เรื่อง/);
});

test("sends each kind of case to its own endpoint with only its own fields", () => {
  assert.deepEqual(buildIntakeRequest({ kind: "specialist" }, form), {
    url: "/api/mental-health/case-intakes", body: { studentId: "s1", channel: "โทรศัพท์", reason: "เรื่องสมมติ" },
  });
  const chosen = buildIntakeRequest({ kind: "specialist", studentId: "s9" }, { ...form, studentId: undefined });
  assert.equal("body" in chosen ? chosen.body.studentId : null, "s9");
  assert.deepEqual(buildIntakeRequest({ kind: "room", roomId: "r" }, { ...form, channel: null }), {
    url: "/api/mental-health/consultation-room/case", body: { roomId: "r", reason: "เรื่องสมมติ" },
  });
});

test("only cases handed to the specialist team can be urgent", () => {
  const body = (destination: "SELF" | "COUNSELING") => {
    const result = buildIntakeRequest({ kind: "staff", studentId: "s2" }, { ...form, destination, isUrgent: true });
    return "body" in result ? result.body : {};
  };
  assert.equal(body("SELF").isUrgent, false);
  assert.equal(body("COUNSELING").isUrgent, true);
  assert.equal(body("COUNSELING").studentId, "s2");
});
