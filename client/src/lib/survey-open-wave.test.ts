import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SurveyWaveSummary } from "@/types/survey";
import {
  countSurveysWithOpenWave,
  formatOpenWaveClosesAt,
  getOpenSurveyWave,
} from "./survey-open-wave";

const makeWave = (overrides: Partial<SurveyWaveSummary> = {}): SurveyWaveSummary => ({
  id: "wave-1",
  label: "รอบภาคเรียนที่ 1",
  status: "OPEN",
  opensAt: "2026-12-01T00:00:00.000Z",
  closesAt: "2026-12-30T16:59:00.000Z",
  termKey: "1/2569",
  ...overrides,
});

describe("survey-open-wave", () => {
  it("คืนรอบที่เปิดอยู่เฉพาะแบบสอบถามที่ไม่ได้เก็บถาวร", () => {
    const openWave = makeWave();
    assert.equal(getOpenSurveyWave({ status: "PUBLISHED", waves: [openWave] })?.id, "wave-1");
    assert.equal(
      getOpenSurveyWave({ status: "PUBLISHED", waves: [makeWave({ status: "CLOSED" })] }),
      null
    );
    assert.equal(getOpenSurveyWave({ status: "ARCHIVED", waves: [openWave] }), null);
    assert.equal(getOpenSurveyWave({ status: "DRAFT" }), null);
  });

  it("นับเฉพาะแบบสอบถามที่มีรอบเปิดรับคำตอบอยู่จริง", () => {
    assert.equal(
      countSurveysWithOpenWave([
        { status: "PUBLISHED", waves: [makeWave({ id: "w-open", status: "OPEN" })] },
        { status: "PUBLISHED", waves: [makeWave({ id: "w-closed", status: "CLOSED" })] },
        { status: "PUBLISHED", waves: [] },
        { status: "ARCHIVED", waves: [makeWave({ id: "w-archived", status: "OPEN" })] },
      ]),
      1
    );
  });

  it("แสดงวันปิดรับเฉพาะเมื่อรอบกำหนดวันปิดไว้", () => {
    const fmt = (value: string | null) => (value ? "30 ธ.ค. 2569 23:59" : "-");
    assert.equal(
      formatOpenWaveClosesAt({ closesAt: "2026-12-30T16:59:00.000Z" }, fmt),
      "ปิดรับ 30 ธ.ค. 2569 23:59"
    );
    assert.equal(formatOpenWaveClosesAt({ closesAt: null }, fmt), null);
    assert.equal(
      formatOpenWaveClosesAt({ closesAt: "invalid" }, () => "-"),
      null
    );
  });
});
