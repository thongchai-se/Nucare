import assert from "node:assert/strict";
import { test } from "node:test";
import { RiskLevel } from "@prisma/client";
import { careAlertScope, STUDENT_CARE_ALERT_SOURCE, summarizeCareScreening } from "./student-care";

test("ผลคัดกรองในรายชื่อแยกคนที่ยังไม่มีผลออกจากคนที่ผลปกติ", () => {
  const screenedAt = new Date("2026-10-01");
  const screening = summarizeCareScreening([
    { id: "high", isScreened: true, riskLevel: RiskLevel.HIGH, screenedAt },
    { id: "normal", isScreened: true, riskLevel: RiskLevel.NORMAL, screenedAt },
    { id: "none", isScreened: false, riskLevel: null, screenedAt: null },
  ]);
  assert.deepEqual(screening.get("high"), { level: "high", date: screenedAt });
  assert.equal(screening.get("normal")?.level, "normal");
  assert.equal(screening.has("none"), false);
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
