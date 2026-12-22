import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bangkokDatetimeInputValue,
  isScheduleAtOnOrAfterNow,
  localDateInputValue,
  localDatetimeInputValue,
  scheduleDateInputMin,
  scheduleDatetimeInputMin,
} from "./schedule-datetime";

describe("schedule-datetime helpers", () => {
  it("SDT-01 จัดรูปแบบวันที่/วันเวลาท้องถิ่นสำหรับ input", () => {
    const sample = new Date(2026, 10, 15, 18, 59, 0);
    assert.equal(localDateInputValue(sample), "2026-11-15");
    assert.equal(localDatetimeInputValue(sample), "2026-11-15T18:59");
    assert.equal(scheduleDateInputMin(sample), "2026-11-15");
    assert.equal(scheduleDatetimeInputMin(sample), "2026-11-15T18:59");
  });

  it("SDT-02 กันเลือกเวลาย้อนหลังโดยเผื่อ clock skew", () => {
    const now = new Date("2026-11-15T12:00:00.000Z");
    assert.equal(isScheduleAtOnOrAfterNow(new Date("2026-11-15T12:00:00.000Z"), now), true);
    assert.equal(isScheduleAtOnOrAfterNow(new Date("2026-11-15T11:59:50.000Z"), now), true);
    assert.equal(isScheduleAtOnOrAfterNow(new Date("2026-11-15T11:00:00.000Z"), now), false);
  });

  it("SDT-03 แปลง ISO เป็น YYYY-MM-DDTHH:mm ตามเวลา Asia/Bangkok โดยไม่ขึ้นกับ timezone ของเครื่อง", () => {
    assert.equal(bangkokDatetimeInputValue("2026-11-15T07:30:00.000Z"), "2026-11-15T14:30");
    assert.equal(bangkokDatetimeInputValue("2026-11-15T18:05:00.000Z"), "2026-11-16T01:05");
    assert.equal(bangkokDatetimeInputValue("2026-12-31T17:00:00.000Z"), "2027-01-01T00:00");
    assert.equal(bangkokDatetimeInputValue("2026-11-15T09:15:00+07:00"), "2026-11-15T09:15");
    assert.equal(bangkokDatetimeInputValue("2026-11-15T09:15:00-05:00"), "2026-11-15T21:15");
    assert.equal(
      new Date(`${bangkokDatetimeInputValue("2026-11-15T07:30:00.000Z")}+07:00`).toISOString(),
      "2026-11-15T07:30:00.000Z"
    );
  });

  it("SDT-04 คืนสตริงว่างเมื่อ ISO ของวันเวลาไม่ถูกต้อง", () => {
    assert.equal(bangkokDatetimeInputValue(""), "");
    assert.equal(bangkokDatetimeInputValue("   "), "");
    assert.equal(bangkokDatetimeInputValue("not-a-date"), "");
    assert.equal(bangkokDatetimeInputValue("2026-13-45T99:99:00Z"), "");
  });
});
