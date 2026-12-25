import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractStudentStep } from "./parse-roster";
import { fillStudentPlacement, reviewComputedYears } from "./fill-placement";
import { validateStudentRows } from "./validate";

const now = new Date("2026-12-23T12:00:00+07:00");
const NAMES = ["รหัสนักศึกษา", "ชื่อ", "นามสกุล"];
const read = (rows: (string | number)[][]) => {
  const step = extractStudentStep([{ name: "รายชื่อ", rows }]);
  return { fileIssues: step.issues, count: step.students.length, ...validateStudentRows(step.students) };
};
const placed = (rows: { studyYear: number; section: string }[]) => rows.map((row) => [row.studyYear, row.section]);

describe("ไฟล์รายชื่อที่ไม่ได้กรอกชั้นปีหรือกลุ่ม", () => {
  it("รับไฟล์ที่มีแค่รหัส ชื่อ และนามสกุล คนใหม่คิดชั้นปีจากรหัสและอยู่กลุ่ม 1", () => {
    const file = read([NAMES, ["693060001-1", "ใจดี", "ตัวอย่าง"], ["653060002-2", "ใจเย็น", "ตัวอย่าง"]]);
    assert.deepEqual([file.fileIssues, file.issues], [[], []]);
    const { rows, yearFrom } = fillStudentPlacement(file.rows, [], now);
    assert.deepEqual(placed(rows), [[1, "1"], [5, "1"]]);
    assert.deepEqual([...yearFrom.values()], ["id", "check"]);
  });

  it("คนที่มีบัญชีแล้วใช้ชั้นปีและกลุ่มเดิม แม้ซ้ำชั้น", () => {
    const file = read([NAMES, ["653060002-2", "ใจเย็น", "ตัวอย่าง"]]);
    const { rows, yearFrom } = fillStudentPlacement(file.rows, [{ studentId: "653060002-2", studyYear: 1, section: "2" }], now);
    assert.deepEqual(placed(rows), [[1, "2"]]);
    assert.deepEqual([...yearFrom.values()], ["stored"]);
  });

  it("กรอกชั้นปีเฉพาะคนที่ซ้ำชั้นได้ ค่าในไฟล์มาก่อนค่าเดิม", () => {
    const file = read([[...NAMES, "ชั้นปี", "กลุ่ม/เซค"], ["653060002-2", "ใจเย็น", "ตัวอย่าง", 1, ""], ["693060001-1", "ใจดี", "ตัวอย่าง", "", 3]]);
    const { rows, yearFrom } = fillStudentPlacement(file.rows, [{ studentId: "653060002-2", studyYear: 2, section: "2" }], now);
    assert.deepEqual(placed(rows), [[1, "2"], [1, "3"]]);
    assert.deepEqual([...yearFrom.values()], ["file", "id"]);
  });

  it("ตัวอย่างก่อนนำเข้าให้คนที่ควรตรวจขึ้นก่อน และนับเฉพาะคนที่ระบบคิดให้", () => {
    const file = read([
      [...NAMES, "ชั้นปี"],
      ["693060001-1", "ใจดี", "ตัวอย่าง", ""],
      ["683060002-2", "ใจเย็น", "ตัวอย่าง", ""],
      ["673060003-3", "ใจงาม", "ตัวอย่าง", 1],
      ["643060004-4", "ใจกล้า", "ตัวอย่าง", ""],
      ["663060005-5", "ใจแข็ง", "ตัวอย่าง", ""],
    ]);
    const stored = [{ studentId: "663060005-5", studyYear: 3, section: "1" }];
    const review = reviewComputedYears(fillStudentPlacement(file.rows, stored, now));
    assert.deepEqual(review.rows.map((row) => row.studentId.slice(0, 2)), ["64", "68", "69", "66", "67"]);
    assert.deepEqual(review.byYear, [[1, 1], [2, 1], [6, 1]]);
  });

  it("ชั้นปีที่กรอกผิดยังต้องแก้ ไม่ถูกเติมทับ", () => {
    for (const wrong of [8, "ปีหนึ่ง"]) {
      const file = read([[...NAMES, "ชั้นปี"], ["693060001-1", "ใจดี", "ตัวอย่าง", wrong]]);
      assert.equal(file.rows.length, 0);
      assert.match(file.issues[0].message, /ชั้นปีต้องอยู่ระหว่าง/);
    }
  });
});
