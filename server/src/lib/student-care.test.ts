import assert from "node:assert/strict";
import { test } from "node:test";
import { RiskLevel } from "@prisma/client";
import { careAlertScope, latestCareScreening, STUDENT_CARE_ALERT_SOURCE } from "./student-care";

test("งานประสานการดูแลใช้ผลคัดกรองล่าสุดจากทั้งสองแหล่ง", () => {
  const survey = { riskLevel: RiskLevel.MEDIUM, date: new Date("2026-10-01") };
  const assessment = { riskLevel: RiskLevel.NORMAL, date: new Date("2026-11-01") };
  assert.equal(latestCareScreening(), null);
  assert.deepEqual(latestCareScreening(survey), { level: "medium", date: survey.date });
  assert.deepEqual(latestCareScreening(undefined, assessment), { level: "normal", date: assessment.date });
  assert.deepEqual(latestCareScreening(survey, assessment), { level: "normal", date: assessment.date });
  assert.deepEqual(latestCareScreening({ ...survey, date: assessment.date }, assessment), {
    level: "medium", date: assessment.date,
  });
});

test("ข้อความประสานการดูแลต้องอยู่ในขอบเขตที่ปรึกษาและยังอ่านแจ้งเตือนเดิมได้", () => {
  assert.deepEqual(careAlertScope(["assigned"]).OR, [
    { sourceType: null },
    { sourceType: { not: STUDENT_CARE_ALERT_SOURCE } },
    { sourceType: STUDENT_CARE_ALERT_SOURCE, studentId: { in: ["assigned"] } },
  ]);
  assert.deepEqual(careAlertScope([]).OR?.[2], {
    sourceType: STUDENT_CARE_ALERT_SOURCE, studentId: { in: [] },
  });
});
