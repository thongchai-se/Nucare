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
    { ...base, id: "e", sourceType: "OverdueWork" },
  ]).map(({ id }) => id), ["a", "e"]);
});

test("staff also see students whose teacher has not responded", () => {
  const base = { id: "a", type: "ADVISOR_FOLLOW_UP", status: "OPEN", sourceType: "ConsultationFollowUp", title: "", message: "", createdAt: "" };
  const alerts = [
    base,
    { ...base, id: "b", type: "BEHAVIOR_REPORTED", sourceType: "BehaviorRecord" },
    { ...base, id: "c", sourceType: "ConsultationRequest" },
    { ...base, id: "d", status: "CLOSED" },
    { ...base, id: "f", sourceType: "StudentWellnessTrend" },
    { ...base, id: "g", sourceType: "ConsultationNotice" },
    // รายการค้างของเจ้าหน้าที่อยู่ในส่วนแยก
    { ...base, id: "e", sourceType: "OverdueWork" },
  ];
  assert.deepEqual(selectReferralUpdates(alerts, "staff").map(({ id }) => id), ["a", "b", "f", "g"]);
  assert.deepEqual(selectReferralUpdates(alerts).map(({ id }) => id), ["e"]);
});
