import assert from "node:assert/strict";
import { test } from "node:test";
import { describeSurveyOpening, describeWaveNotification, waveOpenedTitle } from "./wave-notification";

test("ก่อนเปิดแบบสอบถาม บอกว่าใครจะได้รับแจ้งและเมื่อไร", () => {
  const now = new Date(2026, 11, 23, 12);
  assert.equal(
    describeSurveyOpening({ audienceType: "ALL_STUDENTS", startsAt: "" }, now),
    "นักศึกษาทุกคนจะได้รับแจ้งทันทีในแอป และทางอีเมลถ้าระบบเปิดส่งอีเมลไว้",
  );
  assert.match(describeSurveyOpening({ audienceType: "RULE_BASED", startsAt: "2026-12-01T08:00" }, now), /^นักศึกษาในกลุ่มเป้าหมายจะได้รับแจ้งทันที/);
  assert.match(describeSurveyOpening({ audienceType: "ALL_STUDENTS", startsAt: "2027-01-10T08:00" }, now), /^เมื่อถึงเวลาเปิด นักศึกษาทุกคนจะได้รับแจ้งในแอป/);
});

test("staff learn how students were told, including when no e-mail went out", () => {
  assert.equal(describeWaveNotification({ notifiedCount: 800, emailedCount: 795 }), "แจ้งในแอป 800 คน และกำลังส่งอีเมล 795 คน");
  assert.match(describeWaveNotification({ notifiedCount: 3, emailedCount: 0 }), /ไม่ได้ส่งอีเมล/);
  assert.equal(describeWaveNotification({ notifiedCount: 0 }), "ไม่มีนักศึกษาที่ต้องแจ้งเพิ่ม");
  assert.equal(waveOpenedTitle({ notifiedCount: 3, emailedCount: 0 }), "เปิดรอบแล้ว แจ้งในแอปเท่านั้น");
  assert.equal(waveOpenedTitle({ notifiedCount: 3, emailedCount: 3 }), "เปิดรอบแล้ว แจ้งในแอปและอีเมล");
});
