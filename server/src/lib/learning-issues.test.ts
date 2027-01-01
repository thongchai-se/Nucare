import assert from "node:assert/strict";
import { test } from "node:test";
import { learningIssueReportSchema, learningIssueSavedMessage, learningResolveSchema, learningStepSchema, learningStepsSchema, learningStepUpdateSchema } from "./learning-issues";

const course = {
  type: "COURSE", students: [{ studentId: "s1" }] as unknown[], category: "PERFORMANCE", courseCode: "NU 123456", courseName: "วิชาตัวอย่าง",
  occurredAt: "2026-01-15", details: "คะแนนกลางภาคต่ำกว่าเกณฑ์",
};
const { courseCode: _code, ...practiceBase } = course;
const practice = { ...practiceBase, type: "PRACTICE", category: "ABSENCE", students: [{ studentId: "s1", absenceCount: 2 }] as unknown[], practiceSite: "หอผู้ป่วยตัวอย่าง" };
const accepts = (input: unknown) => learningIssueReportSchema.safeParse(input).success;

test("LI-01 รับปัญหารายวิชาและปัญหาการฝึก", () => {
  assert.equal(accepts(course), true);
  assert.equal(accepts(practice), true);
});

test("LI-02 จำนวนครั้งต้องมาคู่กับการขาดเท่านั้น และแหล่งฝึกมีเฉพาะการฝึก", () => {
  assert.equal(accepts({ ...practice, students: [{ studentId: "s1", absenceCount: 2 }, { studentId: "s2" }] }), false);
  assert.equal(accepts({ ...course, students: [{ studentId: "s1", absenceCount: 2 }] }), false);
  assert.equal(accepts({ ...practice, students: [{ studentId: "s1", absenceCount: 0 }] }), false);
  assert.equal(accepts({ ...course, practiceSite: "หอผู้ป่วยตัวอย่าง" }), false);
});

test("LI-06 แจ้งหลายคนพร้อมกันได้ไม่เกินสามสิบคนและไม่ซ้ำกัน", () => {
  const people = (count: number) => Array.from({ length: count }, (_, index) => ({ studentId: `s${index}` }));
  assert.deepEqual([0, 2, 30, 31].map((count) => accepts({ ...course, students: people(count) })), [false, true, true, false]);
  assert.equal(accepts({ ...course, students: [{ studentId: "s1" }, { studentId: "s1" }] }), false);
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
  const accepts = (steps: unknown[]) => learningStepsSchema.safeParse({ steps }).success;
  assert.deepEqual([accepts([step, step]), accepts([]), accepts(Array(21).fill(step))], [true, false, false]);
  assert.equal(learningStepUpdateSchema.safeParse({ done: true, result: "เรียนครบแล้ว" }).success, true);
  assert.equal(learningStepUpdateSchema.safeParse({ done: false, result: "x" }).success, false);
  assert.equal(learningResolveSchema.safeParse({ note: "" }).success, false);
});

test("LI-05 ข้อความตอบผู้แจ้งตรงกับผู้ที่ได้รับเรื่อง", () => {
  assert.match(learningIssueSavedMessage({ ids: ["a"], notifiedAdvisorCount: 1, withoutAdvisorCount: 0 }), /อาจารย์ที่ปรึกษาเห็น/);
  assert.match(learningIssueSavedMessage({ ids: ["a"], notifiedAdvisorCount: 0, withoutAdvisorCount: 0 }), /วางแผนช่วยเหลือต่อ/);
  assert.match(learningIssueSavedMessage({ ids: ["a"], notifiedAdvisorCount: 0, withoutAdvisorCount: 1 }), /ยังไม่มีอาจารย์ที่ปรึกษา/);
  assert.equal(learningIssueSavedMessage({ ids: ["a", "b", "c"], notifiedAdvisorCount: 1, withoutAdvisorCount: 1 }),
    "บันทึกแล้ว 3 คน ส่งถึงอาจารย์ที่ปรึกษาของแต่ละคนแล้ว มี 1 คนที่ยังไม่มีอาจารย์ที่ปรึกษา คุณวางแผนช่วยเหลือเองได้");
});
