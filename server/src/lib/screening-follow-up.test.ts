import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { screeningFollowUpState } from "./screening-follow-up";

const submittedAt = new Date("2026-12-10T00:00:00Z");
const before = new Date("2026-12-09T00:00:00Z");
const after = new Date("2026-12-11T00:00:00Z");
const none = { submittedAt, hasActiveReferral: false, closedWithNote: false, acknowledged: false };

describe("screening follow-up state", () => {
  it("acknowledging is not following up", () => {
    assert.equal(screeningFollowUpState(none), "WAITING");
    assert.equal(screeningFollowUpState({ ...none, acknowledged: true }), "ACKNOWLEDGED");
  });

  it("only care or a referral after the result counts", () => {
    assert.equal(screeningFollowUpState({ ...none, lastCareAt: before, lastReferralAt: before }), "WAITING");
    assert.equal(screeningFollowUpState({ ...none, lastCareAt: after }), "FOLLOWED_UP");
    assert.equal(screeningFollowUpState({ ...none, lastReferralAt: after }), "FOLLOWED_UP");
  });

  it("an open referral or a closing note counts", () => {
    assert.equal(screeningFollowUpState({ ...none, hasActiveReferral: true }), "FOLLOWED_UP");
    assert.equal(screeningFollowUpState({ ...none, closedWithNote: true }), "FOLLOWED_UP");
  });
});
