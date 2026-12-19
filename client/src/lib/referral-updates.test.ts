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
