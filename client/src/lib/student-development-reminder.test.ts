import assert from "node:assert/strict";
import { it } from "node:test";
import { getReminderDeliveryFeedback } from "./student-development-reminder";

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
