import assert from "node:assert/strict";
import test from "node:test";
import { firstColorWithCases, monitorStageCounts, parseCaseStage } from "./case-stages";

const params = (view: string | null, stage: string | null = null, status: string | null = null) => ({ view, stage, status });

test("ขั้นที่ระบุใน URL ใช้ตามนั้น ค่าแปลกกลับไปขั้นแรก", () => {
  assert.equal(parseCaseStage(params("monitor", "closed")), "closed");
  assert.equal(parseCaseStage(params("monitor", "nope")), "contact");
  assert.equal(parseCaseStage(params("monitor")), "contact");
});

test("ที่อยู่ของเมนูเดิมพาไปขั้นที่ตรงกัน", () => {
  assert.equal(parseCaseStage(params("reviews")), "contact");
  assert.equal(parseCaseStage(params("welfare")), "accept");
  assert.equal(parseCaseStage(params("welfare", null, "ACCEPTED")), "active");
});

test("เริ่มที่สีแดง ถ้าไม่มีให้ไปสีถัดไปที่มีเคส", () => {
  const none = { RED: 0, ORANGE: 0, YELLOW: 0, GREEN: 0, BLUE: 19, UNSET: 0 };
  assert.equal(firstColorWithCases({ ...none, RED: 1, UNSET: 22 }), "RED");
  assert.equal(firstColorWithCases({ ...none, YELLOW: 2, UNSET: 22 }), "YELLOW");
  assert.equal(firstColorWithCases({ ...none, UNSET: 1 }), "UNSET");
  assert.equal(firstColorWithCases(none), "RED");
});

test("จำนวนกำลังติดตามไม่รวมสีฟ้า", () => {
  const counts = { RED: 5, ORANGE: 4, YELLOW: 3, GREEN: 3, BLUE: 19, UNSET: 16 };
  assert.deepEqual(monitorStageCounts(counts), { active: 31, closed: 19 });
  assert.deepEqual(monitorStageCounts(null), { active: 0, closed: 0 });
});
