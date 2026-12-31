import assert from "node:assert/strict";
import { test } from "node:test";
import { emailAudienceLabel, emailBlastBadge, emailBlastDraftSchema } from "./email-blasts";
import { privacyReasonSchema, privacyStatusLabel } from "./privacy-requests";

test("a finished email round with failures is never labelled as fully sent", () => {
  assert.equal(emailBlastBadge({ status: "COMPLETED", failedCount: 0 }).label, "ส่งแล้ว");
  assert.equal(emailBlastBadge({ status: "COMPLETED", failedCount: 1 }).label, "ส่งไม่ครบ");
  assert.equal(emailBlastBadge({ status: "SENDING", failedCount: 1 }).label, "กำลังส่ง");
  assert.equal(emailBlastBadge({ status: "STALLED", failedCount: 0 }).label, "หยุดกลางคัน");
  assert.equal(emailAudienceLabel("year-2"), "นักศึกษาชั้นปีที่ 2");
});

test("drafts and reasons follow the limits the server uses", () => {
  const draft = { audience: "students", subject: "หัวข้อ", body: "ข้อความ" };
  assert.equal(emailBlastDraftSchema.safeParse(draft).success, true);
  assert.equal(emailBlastDraftSchema.safeParse({ ...draft, subject: " " }).success, false);
  assert.equal(emailBlastDraftSchema.safeParse({ ...draft, body: "x".repeat(5001) }).success, false);
  assert.equal(privacyReasonSchema.safeParse("  ").success, false);
  assert.equal(privacyReasonSchema.safeParse("x".repeat(501)).success, false);
});

test("a completed correction is described as done, a completed deletion as approved", () => {
  assert.equal(privacyStatusLabel("correction", "APPROVED"), "ดำเนินการแล้ว");
  assert.equal(privacyStatusLabel("erasure", "APPROVED"), "อนุมัติแล้ว");
});
