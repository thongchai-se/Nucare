import assert from "node:assert/strict";
import { test } from "node:test";
import { followUpLabel } from "./screening-follow-up";

test("staff see whether the advisor has acted", () => {
  const advisorName = "อาจารย์ตัวอย่าง";
  assert.equal(followUpLabel({ followUp: "WAITING", advisorName }, "staff"), "อาจารย์ยังไม่รับทราบ");
  assert.equal(followUpLabel({ followUp: "ACKNOWLEDGED", advisorName }, "staff"), "อาจารย์รับทราบ ยังไม่ติดตาม");
  assert.equal(followUpLabel({ followUp: "WAITING", advisorName: null }, "staff"), "ยังไม่มีผู้ติดตาม");
});

test("acknowledging alone never reads as followed up", () => {
  assert.equal(followUpLabel({ followUp: "ACKNOWLEDGED", advisorName: null }, "advisor"), "รับทราบแล้ว ยังไม่ติดตาม");
  assert.equal(followUpLabel({ followUp: "FOLLOWED_UP", advisorName: null }, "advisor"), "ติดตามแล้ว");
});
