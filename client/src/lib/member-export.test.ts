import assert from "node:assert/strict";
import { test } from "node:test";
import { memberListDocument, memberReportDocument, type ExportedMember } from "./member-export";

const now = new Date("2026-12-31T05:00:00Z");
const member: ExportedMember = {
  name: "ตัวอย่าง หนึ่ง", email: null, studentId: "699000001-0", employeeId: "0012", studyYear: 1, section: "2",
  role: "ADVISOR", roles: ["ADVISOR", "INSTRUCTOR", "EXECUTIVE"], advisorName: null, status: "inactive", createdAt: "2026-06-01T05:00:00Z",
};

test("รายชื่อนักศึกษาและบุคลากรใช้คอลัมน์ของตัวเองและทุกแถวครบคอลัมน์", () => {
  for (const directory of ["students", "staff"] as const) {
    const [{ columns, rows }] = memberListDocument(directory, [member], now).tables;
    assert.equal(rows[0].length, columns.length);
  }
  assert.equal(memberListDocument("students", [member], now).filename, "nucare-students-2026-12-31");
});

test("บทบาทที่ใช้ชื่อเดียวกันแสดงครั้งเดียวและรหัสยังเป็นข้อความ", () => {
  const [row] = memberListDocument("staff", [member], now).tables[0].rows;
  assert.equal(row[0], "0012");
  assert.equal(row[3], "อาจารย์ที่ปรึกษา, ผู้บริหาร");
  assert.equal(row[4], "ระงับ");
});

test("รายงานสมาชิกมีสรุป แยกชั้นปี แยกหลักสูตร และสมาชิกใหม่", () => {
  const { tables } = memberReportDocument({
    academicYear: 2569, total: 5, active: 4, students: 4, staff: 1, newThisMonth: 1, newThisYear: 3,
    byStudyYear: [{ studyYear: 1, total: 3, active: 2 }, { studyYear: null, total: 1, active: 1 }],
    byProgram: [{ program: "พยาบาลศาสตรบัณฑิต", total: 3, active: 2 }, { program: null, total: 1, active: 1 }],
    newByMonth: [{ month: "2026-06", label: "มิ.ย. 69", students: 2, staff: 1 }],
  }, now);
  assert.deepEqual(tables[0].rows.at(-1), ["สมาชิกใหม่ปีการศึกษา 2569", 3]);
  assert.deepEqual(tables[1].rows[1], ["ไม่ระบุชั้นปี", 1, 1]);
  assert.deepEqual(tables[2].rows, [["พยาบาลศาสตรบัณฑิต", 3, 2], ["ไม่ระบุหลักสูตร", 1, 1]]);
  assert.deepEqual(tables[3].rows, [["มิ.ย. 69", 2, 1]]);
});
