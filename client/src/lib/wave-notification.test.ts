import assert from "node:assert/strict";
import { test } from "node:test";
import { describeWaveNotification, waveOpenedTitle } from "./wave-notification";

test("staff learn how students were told, including when no e-mail went out", () => {
  assert.equal(describeWaveNotification({ notifiedCount: 800, emailedCount: 795 }), "แจ้งในแอป 800 คน และกำลังส่งอีเมล 795 คน");
  assert.match(describeWaveNotification({ notifiedCount: 3, emailedCount: 0 }), /ไม่ได้ส่งอีเมล/);
  assert.equal(describeWaveNotification({ notifiedCount: 0 }), "ไม่มีนักศึกษาที่ต้องแจ้งเพิ่ม");
  assert.equal(waveOpenedTitle({ notifiedCount: 3, emailedCount: 0 }), "เปิดรอบแล้ว แจ้งในแอปเท่านั้น");
  assert.equal(waveOpenedTitle({ notifiedCount: 3, emailedCount: 3 }), "เปิดรอบแล้ว แจ้งในแอปและอีเมล");
});
