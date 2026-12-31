import assert from "node:assert/strict";
import { it } from "node:test";
import { getStudentUpdateHref, getUnreadBadgeLabel } from "./student-updates";

it("SU-01 ลิงก์ได้เฉพาะแหล่งที่อนุญาต", () => {
  assert.equal(getStudentUpdateHref("ConsultationRequest"), "/student/advisor");
  assert.equal(getStudentUpdateHref("MentalHealthAppointment"), "/student/advisor#upcoming-appointments");
  assert.equal(getStudentUpdateHref("LearningIssue"), "/student#learning-plan");
  assert.equal(getStudentUpdateHref("PrivacyRequest"), "/student/profile");
  for (const source of [null, "EmergencyCase", "https://example.test", "constructor"]) {
    assert.equal(getStudentUpdateHref(source), null);
  }
});

it("SU-02 ป้ายซ่อนเมื่อไม่มีรายการและไม่เกิน 9+", () => {
  assert.deepEqual([0, 1, 9, 10].map(getUnreadBadgeLabel), [null, "1", "9", "9+"]);
});
