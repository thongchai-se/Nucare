import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { studyYearFromStudentId } from "./study-year";

const at = (date: string, studentId: string) => studyYearFromStudentId(studentId, new Date(date));

describe("studyYearFromStudentId", () => {
  it("คิดจากรหัสและปีการศึกษา ปีถัดไปจึงได้ชั้นสูงขึ้นหนึ่งปี", () => {
    assert.deepEqual(at("2026-12-23T12:00:00+07:00", "693060001-1"), { studyYear: 1, beyondLastYear: false });
    assert.deepEqual(at("2027-12-23T12:00:00+07:00", "693060001-1"), { studyYear: 2, beyondLastYear: false });
    assert.deepEqual(at("2026-12-23T12:00:00+07:00", "663060001-1"), { studyYear: 4, beyondLastYear: false });
  });

  it("ขึ้นปีการศึกษาใหม่วันที่ 1 มิถุนายน ตามเวลาไทย", () => {
    assert.equal(at("2027-05-31T23:59:00+07:00", "693060001-1").studyYear, 1);
    assert.equal(at("2027-06-01T00:00:00+07:00", "693060001-1").studyYear, 2);
  });

  it("รหัสที่เกินปีสุดท้ายได้ปีสุดท้ายและต้องตรวจ รหัสของปีหน้าได้ปี 1", () => {
    assert.deepEqual(at("2026-12-23T12:00:00+07:00", "653060001-1"), { studyYear: 4, beyondLastYear: true });
    assert.deepEqual(at("2026-12-23T12:00:00+07:00", "703060001-1"), { studyYear: 1, beyondLastYear: false });
  });
});
