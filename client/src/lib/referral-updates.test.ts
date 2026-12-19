import assert from "node:assert/strict";
import { test } from "node:test";
import { selectReferralUpdates } from "./referral-updates";

test("shows only unread updates about referred cases", () => {
  const base = {
    id: "a", type: "ADVISOR_FOLLOW_UP", status: "OPEN", sourceType: "CaseReferral", title: "", message: "", createdAt: "",
  };
  assert.deepEqual(selectReferralUpdates([
    base,
    { ...base, id: "b", status: "ACKNOWLEDGED" },
    { ...base, id: "c", type: "REFERRAL_RECEIVED" },
    { ...base, id: "d", sourceType: "ConsultationRequest" },
  ]).map(({ id }) => id), ["a"]);
});

test("staff also see students whose teacher has not responded", () => {
  const base = { id: "a", type: "ADVISOR_FOLLOW_UP", status: "OPEN", sourceType: "ConsultationFollowUp", title: "", message: "", createdAt: "" };
  const alerts = [
    base,
    { ...base, id: "b", type: "BEHAVIOR_REPORTED", sourceType: "BehaviorRecord" },
    { ...base, id: "c", sourceType: "ConsultationRequest" },
    { ...base, id: "d", status: "CLOSED" },
  ];
  assert.deepEqual(selectReferralUpdates(alerts, "staff").map(({ id }) => id), ["a", "b"]);
  assert.deepEqual(selectReferralUpdates(alerts).map(({ id }) => id), []);
});
