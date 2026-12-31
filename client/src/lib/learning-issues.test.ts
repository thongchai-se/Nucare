import assert from "node:assert/strict";
import { test } from "node:test";
import {
  countLearningActions, courseTitle, filterLearningIssues, isStepOverdue, learningNextAction, learningProblem, learningReportFormSchema, learningStatus,
  type LearningIssue, type LearningStep,
} from "./learning-issues";

const now = new Date("2026-12-31T05:00:00Z");
const step = (changed: Partial<LearningStep> = {}): LearningStep =>
  ({ id: "p1", title: "ฝึกชดเชย", owner: "STUDENT", dueAt: null, doneAt: null, result: null, ...changed });
const issue = (changed: Partial<LearningIssue> = {}): LearningIssue => ({
  id: "i1", type: "PRACTICE", category: "ABSENCE", courseCode: "NU 111", courseName: "ฝึกปฏิบัติตัวอย่าง", practiceSite: null, absenceCount: 3,
  occurredAt: "2026-12-01T17:00:00Z", createdAt: "2026-12-20T05:00:00Z", details: "ขาดฝึก", resolvedAt: null, resolutionNote: null, resolvedByName: null,
  reporterName: "อาจารย์ ก", isReporter: false, isAdvisee: true, isResponsible: true,
  student: { id: "s1", name: "นักศึกษา ข", studentId: "660000001-1", studyYear: 2, section: null }, steps: [], ...changed,
});

test("สรุปปัญหาบอกจำนวนครั้งเฉพาะการขาด", () => {
  assert.equal(learningProblem(issue()), "ขาดฝึก 3 ครั้ง");
  assert.equal(learningProblem(issue({ type: "COURSE", category: "PERFORMANCE", absenceCount: null })), "ผลการเรียนต่ำ");
  assert.equal(learningProblem(issue({ category: "OTHER", absenceCount: null })), "ปัญหาการฝึกอื่น ๆ");
  assert.equal(courseTitle({ courseCode: null, courseName: "วิชา ก" }), "วิชา ก");
});

test("ขั้นตอนเลยกำหนดเมื่อพ้นวันกำหนดตามปฏิทินไทย", () => {
  const due = "2026-12-30T17:00:00.000Z"; // 31 ธ.ค. เวลาไทย
  assert.equal(isStepOverdue(step({ dueAt: due }), new Date("2026-12-31T16:59:59Z")), false);
  assert.equal(isStepOverdue(step({ dueAt: due }), new Date("2026-12-31T17:00:00Z")), true);
  assert.equal(isStepOverdue(step({ dueAt: due, doneAt: "2026-12-31T01:00:00Z" }), new Date("2027-01-05T00:00:00Z")), false);
});

test("บอกสิ่งที่ต้องทำต่อ: วางแผน ตามเรื่องที่เลยกำหนด และปิดเรื่องเมื่อครบ", () => {
  assert.equal(learningNextAction(issue(), now)?.state, "PLAN");
  assert.equal(learningNextAction(issue({ steps: [step({ dueAt: "2027-01-10T17:00:00Z" })] }), now), null);
  const late = learningNextAction(issue({ steps: [step({ dueAt: "2026-12-20T17:00:00Z" }), step({ dueAt: "2026-12-10T17:00:00Z", title: "นัดคุย" })] }), now);
  assert.deepEqual([late?.state, late?.at, late?.text], ["DUE", "2026-12-10T17:00:00Z", "เลยกำหนด: นัดคุย"]);
  const done = learningNextAction(issue({ steps: [step({ doneAt: "2026-12-29T00:00:00Z" }), step({ doneAt: "2026-12-22T00:00:00Z" })] }), now);
  assert.deepEqual([done?.state, done?.at], ["CLOSE", "2026-12-29T00:00:00Z"]);
  assert.equal(learningNextAction(issue({ resolvedAt: "2026-12-30T00:00:00Z" }), now), null);
  assert.equal(countLearningActions([issue(), issue({ isResponsible: false }), issue({ steps: [step()] })], now), 1);
});

test("กรองตามสถานะ ความเกี่ยวข้อง และคำค้น", () => {
  const issues = [
    issue({ id: "wait" }), issue({ id: "help", steps: [step()], isAdvisee: false, isReporter: true }),
    issue({ id: "done", steps: [step()], resolvedAt: "2026-12-30T00:00:00Z" }),
  ];
  const ids = (filter: Partial<Parameters<typeof filterLearningIssues>[1]>) =>
    filterLearningIssues(issues, { search: "", scope: "ALL", status: "ALL", ...filter }).map(({ id }) => id);
  assert.deepEqual(issues.map(learningStatus), ["WAITING", "HELPING", "RESOLVED"]);
  assert.deepEqual(ids({ status: "OPEN" }), ["wait", "help"]);
  assert.deepEqual(ids({ status: "RESOLVED" }), ["done"]);
  assert.deepEqual(ids({ scope: "REPORTED" }), ["help"]);
  assert.deepEqual(ids({ scope: "ADVISEE", search: "nu 111" }), ["wait", "done"]);
  assert.deepEqual(ids({ search: "ไม่มี" }), []);
});

test("ฟอร์มแจ้งปัญหาส่งเฉพาะช่องที่เกี่ยวกับประเภทที่เลือก", () => {
  const form = {
    studentId: "s1", type: "COURSE", category: "PERFORMANCE", absenceCount: "3", courseCode: " ", courseName: " วิชา ก ",
    practiceSite: "หอผู้ป่วย", occurredAt: "2026-12-01", details: "คะแนนต่ำ",
  };
  assert.deepEqual(learningReportFormSchema.parse(form), {
    studentId: "s1", type: "COURSE", category: "PERFORMANCE", courseName: "วิชา ก", occurredAt: "2026-12-01", details: "คะแนนต่ำ",
  });
  const practice = learningReportFormSchema.parse({ ...form, type: "PRACTICE", category: "ABSENCE" });
  assert.deepEqual([practice.absenceCount, practice.practiceSite], [3, "หอผู้ป่วย"]);
  for (const changed of [{ category: "ABSENCE", absenceCount: "" }, { category: "ABSENCE", absenceCount: "0" }, { category: "ABSENCE", absenceCount: "201" }, { studentId: "" }, { details: " " }, { category: "" }]) {
    assert.equal(learningReportFormSchema.safeParse({ ...form, ...changed }).success, false, JSON.stringify(changed));
  }
});
