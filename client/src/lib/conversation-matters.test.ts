import assert from "node:assert/strict";
import { it } from "node:test";
import { conversationMatters } from "./conversation-matters";

const now = new Date("2026-12-30T05:00:00Z");
const alert = (id: string, extra = {}) => ({
  id, type: "BEHAVIOR_REPORTED", sourceType: "BehaviorRecord", priority: "MEDIUM", status: "OPEN",
  studentId: "s", message: "ขาดเรียน", reporterName: "อ.ก", ...extra,
});
const request = (id: string, status: string, extra = {}) => ({
  id, studentId: "s", status, preferredChannel: "ONLINE", scheduledAt: null as string | null, topic: "เรื่องเรียน", ...extra,
});
const list = (alerts: ReturnType<typeof alert>[], consultations: ReturnType<typeof request>[], origin?: { kind: "consultation"; id: string }) =>
  conversationMatters({ studentId: "s", alerts, consultations, origin, now });

it("offers only this student's open matters", () => {
  const matters = list([
    alert("open"), alert("ack", { status: "ACKNOWLEDGED" }), alert("closed", { status: "CLOSED" }), alert("other", { studentId: "x" }),
    alert("notice", { type: "ADVISOR_FOLLOW_UP", sourceType: "ConsultationRequest" }),
  ], [request("await", "AWAITING_OUTCOME"), request("pending", "PENDING"), request("accepted", "ACCEPTED"), request("message", "ACCEPTED", { preferredChannel: "MESSAGE" }), request("other", "AWAITING_OUTCOME", { studentId: "x" })]);
  assert.deepEqual(matters.map(({ id }) => id), ["open", "ack", "await", "message"]);
});

it("offers a future appointment only when the form was opened from it", () => {
  const future = request("future", "SCHEDULED", { scheduledAt: "2026-12-31T05:00:00Z" });
  const past = request("past", "SCHEDULED", { scheduledAt: "2026-12-30T04:00:00Z" });
  assert.deepEqual(list([], [future, past]).map(({ id }) => id), ["past"]);
  assert.deepEqual(list([], [future, past], { kind: "consultation", id: "future" }).map(({ id }) => id), ["future", "past"]);
});

it("names who will read the reply, and nobody for AI chat signals", () => {
  const matters = list([
    alert("teacher"), alert("unnamed", { reporterName: null }),
    alert("chat", { type: "ADVISOR_FOLLOW_UP", sourceType: "StudentWellnessTrend", priority: "CRITICAL", reporterName: null }),
  ], []);
  assert.deepEqual(matters.map(({ reporter }) => reporter), ["อ.ก", "ข้อสังเกตจากอาจารย์", null]);
});
