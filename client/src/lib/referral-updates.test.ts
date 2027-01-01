import assert from "node:assert/strict";
import { test } from "node:test";
import { isNotice, newsByStudent, referralNews, selectReferralUpdates, stalledReferralIds } from "./referral-updates";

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
  ]).map(({ id }) => id), ["a"]);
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
  assert.deepEqual(selectReferralUpdates(alerts).map(({ id }) => id), ["a", "b", "f", "g"]);
});

test("ข่าวรวมหนึ่งแถวต่อนักศึกษา ล่าสุดขึ้นก่อน และไม่เขียนชื่อซ้ำ", () => {
  const base = { type: "ADVISOR_FOLLOW_UP", status: "OPEN", sourceType: "CaseReferral", sourceId: "r1" };
  const rows = newsByStudent([
    { ...base, id: "a", studentId: "s1", title: "ผู้เชี่ยวชาญรับเรื่องที่ส่งต่อแล้ว", createdAt: "2027-01-01T00:00:00Z" },
    { ...base, id: "b", studentId: "s2", title: "นศ สอง ขอนัดผู้เชี่ยวชาญ", createdAt: "2027-01-01T12:00:00Z" },
    { ...base, id: "c", studentId: "s1", title: "ผลการส่งต่อโรงพยาบาล", createdAt: "2027-01-02T00:00:00Z" },
  ], (id) => ({ s1: "นศ หนึ่ง", s2: "นศ สอง" })[id]);
  assert.deepEqual(rows.map(({ name, text, more, alertIds }) => [name, text, more, alertIds]), [
    ["นศ หนึ่ง", "ผลการส่งต่อโรงพยาบาล", 1, ["c", "a"]], ["นศ สอง", "ขอนัดผู้เชี่ยวชาญ", 0, ["b"]],
  ]);
});

test("แยกเรื่องที่แจ้งเพื่อทราบจากเรื่องที่ต้องทำ", () => {
  assert.equal(isNotice({ sourceType: "ConsultationNotice" }), true);
  assert.equal(isNotice({ sourceType: "CaseReferral", priority: "MEDIUM" }), true);
  assert.equal(isNotice({ sourceType: "CaseReferral", priority: "HIGH" }), false);
  assert.equal(isNotice({ sourceType: "StudentWellnessTrend", priority: "CRITICAL" }), false);
});

test("ข่าวของเรื่องที่ส่งต่ออยู่กับเรื่องนั้น การรอนานไม่นับเป็นข่าว", () => {
  const base = { id: "a", type: "ADVISOR_FOLLOW_UP", status: "OPEN", sourceType: "CaseReferral", sourceId: "r1", title: "" };
  const alerts = [
    base,
    { ...base, id: "b", sourceType: "OverdueWork", sourceId: "REFERRAL_UNACCEPTED:r1" },
    { ...base, id: "c", sourceType: "OverdueWork", sourceId: "CONSULTATION_OUTCOME:q1" },
    { ...base, id: "d", status: "ACKNOWLEDGED", sourceId: "r2" },
    { ...base, id: "e", sourceId: "someone-else" },
  ];
  assert.deepEqual([...referralNews(alerts, new Set(["r1", "r2"]))].map(([id, items]) => [id, items.map((item) => item.id)]), [["r1", ["a"]]]);
  assert.deepEqual([...stalledReferralIds(alerts)], ["r1", "q1"]);
});
