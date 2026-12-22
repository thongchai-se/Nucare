import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { careStatusHint, caseCareStatus, describeFollowUpDue } from "./care-level";

describe("care level display", () => {
  it("shows closed cases as blue and open cases without a choice as unset", () => {
    assert.equal(caseCareStatus("CLOSED", "RED"), "BLUE");
    assert.equal(caseCareStatus("ACCEPTED", "RED"), "RED");
    assert.equal(caseCareStatus("ACCEPTED", null), "UNSET");
    assert.equal(caseCareStatus("PENDING"), "UNSET");
  });

  it("explains how often each colour needs follow-up", () => {
    assert.equal(careStatusHint("RED"), "ทุก 1-4 สัปดาห์");
    assert.equal(careStatusHint("GREEN"), "ดูแลตามปกติ");
    assert.equal(careStatusHint("BLUE"), null);
  });

  it("counts due days on the Thai calendar", () => {
    const due = "2026-12-19T17:00:00.000Z"; // 20 ธ.ค. เวลาไทย
    assert.equal(describeFollowUpDue(due, new Date("2026-12-19T16:59:00Z"))?.due, false);
    assert.equal(describeFollowUpDue(due, new Date("2026-12-20T16:59:00Z"))?.text, "ครบกำหนดติดตามวันนี้");
    assert.equal(describeFollowUpDue(due, new Date("2026-12-20T17:00:00Z"))?.text, "เลยกำหนดติดตาม 1 วัน");
    assert.equal(describeFollowUpDue(null), null);
  });
});
