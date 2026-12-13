import assert from "node:assert/strict";
import test from "node:test";
import { serializeOpenConsultationRoom } from "./open-consultation";
import { shouldSkipTrafficLogPath } from "./traffic-log";

test("anonymous consultation DTO contains no participant account fields", () => {
  const row = {
    id: "room-1", mode: "ANONYMOUS" as const, studentId: "student-secret", specialistId: "staff-secret", createdAt: new Date(0),
    expiresAt: new Date(3_500), closingBy: "SPECIALIST" as const,
  };
  assert.deepEqual(serializeOpenConsultationRoom(row, "Known name", new Date(1_300)), {
    id: "room-1", mode: "ANONYMOUS", createdAt: row.createdAt, joined: true, peerName: null,
    closing: { author: "SPECIALIST", endsAt: row.expiresAt, remainingMs: 2_200 },
  });
});

test("identified consultation DTO reveals a name only once both participants are paired", () => {
  const room = { id: "room-1", mode: "IDENTIFIED" as const, createdAt: new Date(0), specialistId: null, expiresAt: new Date(20_000), closingBy: null };
  assert.equal(serializeOpenConsultationRoom(room, "Known name").peerName, null);
  assert.equal(serializeOpenConsultationRoom(room, "Known name").closing, null);
  assert.equal(serializeOpenConsultationRoom({ ...room, specialistId: "staff" }, "Known name").peerName, "Known name");
});

test("dedicated consultation routes are excluded from account-linked traffic logs", () => {
  assert.equal(shouldSkipTrafficLogPath("/api/student/consultation-room?roomId=room"), true);
  assert.equal(shouldSkipTrafficLogPath("/api/mental-health/consultation-room/messages"), true);
  assert.equal(shouldSkipTrafficLogPath("/api/mental-health/consultation-room/queue-status"), true);
  assert.equal(shouldSkipTrafficLogPath("/api/student/consultation-requests"), false);
});
