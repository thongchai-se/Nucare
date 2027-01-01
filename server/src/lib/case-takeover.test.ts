import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decideTakeover } from "./case-takeover";
import { HOSPITAL_OUTCOME_LABEL, HOSPITAL_PENDING_LABEL, hospitalDueAt, hospitalOutcomeOf, needsHospitalFollowUp } from "./hospital-outcome";
import { buildReferralRoadmap } from "./referral-roadmap";

const open = { status: "ACCEPTED", acceptedByUserId: "old", hospitalReferredAt: null, closedReason: null } as const;

describe("taking over a colleague's case", () => {
  it("allows open cases and cases still waiting for a hospital result", () => {
    assert.equal(decideTakeover(open, "old", "new").ok, true);
    assert.equal(decideTakeover({ ...open, acceptedByUserId: null }, null, "new").ok, true);
    assert.equal(decideTakeover({
      ...open, status: "CLOSED", hospitalReferredAt: new Date(), closedReason: HOSPITAL_PENDING_LABEL,
    }, "old", "new").ok, true);
  });

  it("refuses unclaimed, finished, own and already moved cases", () => {
    assert.equal(decideTakeover({ ...open, status: "PENDING", acceptedByUserId: null }, null, "new").ok, false);
    assert.equal(decideTakeover({ ...open, status: "CLOSED" }, "old", "new").ok, false);
    assert.equal(decideTakeover({
      ...open, status: "CLOSED", hospitalReferredAt: new Date(), closedReason: HOSPITAL_OUTCOME_LABEL.STOPPED,
    }, "old", "new").ok, false);
    assert.equal(decideTakeover(open, "old", "old").ok, false);
    assert.equal(decideTakeover({ ...open, acceptedByUserId: "third" }, "old", "new").ok, false);
  });
});

describe("hospital result", () => {
  it("keeps the case on the list after arrival until follow-up was stopped", () => {
    assert.equal(hospitalOutcomeOf(HOSPITAL_PENDING_LABEL), null);
    assert.equal(hospitalOutcomeOf(HOSPITAL_OUTCOME_LABEL.UNREACHABLE), "UNREACHABLE");
    for (const label of [null, HOSPITAL_PENDING_LABEL, HOSPITAL_OUTCOME_LABEL.NOT_ARRIVED, HOSPITAL_OUTCOME_LABEL.UNREACHABLE, HOSPITAL_OUTCOME_LABEL.ARRIVED]) {
      assert.equal(needsHospitalFollowUp(label), true);
    }
    assert.equal(needsHospitalFollowUp(HOSPITAL_OUTCOME_LABEL.STOPPED), false);
  });

  it("is due seven Thai days after arrival and never later than that", () => {
    const row = { closedReason: HOSPITAL_OUTCOME_LABEL.ARRIVED, followUpDueAt: null, updatedAt: new Date("2027-01-01T05:00:00Z") };
    const due = new Date("2027-01-07T17:00:00Z");
    assert.deepEqual(hospitalDueAt(row), due);
    assert.deepEqual(hospitalDueAt({ ...row, followUpDueAt: new Date("2027-03-01T00:00:00Z") }), due, "กำหนดเดิมของเคสไม่เลื่อนการติดตามออกไป");
    const earlier = new Date("2027-01-03T17:00:00Z");
    assert.deepEqual(hospitalDueAt({ ...row, followUpDueAt: earlier }), earlier);
    assert.equal(hospitalDueAt({ ...row, closedReason: HOSPITAL_OUTCOME_LABEL.UNREACHABLE }), null, "ติดต่อไม่ได้ต้องตามทันที");
  });

  it("adds the recorded result to the advisor's timeline", () => {
    const at = new Date("2026-12-20T00:00:00Z");
    const base = {
      createdAt: at, status: "CLOSED" as const, advisorName: "A", targetLabel: "B", reason: "C",
      isUrgent: false, careSessionCount: 0, closedAt: at,
    };
    const waiting = buildReferralRoadmap({ ...base, hospital: { outcome: null, updatedAt: at } });
    assert.equal(waiting.at(-1)?.label, "ส่งต่อโรงพยาบาล");
    assert.equal(waiting.at(-1)?.detail, "รอผู้เชี่ยวชาญบันทึกผล");
    const done = buildReferralRoadmap({ ...base, hospital: { outcome: HOSPITAL_OUTCOME_LABEL.ARRIVED, updatedAt: at } });
    assert.equal(done.at(-1)?.label, HOSPITAL_OUTCOME_LABEL.ARRIVED);
  });
});
