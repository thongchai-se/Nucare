import assert from "node:assert/strict";
import test from "node:test";
import { getStudentPopupSnoozeDays, isAnnouncementSnoozed, makeAnnouncementSnooze } from "./site-announcements";

test("announcement snooze expires after the selected duration and applies only to the same revision", () => {
  const now = 1_000;
  const raw = makeAnnouncementSnooze("revision-1", 3, now);
  const expires = now + 3 * 86_400_000;
  assert.equal(isAnnouncementSnoozed(raw, "revision-1", expires - 1), true);
  assert.equal(isAnnouncementSnoozed(raw, "revision-1", expires), false);
  assert.equal(isAnnouncementSnoozed(raw, "revision-2", now), false);
});

test("announcement can open when local storage is absent or contains invalid data", () => {
  for (const raw of [null, "{", "null", '{"revision":"revision-1","until":"10000"}']) {
    assert.equal(isAnnouncementSnoozed(raw, "revision-1", 1_000), false);
  }
});

test("student notices and survey reminders use their own duration and default to one day", () => {
  const settings = {
    enabled: true, title: "Notice", message: "", revision: "initial",
    snoozeDays: 5, surveySnoozeDays: 12, surveyMode: "legacy" as const, reminderWaveIds: [],
  };
  assert.equal(getStudentPopupSnoozeDays(undefined, false), 1);
  assert.equal(getStudentPopupSnoozeDays(undefined, true), 1);
  assert.equal(getStudentPopupSnoozeDays(settings, false), 5);
  assert.equal(getStudentPopupSnoozeDays(settings, true), 12);
});
