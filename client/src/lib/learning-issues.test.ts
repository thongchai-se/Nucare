import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LEARNING_CATEGORIES, canPlanLearning, countLearningActions, courseTitle, filterLearningIssues, isStepOverdue, learningNextAction, learningNow, learningProblem, learningRelation,
  learningReportFormSchema, learningStage, learningStatus, stepOwnerName, stepOwnerOption, suggestedSteps,
  type LearningIssue, type LearningStep,
} from "./learning-issues";

const now = new Date("2026-12-31T05:00:00Z");
const step = (changed: Partial<LearningStep> = {}): LearningStep =>
  ({ id: "p1", title: "ฝึกชดเชย", owner: "STUDENT", dueAt: null, doneAt: null, result: null, ...changed });
const issue = (changed: Partial<LearningIssue> = {}): LearningIssue => ({
  id: "i1", type: "PRACTICE", category: "ABSENCE", courseCode: "NU 111", courseName: "ฝึกปฏิบัติตัวอย่าง", practiceSite: null, absenceCount: 3,
  occurredAt: "2026-12-01T17:00:00Z", createdAt: "2026-12-20T05:00:00Z", details: "ขาดฝึก", resolvedAt: null, resolutionNote: null, resolvedByName: null,
  reporterName: "อาจารย์ ก", advisorNames: ["อาจารย์ ข"], reporterIsAdvisor: false, isReporter: false, instructorName: "อาจารย์ ก", isInstructor: false, isAdvisee: true, isResponsible: true,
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

test("กรองตามฝ่ายที่ต้องทำต่อและคำค้น ไม่นับเรื่องเดียวซ้ำสองกลุ่ม", () => {
  const issues = [
    issue({ id: "wait" }), issue({ id: "help", steps: [step()], isAdvisee: false, isReporter: true, isResponsible: false }),
    issue({ id: "done", steps: [step()], resolvedAt: "2026-12-30T00:00:00Z" }),
  ];
  const ids = (filter: Partial<Parameters<typeof filterLearningIssues>[1]>) =>
    filterLearningIssues(issues, { search: "", status: "MINE", ...filter }, now).map(({ id }) => id);
  assert.deepEqual(issues.map(learningStatus), ["WAITING", "HELPING", "RESOLVED"]);
  assert.deepEqual(ids({}), ["wait"]);
  assert.deepEqual(ids({ status: "OTHERS" }), ["help"]);
  assert.deepEqual(ids({ status: "RESOLVED" }), ["done"]);
  assert.deepEqual(ids({ search: "nu 111" }), ["wait"]);
  assert.deepEqual(ids({ search: "ไม่มี" }), []);
});

test("ฟอร์มแจ้งปัญหาส่งเฉพาะช่องที่เกี่ยวกับประเภทที่เลือก", () => {
  const form = {
    students: [{ studentId: "s1", absenceCount: "3" }, { studentId: "s2", absenceCount: "5" }], type: "COURSE", category: "PERFORMANCE", courseCode: " ", courseName: " วิชา ก ",
    practiceSite: "หอผู้ป่วย", occurredAt: "2026-12-01", details: "คะแนนต่ำ",
  };
  assert.deepEqual(learningReportFormSchema.parse(form), {
    students: [{ studentId: "s1" }, { studentId: "s2" }], type: "COURSE", category: "PERFORMANCE", courseName: "วิชา ก", occurredAt: "2026-12-01", details: "คะแนนต่ำ",
  });
  const practice = learningReportFormSchema.parse({ ...form, type: "PRACTICE", category: "ABSENCE" });
  assert.deepEqual([practice.students, practice.practiceSite], [[{ studentId: "s1", absenceCount: 3 }, { studentId: "s2", absenceCount: 5 }], "หอผู้ป่วย"]);
  const absent = (absenceCount: string) => ({ category: "ABSENCE", students: [{ studentId: "s1", absenceCount: "3" }, { studentId: "s2", absenceCount }] });
  for (const changed of [absent(""), absent("0"), absent("201"), { students: [] }, { details: " " }, { category: "" }]) {
    assert.equal(learningReportFormSchema.safeParse({ ...form, ...changed }).success, false, JSON.stringify(changed));
  }
});

test("ทุกฝ่ายเห็นว่าเรื่องรอใคร ผู้แจ้งมีงานเฉพาะขั้นตอนของผู้สอน", () => {
  const reporter = { isReporter: true, isInstructor: true, isAdvisee: false, isResponsible: false };
  assert.equal(learningNow(issue(reporter), now), "รอ อาจารย์ ข วางแผนช่วย");
  assert.equal(learningNextAction(issue(reporter), now), null);

  const teach = step({ id: "t", title: "นัดฝึก", owner: "INSTRUCTOR" });
  const steps = [step({ doneAt: "2026-12-29T00:00:00Z" }), teach];
  assert.deepEqual([learningNextAction(issue({ ...reporter, steps }), now)?.state, learningNow(issue({ ...reporter, steps }), now)], ["STEP", "ถึงตาคุณ: นัดฝึก"]);
  assert.equal(learningNow(issue({ steps }), now), "รอ อาจารย์ ก: นัดฝึก");
  assert.equal(learningNow(issue({ steps: [step()] }), now), "รอนักศึกษา: ฝึกชดเชย");
  assert.equal(learningNow(issue({ steps: [step({ owner: "REGISTRAR", title: "เพิ่มวิชา" })] }), now), "ประสานงานทะเบียน: เพิ่มวิชา");

  const finished = [step({ doneAt: "2026-12-29T00:00:00Z" })];
  assert.equal(learningNow(issue({ ...reporter, steps: finished }), now), "ทำครบแล้ว รอ อาจารย์ ข ปิดเรื่อง");
  assert.deepEqual([issue(), issue({ steps }), issue({ steps: finished }), issue({ resolvedAt: "2026-12-30T00:00:00Z" })].map(learningStage), [1, 2, 3, 4]);
});

test("ไม่เดาชื่อผู้สอนเมื่อที่ปรึกษาเป็นผู้แจ้งเอง", () => {
  assert.equal(stepOwnerName("INSTRUCTOR", issue({ reporterIsAdvisor: true, isReporter: true, isInstructor: true, instructorName: null })), "อาจารย์ผู้สอน/นิเทศ");
  assert.equal(stepOwnerName("INSTRUCTOR", issue()), "อาจารย์ ก");
  assert.equal(stepOwnerName("ADVISOR", issue()), "คุณ");
  assert.equal(stepOwnerOption("ADVISOR", issue()), "คุณ (อาจารย์ที่ปรึกษา)");
  assert.equal(stepOwnerOption("STUDENT", issue()), "นักศึกษา");
  assert.equal(stepOwnerName("ADVISOR", issue({ isResponsible: false, advisorNames: [] })), "อาจารย์ที่ปรึกษา");
});

test("บอกว่าใครแจ้งใครตามหน้าที่ของผู้ใช้ในเรื่องนั้น", () => {
  const text = (changed: Partial<LearningIssue>) => { const { text: line, role } = learningRelation(issue(changed)); return `${line} | ${role}`; };
  assert.equal(text({}), "อาจารย์ ก แจ้งคุณ | คุณเป็นที่ปรึกษา");
  assert.equal(text({ isReporter: true }), "คุณบันทึกเอง | คุณเป็นที่ปรึกษา");
  assert.equal(text({ isReporter: true, isAdvisee: false }), "คุณแจ้ง อาจารย์ ข | คุณเป็นผู้สอน");
  assert.equal(text({ isReporter: true, isAdvisee: false, advisorNames: [] }), "คุณบันทึกเอง | นักศึกษายังไม่มีที่ปรึกษา คุณดูแลเรื่องนี้");
  assert.equal(text({ isInstructor: true, isAdvisee: false }), "อาจารย์ ข ขอให้คุณช่วย | คุณเป็นผู้สอน");
  assert.equal(text({ isInstructor: true, isAdvisee: false, reporterIsAdvisor: true, advisorNames: ["อาจารย์ ก", "อาจารย์ ข"] }), "อาจารย์ ก ขอให้คุณช่วย | คุณเป็นผู้สอน");
});

test("อาจารย์ผู้สอนที่ถูกเลือกมีงานเฉพาะขั้นตอนของตน ถ้ายังไม่เลือกที่ปรึกษาเป็นคนประสาน", () => {
  const steps = [step({ id: "t", title: "นัดทบทวน", owner: "INSTRUCTOR" })];
  const helper = issue({ steps, instructorName: "อาจารย์ ค", isInstructor: true, isAdvisee: false, isResponsible: false });
  assert.equal(learningNow(helper, now), "ถึงตาคุณ: นัดทบทวน");
  assert.equal(canPlanLearning(helper), false);
  assert.equal(learningNow(issue({ steps, instructorName: "อาจารย์ ค" }), now), "รอ อาจารย์ ค: นัดทบทวน");
  assert.equal(learningNow(issue({ steps, instructorName: null, isInstructor: true, isReporter: true }), now), "ประสานอาจารย์ผู้สอน: นัดทบทวน");
});

test("ทุกปัญหามีขั้นตอนแนะนำที่ไม่ซ้ำกัน และการลงทะเบียนประสานงานทะเบียน", () => {
  for (const type of ["COURSE", "PRACTICE"] as const) for (const { value } of LEARNING_CATEGORIES[type]) {
    const titles = suggestedSteps({ type, category: value }).map(({ title }) => title);
    assert.ok(titles.length >= 2 && new Set(titles).size === titles.length, `${type} ${value}`);
  }
  assert.ok(suggestedSteps({ type: "COURSE", category: "REGISTRATION" }).some(({ owner }) => owner === "REGISTRAR"));
});
