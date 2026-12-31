import assert from "node:assert/strict";
import { test } from "node:test";
import { contactReason, followUpLabel, needsContactFirst } from "./screening-follow-up";

test("staff see whether the advisor has acted", () => {
  const advisorName = "อาจารย์ตัวอย่าง";
  assert.equal(followUpLabel({ followUp: "WAITING", advisorName }, "staff"), "อาจารย์ยังไม่รับทราบ");
  assert.equal(followUpLabel({ followUp: "ACKNOWLEDGED", advisorName }, "staff"), "อาจารย์รับทราบ ยังไม่ติดตาม");
  assert.equal(followUpLabel({ followUp: "WAITING", advisorName: null }, "staff"), "ยังไม่มีผู้ติดตาม");
});

test("acknowledging alone never reads as followed up", () => {
  assert.equal(followUpLabel({ followUp: "ACKNOWLEDGED", advisorName: null }, "advisor"), "รับเรื่องแล้ว ยังไม่ติดตาม");
  assert.equal(followUpLabel({ followUp: "FOLLOWED_UP", advisorName: null }, "advisor"), "ติดตามแล้ว");
});

test("contact-first covers urgent answers, help requests and high results until followed up", () => {
  const item = { followUp: "WAITING" as const, advisorName: null, riskLevel: "medium" as const, urgent: false, helpRequest: null };
  assert.equal(needsContactFirst(item), false);
  assert.equal(needsContactFirst({ ...item, urgent: true }), true);
  assert.equal(needsContactFirst({ ...item, riskLevel: "normal", helpRequest: "อยากคุยด้วย" }), true);
  assert.equal(needsContactFirst({ ...item, riskLevel: "high", followUp: "ACKNOWLEDGED" }), true);
  assert.equal(needsContactFirst({ ...item, riskLevel: "high", urgent: true, followUp: "FOLLOWED_UP" }), false);
  assert.equal(contactReason({ ...item, urgent: true, riskLevel: "high" }), "มีคำตอบที่ต้องติดต่อโดยเร็ว · เสี่ยงสูง");
});

test("a normal result with a help request is not shown as waiting on the advisor", () => {
  assert.equal(followUpLabel({ followUp: "WAITING", advisorName: "อาจารย์ตัวอย่าง", riskLevel: "normal" }, "staff"), "ยังไม่มีผู้ติดตาม");
});
