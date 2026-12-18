import assert from "node:assert/strict";
import test from "node:test";
import {
  chatHoursSettingsSchema,
  CONSULTATION_LONG_WAIT_MS,
  formatChatServiceHours,
  getConsultationClosingSeconds,
  getConsultationPollDelay,
  getConsultationPollInterval,
  isLongConsultationWait,
  mergeConsultationSnapshot,
  type ConsultationMessage,
  type ConsultationSnapshot,
} from "./open-consultation";

const createdAt = new Date(0).toISOString();
const message = (sequence: number): ConsultationMessage => ({ sequence, author: "STUDENT", body: "ข้อความทดสอบ", createdAt });
const snapshot = (sequences: number[], hasEarlier = false): ConsultationSnapshot => ({
  room: { id: "room", mode: "ANONYMOUS", createdAt, joined: true, peerName: null, closing: null },
  nextRoom: null,
  messages: sequences.map(message),
  hasEarlier,
});

test("maintains ordered history for earlier and newer pages without losing the earlier-page flag", () => {
  const current = snapshot([3, 4], true);
  const newer = mergeConsultationSnapshot(current, snapshot([5]), { roomId: "room", after: 4 });
  assert.deepEqual(newer.messages.map(({ sequence }) => sequence), [3, 4, 5]);
  assert.equal(newer.hasEarlier, true);
  const all = mergeConsultationSnapshot(newer, snapshot([1, 2]), { roomId: "room", before: 3 });
  assert.deepEqual(all.messages.map(({ sequence }) => sequence), [1, 2, 3, 4, 5]);
  assert.equal(all.hasEarlier, false);
  const idle = mergeConsultationSnapshot(all, snapshot([]), { roomId: "room", after: 5 });
  assert.equal(idle.messages, all.messages);
});

test("clears conversation history when a room has been closed or replaced", () => {
  const current = snapshot([1], true);
  const closed = { ...snapshot([]), room: null };
  assert.deepEqual(mergeConsultationSnapshot(current, closed, { roomId: "room", after: 1 }), closed);
  const replacement = { ...snapshot([1]), room: { ...current.room!, id: "new-room" } };
  assert.deepEqual(mergeConsultationSnapshot(current, replacement, { roomId: "room", after: 1 }), replacement);
});

test("polls paired rooms fast enough to receive a short closing notice without speeding up the queue", () => {
  const active = snapshot([]);
  const empty = { ...active, room: null };
  const waiting = { ...active, room: { ...active.room!, joined: false } };
  assert.equal(getConsultationPollInterval("STUDENT", null), 15_000);
  assert.equal(getConsultationPollInterval("STUDENT", empty), null);
  assert.equal(getConsultationPollInterval("SPECIALIST", empty), 15_000);
  assert.equal(getConsultationPollInterval("STUDENT", waiting), 12_000);
  assert.equal(getConsultationPollInterval("STUDENT", active), 1_500);
  assert.equal(getConsultationPollInterval("SPECIALIST", active), 1_500);
});

test("backs off after failed polls and caps the delay at one minute", () => {
  assert.equal(getConsultationPollDelay(5_000, 0), 5_000);
  assert.equal(getConsultationPollDelay(5_000, 1), 10_000);
  assert.equal(getConsultationPollDelay(5_000, 2), 20_000);
  assert.equal(getConsultationPollDelay(5_000, 20), 60_000);
  assert.equal(getConsultationPollDelay(30_000, 2), 60_000);
});

test("counts down by the deadline, catches up after skipped ticks and stops at zero", () => {
  const deadline = 8_000;
  assert.equal(getConsultationClosingSeconds(deadline, 4_000), 4);
  assert.equal(getConsultationClosingSeconds(deadline, 6_301), 2);
  assert.equal(getConsultationClosingSeconds(deadline, 7_999), 1);
  assert.equal(getConsultationClosingSeconds(deadline, 8_000), 0);
  assert.equal(getConsultationClosingSeconds(deadline, 42_000), 0);
});

test("validates chat hours on the client with Zod and formats Thai service hours", () => {
  assert.equal(
    chatHoursSettingsSchema.safeParse({
      chatEnabled: true,
      chatDays: [1, 2, 3, 4, 5],
      chatStart: "08:30",
      chatEnd: "16:30",
    }).success,
    true,
  );
  assert.equal(
    chatHoursSettingsSchema.safeParse({
      chatEnabled: false,
      chatDays: [],
      chatStart: "08:30",
      chatEnd: "16:30",
    }).success,
    true,
  );
  assert.equal(
    chatHoursSettingsSchema.safeParse({
      chatEnabled: true,
      chatDays: [],
      chatStart: "08:30",
      chatEnd: "16:30",
    }).success,
    false,
  );
  assert.equal(
    chatHoursSettingsSchema.safeParse({
      chatEnabled: true,
      chatDays: [1],
      chatStart: "16:30",
      chatEnd: "08:30",
    }).success,
    false,
  );
  assert.equal(
    chatHoursSettingsSchema.safeParse({
      chatEnabled: true,
      chatDays: [1],
      chatStart: "08:30",
      chatEnd: "08:30",
    }).success,
    false,
  );

  assert.equal(
    formatChatServiceHours({ chatEnabled: true, chatDays: [1, 2, 3, 4, 5], chatStart: "08:30", chatEnd: "16:30" }),
    "จันทร์–ศุกร์ เวลา 08:30–16:30 น.",
  );
  assert.equal(
    formatChatServiceHours({ chatEnabled: true, chatDays: [1, 3, 5], chatStart: "09:00", chatEnd: "15:00" }),
    "จันทร์, พุธ, ศุกร์ เวลา 09:00–15:00 น.",
  );
  assert.equal(
    formatChatServiceHours({ chatEnabled: false, chatDays: [1, 2, 3, 4, 5], chatStart: "08:30", chatEnd: "16:30" }),
    "ปิดรับการเปิดห้องแชทชั่วคราว",
  );
});

test("flags unclaimed queue rooms only after waiting more than 10 minutes", () => {
  const start = Date.parse("2026-12-21T02:00:00.000Z");
  const waitingRoom = { joined: false, createdAt: "2026-12-21T02:00:00.000Z" };
  assert.equal(isLongConsultationWait(waitingRoom, start + CONSULTATION_LONG_WAIT_MS), false);
  assert.equal(isLongConsultationWait(waitingRoom, start + CONSULTATION_LONG_WAIT_MS + 1), true);
  assert.equal(isLongConsultationWait({ ...waitingRoom, joined: true }, start + CONSULTATION_LONG_WAIT_MS + 60_000), false);
  assert.equal(isLongConsultationWait(null, start + CONSULTATION_LONG_WAIT_MS + 60_000), false);
});
