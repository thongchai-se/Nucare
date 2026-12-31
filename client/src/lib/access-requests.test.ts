import assert from "node:assert/strict";
import { test } from "node:test";
import { accessApprovalSchema, accessRequestCode, studentIdFromRequest } from "./access-requests";

test("AR-01 แปลงรหัสจาก KKU SSO เป็นรูปแบบของระบบ และไม่เดาเมื่อไม่ใช่รหัสนักศึกษา", () => {
  assert.equal(studentIdFromRequest({ studentId: "9900000011" }), "990000001-1");
  assert.equal(studentIdFromRequest({ studentId: "990000001-1" }), "990000001-1");
  assert.equal(studentIdFromRequest({ studentId: "E1" }), "");
  assert.equal(studentIdFromRequest({ studentId: null }), "");
  assert.equal(accessRequestCode({ studentId: null, employeeId: "E1" }), "E1");
});

test("AR-02 นักศึกษาต้องมีรหัส ชั้นปี และเซค ส่วนบทบาทผู้ดูแลระบบใช้ไม่ได้", () => {
  const student = { role: "STUDENT", name: "ผู้ใช้ ตัวอย่าง", studentId: "990000001-1", studyYear: "2", section: "1" };
  assert.equal(accessApprovalSchema.safeParse(student).success, true);
  for (const invalid of [
    { ...student, studentId: "" }, { ...student, studyYear: "" }, { ...student, section: " " }, { ...student, name: "" }, { ...student, role: "ADMIN" },
  ]) assert.equal(accessApprovalSchema.safeParse(invalid).success, false, JSON.stringify(invalid));
  assert.deepEqual(accessApprovalSchema.parse({ ...student, role: "ADVISOR" }), { role: "ADVISOR", name: "ผู้ใช้ ตัวอย่าง" });
});
