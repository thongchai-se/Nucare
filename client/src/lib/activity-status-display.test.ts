import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { presentActivityStatus } from "./activity-status-display";

describe("activity-status-display", () => {
  it("แสดงผลนัดที่เซิร์ฟเวอร์แปลเป็นไทยแล้ว", () => {
    for (const status of ["พบแล้ว", "ไม่มาตามนัด"]) {
      assert.deepEqual(presentActivityStatus("CONSULTATION", status), { label: status, tone: "done" });
    }
  });

  it("ไม่โชว์ enum อังกฤษดิบ", () => {
    assert.equal(presentActivityStatus("REFERRAL", "PENDING")?.label, "รอรับเคส");
    assert.equal(presentActivityStatus("EMERGENCY", "OPEN")?.label, "รอรับเรื่อง");
    assert.equal(presentActivityStatus("CONSULTATION", "CANCELLED")?.label, "ยกเลิก");
    assert.equal(presentActivityStatus("ASSESSMENT", "high")?.label, "เสี่ยงสูง");
    assert.equal(presentActivityStatus("ASSESSMENT", "เสี่ยงสูง")?.label, "เสี่ยงสูง");
    assert.equal(presentActivityStatus("CARE", "UNKNOWN_XYZ")?.label, "ไม่ทราบสถานะ");
  });
});
