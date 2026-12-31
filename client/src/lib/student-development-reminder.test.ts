import assert from "node:assert/strict";
import { it } from "node:test";
import { buildReminderMessage, filteredReminderRecipients, formatRoundName, getReminderDeliveryFeedback } from "./student-development-reminder";

it("names only the questionnaires the recipient still has to do", () => {
  const first = formatRoundName({ surveyTitle: "แบบ ก", label: "ภาคปลาย" });
  assert.equal(first, "แบบ ก · ภาคปลาย");
  assert.match(buildReminderMessage([first]), /เพื่อทำแบบประเมิน “แบบ ก · ภาคปลาย” หาก/);
  assert.match(buildReminderMessage([first, "แบบ ข"]), /“แบบ ก · ภาคปลาย” และ “แบบ ข”/);
  assert.match(buildReminderMessage([]), /เพื่อทำแบบประเมินที่ยังค้างอยู่ หาก/);
});

it("limits a bulk reminder to the filtered list", () => {
  const students = [{ id: "a" }, { id: "b" }];
  assert.equal(filteredReminderRecipients(students, { year: "ALL", keyword: "  " }), null);
  assert.deepEqual(filteredReminderRecipients(students, { year: "2", keyword: "" }), ["a", "b"]);
  assert.deepEqual(filteredReminderRecipients(students, { year: "ALL", keyword: "สม" }), ["a", "b"]);
  assert.deepEqual(filteredReminderRecipients([], { year: "2", keyword: "" }), []);
});

it("shows partial success when the app alert was created but email was skipped", () => {
  const result = getReminderDeliveryFeedback({ inAppSentCount: 2, emailSentCount: 0, emailUnsentCount: 2 });
  assert.equal(result.tone, "info");
  assert.match(result.message, /แจ้งในแอป 2 ราย/);
  assert.match(result.message, /อีเมลไม่ได้ส่ง 2 ราย/);
});

it("shows an error for an email-only request when nothing was sent", () => {
  const result = getReminderDeliveryFeedback({ inAppSentCount: 0, emailSentCount: 0, emailUnsentCount: 1 });
  assert.equal(result.tone, "error");
  assert.match(result.message, /อีเมลไม่ได้ส่ง 1 ราย/);
});

it("reports that the email provider accepted the message", () => {
  const result = getReminderDeliveryFeedback({ inAppSentCount: 0, emailSentCount: 1, emailUnsentCount: 0 });
  assert.equal(result.tone, "success");
  assert.match(result.message, /ผู้ให้บริการรับอีเมล 1 ฉบับ/);
});
