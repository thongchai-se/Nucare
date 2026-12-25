import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { STEP_SHEETS } from "./examples";
import { fillStudentPlacement } from "./fill-placement";
import { extractPairStep, extractStaffStep, extractStudentStep, type RawSheet } from "./parse-roster";
import { validateStaffRows, validateStudentRows } from "./validate";

const now = new Date("2026-12-25T12:00:00+07:00");
const STUDENT_HEADER = ["ลำดับ", "รหัสนักศึกษา *", "ชื่อ-นามสกุล *", "ชั้นปี", "กลุ่ม/เซค", "อีเมล", "เบอร์โทรศัพท์", "เบอร์ผู้ปกครอง"];
const PAIR_HEADER = ["ชื่ออาจารย์ที่ปรึกษา", "รหัสประจำตัว", "ชั้นปี", "ชื่อนักศึกษา", "เบอร์โทรศัพท์"];

const advisors: RawSheet = {
  name: "1 อาจารย์ที่ปรึกษา",
  rows: [
    ["รายชื่ออาจารย์ที่ปรึกษา ประจำปีการศึกษา 2569"],
    ["ลำดับ", "คำนำหน้า/ตำแหน่ง", "ชื่อ-นามสกุล *", "อีเมล *", "บทบาท", "ห้องพักอาจารย์"],
    [1, "รศ.ดร.", "สมใจ ตัวอย่าง", "somjai@uni.test", "", "6329"],
    [2, "อ.", "มานะ สมมติ", "", "", "6340"],
  ],
};
const students: RawSheet = {
  name: "2 นักศึกษา",
  rows: [
    ["รายชื่อนักศึกษา ชั้นปีที่ 1"],
    STUDENT_HEADER,
    [1, "690000001-1", "นางสาวใจดี ตัวอย่าง", 1, "", "", "", ""],
    ["", "", "", "", "", "", "", ""],
    ["รายชื่อนักศึกษา ชั้นปีที่ 5"],
    STUDENT_HEADER,
    [1, "650000002-2", "นายมีสุข ทดลอง", 5, "", "", "0811111111", ""],
  ],
};
const pairs: RawSheet = {
  name: "3 จับคู่ที่ปรึกษา",
  rows: [
    ["รายชื่อนักศึกษาที่อยู่ในความดูแล"],
    PAIR_HEADER,
    ["รศ.ดร. สมใจ ตัวอย่าง", "690000001-1", 1, "นางสาวใจดี ตัวอย่าง", "096-0000001"],
    ["", "650000002-2", 5, "นายมีสุข ทดลอง", "098-0000002"],
    ["", "", "", "", ""],
    PAIR_HEADER,
    ["", "680000003-3", 2, "นางสาวพรทิพย์ สมมติ", ""],
    ["อ. มานะ สมมติ", "670000004-4", 3, "นายกล้า ตัวอย่าง", ""],
  ],
};
const workbook = [advisors, students, pairs];

describe("แบบฟอร์มของคณะ (หัวตารางซ้ำกลางชีต จับคู่ด้วยชื่ออาจารย์)", () => {
  it("ขั้นที่ 1 อ่านอาจารย์ และบอกว่าขาดอีเมลเมื่อเว้นไว้", () => {
    const { staff, sheets } = extractStaffStep(workbook);
    assert.deepEqual(sheets, [advisors.name]);
    const { rows, issues } = validateStaffRows(staff);
    assert.deepEqual(rows.map((row) => row.email), ["somjai@uni.test"]);
    assert.deepEqual(issues.map((issue) => [issue.source.row, issue.message]), [[4, "กรุณากรอกอีเมล"]]);
  });

  it("ขั้นที่ 2 ข้ามหัวตารางซ้ำและชีตจับคู่ แต่เติมเบอร์ที่ว่างจากชีตจับคู่", () => {
    const step = extractStudentStep(workbook);
    assert.deepEqual([step.issues, step.sheets], [[], [students.name]]);
    assert.deepEqual(
      step.students.map((row) => [row.studentId, row.studyYear, row.phone, row.source.row]),
      [["690000001-1", 1, "096-0000001", 3], ["650000002-2", 5, "0811111111", 7]],
    );
  });

  it("ปี 5 ในไฟล์บันทึกเป็นปี 5", () => {
    const { rows, issues } = validateStudentRows(extractStudentStep(workbook).students);
    assert.deepEqual(issues, []);
    const placed = fillStudentPlacement(rows, [], now);
    assert.deepEqual(placed.rows.map((row) => row.studyYear), [1, 5]);
    assert.deepEqual([...placed.yearFrom.values()], ["file", "file"]);
  });

  it("ขั้นที่ 3 ใช้ชื่ออาจารย์แถวบนต่อให้แถวที่เว้นว่าง แต่ไม่ข้ามตาราง", () => {
    const step = extractPairStep(workbook);
    assert.deepEqual([step.issues, step.sheets], [[], [pairs.name]]);
    assert.deepEqual(
      step.pairs.map((pair) => [pair.studentId, pair.advisorName, pair.source.row]),
      [
        ["690000001-1", "รศ.ดร. สมใจ ตัวอย่าง", 3],
        ["650000002-2", "รศ.ดร. สมใจ ตัวอย่าง", 4],
        ["680000003-3", "", 7],
        ["670000004-4", "อ. มานะ สมมติ", 8],
      ],
    );
  });

  it("แบบฟอร์มที่ดาวน์โหลดอ่านกลับได้ครบทั้งสามขั้น", () => {
    const sheets = Object.values(STEP_SHEETS).map((sheet) => ({
      name: sheet.name,
      rows: [sheet.columns.map((column) => column.label), ...sheet.rows],
    }));
    const roster = extractStudentStep(sheets);
    assert.equal(validateStaffRows(extractStaffStep(sheets).staff).issues.length, 0);
    assert.equal(validateStudentRows(roster.students).issues.length, 0);
    const matched = extractPairStep(sheets).pairs;
    assert.equal(matched.length, roster.students.length);
    assert.ok(matched.every((pair) => pair.advisorName));
  });
});
