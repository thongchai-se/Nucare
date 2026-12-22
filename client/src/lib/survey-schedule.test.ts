import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildNextWaveDraft, prepareSurveyWaveSubmission, resolveScheduleIntervalDays, toDateTimeLocalValue } from "./survey-schedule";

describe("client survey-schedule", () => {
  it("resolves weekly and custom intervals", () => {
    assert.equal(
      resolveScheduleIntervalDays({ frequency: "WEEKLY", scheduleEvery: null, scheduleUnit: null }),
      7
    );
    assert.equal(
      resolveScheduleIntervalDays({
        frequency: "CUSTOM_INTERVAL",
        scheduleEvery: 2,
        scheduleUnit: "MONTHS",
      }),
      60
    );
  });

  it("formats datetime-local without UTC shift", () => {
    const value = toDateTimeLocalValue(new Date(2026, 9, 29, 14, 30, 0));
    assert.equal(value, "2026-10-29T14:30");
  });

  it("builds term wave draft with provided term key", () => {
    const draft = buildNextWaveDraft({
      frequency: "ACADEMIC_TERM",
      scheduleEvery: null,
      scheduleUnit: null,
      now: new Date("2026-08-01T00:00:00.000Z"),
      termKey: "1/2569",
    });
    assert.equal(draft.termKey, "1/2569");
    assert.equal(draft.label, "1/2569");
  });

  it("leaves an unspecified academic term blank", () => {
    const draft = buildNextWaveDraft({ frequency: "ACADEMIC_TERM", scheduleEvery: null, scheduleUnit: null });
    assert.equal(draft.termKey, null);
    assert.match(draft.label, /^รอบ /);
  });

  it("requires the entered round name and validates the effective opening and closing times", () => {
    const now = new Date(2026, 11, 3, 10);
    const draft = { label: " รอบทดสอบ ", opensAt: "", closesAt: "", termKey: " 1/2569 ", openNow: true };
    assert.deepEqual(prepareSurveyWaveSubmission({ ...draft, label: " " }, "ONE_SHOT", now), { error: "กรุณากรอกชื่อรอบ" });
    assert.deepEqual(prepareSurveyWaveSubmission({ ...draft, closesAt: "2026-12-03T09:59" }, "ONE_SHOT", now),
      { error: "วันและเวลาปิดรับคำตอบต้องอยู่หลังเวลาเปิด" });
    assert.deepEqual(prepareSurveyWaveSubmission(draft, "ONE_SHOT", now), { payload: {
      label: "รอบทดสอบ", opensAt: null, closesAt: null, termKey: "1/2569", openNow: true, weekStart: null,
    } });
    assert.deepEqual(prepareSurveyWaveSubmission({ ...draft, openNow: false }, "ONE_SHOT", now),
      { error: "กรุณาระบุวันและเวลาเปิดรับคำตอบ" });
    const scheduled = prepareSurveyWaveSubmission({ ...draft, openNow: false, opensAt: "2026-12-04T14:30" }, "WEEKLY", now);
    assert.ok("payload" in scheduled);
    assert.equal(scheduled.payload.opensAt, new Date(2026, 11, 4, 14, 30).toISOString());
    assert.equal(scheduled.payload.weekStart, new Date(2026, 11, 4).toISOString());
  });
});
