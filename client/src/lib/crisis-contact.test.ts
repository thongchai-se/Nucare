import assert from "node:assert/strict";
import { test } from "node:test";
import { crisisContactText, crisisCountText, openCrisisSignal } from "./crisis-contact";

const signal = { code: "SELF_HARM_CRISIS", occurrenceCount: 3, lastDetectedAt: "2026-12-20" };
const format = (value: string) => `[${value}]`;

test("ป้ายเร่งด่วนขึ้นเฉพาะสัญญาณวิกฤตที่ยังไม่มีใครบันทึกผล", () => {
  assert.equal(openCrisisSignal([{ ...signal, code: "ACADEMIC_STRESS" }, signal]), signal);
  assert.equal(openCrisisSignal([{ ...signal, resolvedAt: "2026-12-21" }]), null);
  assert.equal(openCrisisSignal([]), null);
  assert.equal(openCrisisSignal(undefined), null);
});

test("ข้อความบอกจำนวนครั้ง ผู้บันทึก และเวลา", () => {
  assert.equal(crisisCountText(signal, format), "พบ 3 ครั้ง ล่าสุด [2026-12-20]");
  const contact = { outcome: "UNREACHABLE", at: "2026-12-21", by: "อาจารย์ ตัวอย่าง", unreachableCount: 2 } as const;
  assert.equal(crisisContactText(contact, format), "ติดต่อไม่ได้ 2 ครั้ง ล่าสุด โดย อาจารย์ ตัวอย่าง [2026-12-21]");
  assert.equal(crisisContactText({ ...contact, outcome: "SAFE", by: null }, format), "ติดต่อแล้ว ปลอดภัย [2026-12-21]");
});
