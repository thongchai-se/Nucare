import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateStudentRows } from "./validate";

const source = { sheet: "s", row: 2 };
const base = { name: "ทดสอบ", studyYear: 1, section: "1", advisorEmail: "", sourceRow: 2, source };

describe("validateStudentRows", () => {
  it("แปลงรหัส 10 หลักและส่งเบอร์โทรเฉพาะที่กรอก", () => {
    const { rows, issues } = validateStudentRows([
      { ...base, studentId: "6900000011", phone: "081-234-5678" },
      { ...base, studentId: "690000002-2" },
    ]);
    assert.deepEqual(issues, []);
    assert.equal(rows[0].studentId, "690000001-1");
    assert.equal(rows[0].phone, "0812345678");
    assert.equal("phone" in rows[1], false);
  });

  it("แจ้งเบอร์ผิดรูปแบบ รหัสซ้ำ และชั้นปีเกินช่วง", () => {
    const { rows, issues } = validateStudentRows([
      { ...base, studentId: "690000001-1", guardianPhone: "12345" },
      { ...base, studentId: "690000002-2", studyYear: 9 },
      { ...base, studentId: "690000002-2" },
    ]);
    assert.equal(rows.length, 0);
    assert.equal(issues.length, 3);
    assert.match(issues[0].message, /เบอร์ผู้ปกครอง/);
  });
});
