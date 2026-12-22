import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ReferralStatus, ReferralTarget } from "@prisma/client";
import { isFollowUpReferral, isStaffReferralAfterSubmission, screeningFollowUpState } from "./screening-follow-up";

const submittedAt = new Date("2026-12-10T00:00:00Z");
const before = new Date("2026-12-09T00:00:00Z");
const after = new Date("2026-12-11T00:00:00Z");
const none = { submittedAt, hasFollowUpReferral: false, closedWithNote: false, acknowledged: false };

describe("screening follow-up state", () => {
  it("acknowledging is not following up", () => {
    assert.equal(screeningFollowUpState(none), "WAITING");
    assert.equal(screeningFollowUpState({ ...none, acknowledged: true }), "ACKNOWLEDGED");
  });

  it("only care after the result counts", () => {
    assert.equal(screeningFollowUpState({ ...none, lastCareAt: before }), "WAITING");
    assert.equal(screeningFollowUpState({ ...none, lastCareAt: after }), "FOLLOWED_UP");
  });

  it("a referral for this result or a closing note counts", () => {
    assert.equal(screeningFollowUpState({ ...none, hasFollowUpReferral: true }), "FOLLOWED_UP");
    assert.equal(screeningFollowUpState({ ...none, closedWithNote: true }), "FOLLOWED_UP");
  });
});

describe("referrals that count as following up a result", () => {
  const result = { sourceType: "SurveyResponse", sourceId: "result", since: submittedAt };
  const staffCase = {
    target: ReferralTarget.COUNSELING_CENTER as ReferralTarget, status: ReferralStatus.PENDING as ReferralStatus,
    advisorId: "advisor" as string | null, acceptedByUserId: null as string | null,
    sourceType: null as string | null, sourceId: null as string | null, createdAt: after,
    specializedCareRecords: [] as { createdAt: Date }[], mentalHealthAppointments: [] as { scheduledAt: Date }[], followUps: [] as { createdAt: Date }[],
  };
  const counts = (change: Partial<typeof staffCase>) => isFollowUpReferral({ ...staffCase, ...change }, result);
  const welfare = { target: ReferralTarget.STUDENT_DEVELOPMENT };
  const linked = { sourceType: "SurveyResponse", sourceId: "result" };
  const accepted = { status: ReferralStatus.ACCEPTED, acceptedByUserId: "owner" };

  it("ignores welfare cases about something else", () => {
    assert.equal(counts({ ...welfare, ...accepted, createdAt: before }), false);
    assert.equal(counts({ ...welfare, ...accepted }), false);
    assert.equal(counts({ ...welfare, ...linked, sourceId: "other" }), false);
    assert.equal(counts({ ...welfare, ...linked }), true);
  });

  it("counts an earlier specialist case only when something happened after the result", () => {
    const earlier = { ...accepted, createdAt: before };
    assert.equal(counts(accepted), true);
    assert.equal(counts(earlier), false);
    assert.equal(counts({ ...earlier, specializedCareRecords: [{ createdAt: before }] }), false);
    assert.equal(counts({ ...earlier, specializedCareRecords: [{ createdAt: after }] }), true);
    assert.equal(counts({ ...earlier, mentalHealthAppointments: [{ scheduledAt: after }] }), true);
    assert.equal(counts({ ...earlier, followUps: [{ createdAt: before }] }), false);
    assert.equal(counts({ ...earlier, followUps: [{ createdAt: after }] }), true);
  });

  it("counts a waiting case only when staff sent it after the result", () => {
    assert.equal(counts({}), true);
    assert.equal(counts({ createdAt: before }), false);
    assert.equal(counts({ advisorId: null }), false);
    assert.equal(counts({ sourceType: "StudentCounselingRequest" }), false);
  });

  it("counts a closed case only when someone had accepted it", () => {
    assert.equal(counts({ status: ReferralStatus.CLOSED, acceptedByUserId: "owner" }), true);
    assert.equal(counts({ status: ReferralStatus.CLOSED }), false);
  });

  it("for help requests, counts only staff-created referrals after submission", () => {
    const staffAfter = (change: Partial<typeof staffCase>) =>
      isStaffReferralAfterSubmission({ ...staffCase, ...change }, result);
    // เคสเดิมแม้รับแล้วและมีนัดหลังส่งแบบประเมินต้องไม่นับว่าจัดการคำขอความช่วยเหลือแล้ว
    assert.equal(staffAfter({ ...accepted, createdAt: before, mentalHealthAppointments: [{ scheduledAt: after }] }), false);
    // เคสที่นิสิตขอนัดเองแม้รับแล้วหลังส่งแบบประเมินต้องไม่นับ
    assert.equal(staffAfter({ ...accepted, sourceType: "StudentCounselingRequest" }), false);
    assert.equal(staffAfter({ ...accepted, advisorId: null }), false);
    // เคสที่บุคลากรสร้างให้หลังส่งแบบประเมินนับว่าจัดการแล้ว
    assert.equal(staffAfter({}), true);
    assert.equal(staffAfter(accepted), true);
    assert.equal(staffAfter({ ...welfare, ...linked }), true);
    assert.equal(staffAfter({ ...welfare }), false);
  });
});
