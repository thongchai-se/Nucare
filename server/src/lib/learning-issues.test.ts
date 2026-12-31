import assert from "node:assert/strict";
import { test } from "node:test";
import { learningIssueReportSchema, learningIssueSavedMessage, learningResolveSchema, learningStepSchema, learningStepUpdateSchema } from "./learning-issues";

const course = {
  type: "COURSE", studentId: "s1", category: "PERFORMANCE", courseCode: "NU 123456", courseName: "วิชาตัวอย่าง",
  occurredAt: "2026-01-15", details: "คะแนนกลางภาคต่ำกว่าเกณฑ์",
};
const { courseCode: _code, ...practiceBase } = course;
const practice = { ...practiceBase, type: "PRACTICE", category: "ABSENCE", absenceCount: 2, practiceSite: "หอผู้ป่วยตัวอย่าง" };
const accepts = (input: unknown) => learningIssueReportSchema.safeParse(input).success;

test("LI-01 รับปัญหารายวิชาและปัญหาการฝึก", () => {
  assert.equal(accepts(course), true);
  assert.equal(accepts(practice), true);
});

test("LI-02 จำนวนครั้งต้องมาคู่กับการขาดเท่านั้น และแหล่งฝึกมีเฉพาะการฝึก", () => {
  assert.equal(accepts({ ...practice, absenceCount: undefined }), false);
  assert.equal(accepts({ ...course, absenceCount: 2 }), false);
  assert.equal(accepts({ ...practice, absenceCount: 0 }), false);
  assert.equal(accepts({ ...course, practiceSite: "หอผู้ป่วยตัวอย่าง" }), false);
});

test("LI-03 ปฏิเสธวันในอนาคต วันที่ไม่มีจริง ช่องว่าง และค่าที่ไม่รู้จัก", () => {
  for (const changed of [{ occurredAt: "2099-01-01" }, { occurredAt: "2026-02-30" }, { courseName: "  " }, { details: "" }, { category: "X" }, { reporterId: "u1" }]) {
    assert.equal(accepts({ ...course, ...changed }), false, JSON.stringify(changed));
  }
});

test("LI-04 ขั้นตอนในแผนต้องมีผู้รับผิดชอบและกำหนดไม่ย้อนหลัง", () => {
  const step = { title: "นัดสอนเสริม", owner: "INSTRUCTOR" };
  assert.equal(learningStepSchema.safeParse(step).success, true);
  assert.equal(learningStepSchema.safeParse({ ...step, dueAt: "2099-01-01" }).success, true);
  for (const changed of [{ dueAt: "2020-01-01" }, { owner: "PARENT" }, { title: " " }, { doneAt: "2026-01-01" }]) {
    assert.equal(learningStepSchema.safeParse({ ...step, ...changed }).success, false, JSON.stringify(changed));
  }
  assert.equal(learningStepUpdateSchema.safeParse({ done: true, result: "เรียนครบแล้ว" }).success, true);
  assert.equal(learningStepUpdateSchema.safeParse({ done: false, result: "x" }).success, false);
  assert.equal(learningResolveSchema.safeParse({ note: "" }).success, false);
});

test("LI-05 ข้อความตอบผู้แจ้งตรงกับผู้ที่ได้รับเรื่อง", () => {
  assert.match(learningIssueSavedMessage({ hasAdvisor: true, notifiedAdvisorCount: 1 }), /อาจารย์ที่ปรึกษาเห็น/);
  assert.match(learningIssueSavedMessage({ hasAdvisor: true, notifiedAdvisorCount: 0 }), /วางแผนช่วยเหลือต่อ/);
  assert.match(learningIssueSavedMessage({ hasAdvisor: false, notifiedAdvisorCount: 0 }), /ยังไม่มีอาจารย์ที่ปรึกษา/);
});
