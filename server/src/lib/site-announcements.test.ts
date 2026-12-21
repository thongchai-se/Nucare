import assert from "node:assert/strict";
import test from "node:test";
import { patchAnnouncementSchema } from "../validators/site-announcements";
import {
  applyStudentAnnouncementPatch,
  readPublicAnnouncement,
  readStudentAnnouncement,
  toPublicAnnouncementDto,
  toStudentAnnouncementDto,
  validatePublicAnnouncementContent,
} from "./site-announcements";

test("public settings serialize text-only or image-only notices and omit disabled drafts", () => {
  const draft = readPublicAnnouncement(null);
  assert.equal(toPublicAnnouncementDto(draft), null);
  assert.equal(toPublicAnnouncementDto({ ...draft, enabled: true, title: "ประกาศใหม่" })?.title, "ประกาศใหม่");
  const image = toPublicAnnouncementDto({
    ...draft, enabled: true, imagePath: "stamp-0123456789.webp", imageAlt: "กิจกรรมสำหรับนักศึกษา",
  });
  assert.equal(image?.imageUrl, "/api/uploads/site-media/stamp-0123456789.webp");
  assert.equal(image && "imagePath" in image, false);
  assert.equal(validatePublicAnnouncementContent({ ...draft, enabled: true }, false) !== null, true);
  assert.equal(validatePublicAnnouncementContent({ ...draft, enabled: true }, true), null);
});

test("stored notices keep images saved with both legacy and grouped file names", () => {
  const draft = readPublicAnnouncement(null);
  for (const imagePath of ["stamp1-0123456789.webp", "announcements-20261218-0123456789abcdef0123.png"]) {
    assert.equal(readPublicAnnouncement({ ...draft, enabled: true, imagePath }).imagePath, imagePath);
  }
  assert.equal(readPublicAnnouncement({ ...draft, enabled: true, imagePath: "../secret.png" }).enabled, false);
});

test("student policy exposes only selected pending waves and retains the legacy default", () => {
  const initial = readStudentAnnouncement(null);
  assert.equal(initial.surveyMode, "legacy");
  const selected = toStudentAnnouncementDto({
    ...initial, surveyMode: "selected", surveyIds: ["selected", "unavailable"], title: "draft", message: "draft",
  }, [{ id: "selected", waveId: "eligible-wave" }, { id: "independent", waveId: "other-wave" }]);
  assert.deepEqual(selected.reminderWaveIds, ["eligible-wave"]);
  assert.equal("surveyIds" in selected, false);
  assert.equal(selected.title, "");
  assert.equal(selected.message, "");
});

test("all snoozes default to one day while legacy saved values are retained", () => {
  assert.equal(readPublicAnnouncement(null).snoozeDays, 1);
  const initial = readStudentAnnouncement(null);
  assert.equal(initial.snoozeDays, 1);
  assert.equal(initial.surveySnoozeDays, 1);
  const { surveySnoozeDays: _, ...legacy } = initial;
  assert.deepEqual(readStudentAnnouncement({ ...legacy, snoozeDays: 7, title: "legacy" }), {
    ...initial, snoozeDays: 7, title: "legacy",
  });
  assert.equal(readPublicAnnouncement({ ...readPublicAnnouncement(null), snoozeDays: 30 }).snoozeDays, 30);
});

test("student notice and reminder saves preserve the other section and support older requests", () => {
  const initial = readStudentAnnouncement(null);
  const reminder = applyStudentAnnouncementPatch(initial, {
    audience: "surveyReminder", revision: initial.revision, surveyMode: "selected",
    surveyIds: ["second", "first", "first"], surveySnoozeDays: 12,
  });
  assert.deepEqual(reminder, {
    ...initial, surveyMode: "selected", surveyIds: ["first", "second"], surveySnoozeDays: 12,
  });
  const notice = applyStudentAnnouncementPatch(reminder, {
    audience: "student", revision: reminder.revision, enabled: true, title: "Student notice", message: "", snoozeDays: 5,
  });
  assert.deepEqual(notice, { ...reminder, enabled: true, title: "Student notice", snoozeDays: 5 });
  const legacy = applyStudentAnnouncementPatch(notice, {
    audience: "student", revision: notice.revision, enabled: true, title: notice.title, message: "", snoozeDays: 5,
    surveyMode: "off", surveyIds: [],
  });
  assert.deepEqual(legacy, { ...notice, surveyMode: "off", surveyIds: [] });
});

test("admin validation rejects unexpected fields, empty enabled content, and empty selected surveys", () => {
  const draft = {
    audience: "student", revision: "initial", enabled: false,
    snoozeDays: 7, surveyMode: "selected", surveyIds: ["survey"], title: "", message: "",
  };
  assert.equal(patchAnnouncementSchema.safeParse(draft).success, true);
  for (const invalid of [
    { ...draft, surveyIds: [] }, { ...draft, enabled: true },
    { ...draft, snoozeDays: 0 }, { ...draft, snoozeDays: 1.5 }, { ...draft, imageDataUrl: "student image" },
    { ...draft, revision: "" },
  ]) assert.equal(patchAnnouncementSchema.safeParse(invalid).success, false);
});

test("reminder requests validate only reminder fields and accept a custom positive whole number of days", () => {
  const draft = {
    audience: "surveyReminder", revision: "initial", surveyMode: "selected", surveyIds: ["survey"], surveySnoozeDays: 12,
  };
  assert.equal(patchAnnouncementSchema.safeParse(draft).success, true);
  for (const invalid of [
    { ...draft, surveyIds: [] }, { ...draft, surveySnoozeDays: -1 },
    { ...draft, surveySnoozeDays: 2.5 }, { ...draft, surveySnoozeDays: "2" }, { ...draft, title: "Unexpected" },
  ]) assert.equal(patchAnnouncementSchema.safeParse(invalid).success, false);
});

test("a public announcement accepts omitted or blank image descriptions", () => {
  const form = { audience: "public", enabled: true, title: "", message: "", revision: "initial", snoozeDays: 7 };
  assert.equal(patchAnnouncementSchema.safeParse(form).success, true);
  assert.equal(patchAnnouncementSchema.safeParse({ ...form, imageAlt: "  " }).success, true);
  assert.equal(patchAnnouncementSchema.safeParse({ ...form, imageAlt: "x".repeat(201) }).success, false);
});
