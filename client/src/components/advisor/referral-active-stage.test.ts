import assert from "node:assert/strict";
import { test } from "node:test";
import { referralInProgress, referralStage, referralStatusLabel } from "./referral-active";

const labels = { PENDING: { label: "รอรับเรื่อง" }, ACCEPTED: { label: "กำลังดูแล" }, CLOSED: { label: "ปิดเรื่องแล้ว" } };
const hospital = (hospitalOpen: boolean) => ({ status: "CLOSED" as const, hospitalReferredAt: "2026-12-20", hospitalOutcome: "ไปโรงพยาบาลแล้ว", hospitalOpen });

test("เคสที่ยังติดตามหลังส่งโรงพยาบาลไม่แสดงว่าปิดแล้ว จนกว่าผู้เชี่ยวชาญยุติ", () => {
  assert.deepEqual([referralStage(hospital(true)), referralInProgress(hospital(true))], ["ACCEPTED", true]);
  assert.deepEqual([referralStage(hospital(false)), referralInProgress(hospital(false))], ["CLOSED", false]);
  assert.equal(referralStatusLabel(hospital(true), labels), "ไปโรงพยาบาลแล้ว");
  assert.equal(referralStatusLabel({ status: "PENDING" }, labels), "รอรับเรื่อง");
});
