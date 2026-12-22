import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSurveyScoreBands,
  pickLatestVersion,
} from "./survey-scoring-rules-input";

describe("client survey-scoring-rules-input", () => {
  it("validates inclusive score ranges and identifies the row that needs editing", () => {
    const a = { min: "0", max: "4", label: " ปกติ ", riskLevel: "NORMAL" as const };
    const b = { min: "5", max: "9", label: "ติดตาม", riskLevel: "MEDIUM" as const };
    assert.deepEqual(buildSurveyScoreBands([b, a]), { bands: [
      { ...a, min: 0, max: 4, label: "ปกติ" }, { ...b, min: 5, max: 9 },
    ] });
    assert.deepEqual(buildSurveyScoreBands([a, { ...b, min: "4" }]), { index: 1, error: "ช่วงนี้ทับกับช่วงที่ 1" });
    assert.equal("error" in buildSurveyScoreBands([{ ...a, max: "" }]), true);
    assert.equal("error" in buildSurveyScoreBands([{ ...a, max: "4.5" }]), true);
  });
  it("pickLatestVersion: เลือกเลขสูงสุดโดยไม่ขึ้นกับลำดับ และรายการว่างคืน null", () => {
    assert.equal(pickLatestVersion([]), null);
    assert.equal(pickLatestVersion([{ version: 2 }, { version: 5 }, { version: 3 }])?.version, 5);
  });
});
