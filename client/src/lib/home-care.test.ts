import assert from "node:assert/strict";
import { it } from "node:test";
import { buildConsultationRequest, countCareGroups, filterAdvisees } from "./home-care";

const draft = { studentId: "s1", target: "COUNSELING_CENTER", outsideRecipient: "ADVISOR", detail: "  ขาดเรียนบ่อย ", isUrgent: true } as const;

it("sends an own advisee straight to the chosen care team", () => {
  assert.deepEqual(buildConsultationRequest({ ...draft, ownAdvisee: true }, "2026-12-31"), {
    url: "/api/advisor/students/s1/referrals",
    body: { target: "COUNSELING_CENTER", reason: "ขาดเรียนบ่อย", isUrgent: true },
  });
});

it("sends any other student to that student's advisor, never to the referral route", () => {
  const request = buildConsultationRequest({ ...draft, ownAdvisee: false }, "2026-12-31");
  assert.equal(request.url, "/api/advisor/observation-records");
  assert.deepEqual(request.body, {
    studentId: "s1", observedAt: "2026-12-31", category: "ขอปรึกษาการดูแลนักศึกษา", details: "ขาดเรียนบ่อย", severity: "HIGH",
  });
  assert.equal(buildConsultationRequest({ ...draft, ownAdvisee: false, isUrgent: false }, "2026-12-31").body.severity, "MEDIUM");
});

it("lets any teacher reach student development about a student outside their advisees", () => {
  assert.deepEqual(buildConsultationRequest({ ...draft, ownAdvisee: false, outsideRecipient: "STUDENT_DEVELOPMENT" }, "2026-12-31"), {
    url: "/api/advisor/staff-consultations", body: { studentId: "s1", message: "ขาดเรียนบ่อย", isUrgent: true },
  });
  // นักศึกษาในที่ปรึกษายังส่งเป็นเคสเหมือนเดิม
  assert.equal(buildConsultationRequest({ ...draft, ownAdvisee: true, outsideRecipient: "STUDENT_DEVELOPMENT" }, "2026-12-31").url, "/api/advisor/students/s1/referrals");
});

it("counts advisees by latest result, including those not assessed", () => {
  assert.deepEqual(countCareGroups([]), { high: 0, medium: 0, normal: 0, none: 0 });
  assert.deepEqual(countCareGroups([{ riskLevel: "high" }, { riskLevel: "none" }, { riskLevel: "none" }]), { high: 1, medium: 0, normal: 0, none: 2 });
});

it("finds advisees by name or by code with and without a dash", () => {
  const students = [{ name: "นักศึกษา ตัวอย่าง1", studentId: "681100001-1" }, { name: "นักศึกษา ตัวอย่าง2", studentId: null }];
  assert.equal(filterAdvisees(students, "").length, 2);
  assert.deepEqual(filterAdvisees(students, "6811000011"), [students[0]]);
  assert.deepEqual(filterAdvisees(students, "ตัวอย่าง2"), [students[1]]);
  assert.deepEqual(filterAdvisees(students, "-"), []);
});
