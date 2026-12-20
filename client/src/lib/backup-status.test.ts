import assert from "node:assert/strict";
import { test } from "node:test";
import { backupStatusText } from "./backup-status";

test("บอกผลสำรองข้อมูลและเวลาที่สำเร็จล่าสุด", () => {
  const lastSuccessAt = "2026-12-19T19:00:00.000Z";
  assert.equal(backupStatusText({ ok: true, state: "waiting", lastSuccessAt: null }), "รอสำรองรอบแรก");
  assert.match(backupStatusText({ ok: true, state: "ok", lastSuccessAt }), /^ล่าสุด 20 ธ\.ค\. 2569 02:00$/);
  assert.match(backupStatusText({ ok: false, state: "failed", lastSuccessAt }), /^รอบล่าสุดไม่สำเร็จ · สำเร็จล่าสุด 20/);
  assert.equal(backupStatusText({ ok: false, state: "overdue", lastSuccessAt: null }), "เลยกำหนด · ยังไม่เคยสำเร็จ");
});
