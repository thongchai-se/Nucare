import assert from "node:assert/strict";
import { it } from "node:test";
import { activeTodayTab, buildAdvisorToday, groupAgendaByDay, groupTodayByAction, isContactFirst, isOverdue, waitingLabel } from "./advisor-today";
import type { LearningIssue } from "./learning-issues";

const student = (id: string, riskLevel: "high" | "none" = "none") => ({ id, name: `นศ ${id}`, studentId: id, year: "1", riskLevel });
const review = (id: string, followUp: "WAITING" | "ACKNOWLEDGED" | "FOLLOWED_UP", extra = {}) => ({
  responseId: `r-${id}`, studentUserId: id, studentName: `นศ ${id}`, studentCode: id, year: "1",
  riskLevel: "high" as const, urgent: false, submittedAt: "2026-12-30T01:00:00Z", followUp, ...extra,
});
const alert = (id: string, studentId: string | null, extra = {}) => ({
  id, studentId, type: "BEHAVIOR_REPORTED", sourceType: "BehaviorRecord", priority: "MEDIUM", status: "OPEN",
  title: "ข้อสังเกตจากอาจารย์", createdAt: "2026-12-29T01:00:00Z", ...extra,
});
const consult = (id: string, studentId: string, status: string) => ({
  id, studentId, studentName: `นศ ${studentId}`, studentCode: studentId, year: "1", status,
  createdAt: "2026-12-28T01:00:00Z", scheduledAt: null,
});
const build = (input: Partial<Parameters<typeof buildAdvisorToday>[0]>) =>
  buildAdvisorToday({ students: [], reviews: [], alerts: [], consultations: [], learningIssues: [], now: new Date("2026-12-31T05:00:00Z"), ...input });
const learning = (id: string, studentId: string, changed: Partial<LearningIssue> = {}): LearningIssue => ({
  id, type: "COURSE", category: "PERFORMANCE", courseCode: null, courseName: "วิชา ก", practiceSite: null, absenceCount: null,
  occurredAt: "2026-12-20T17:00:00Z", createdAt: "2026-12-30T01:00:00Z", details: "คะแนนต่ำ", resolvedAt: null, resolutionNote: null,
  resolvedByName: null, reporterName: "อาจารย์ ก", advisorNames: ["อาจารย์ ข"], reporterIsAdvisor: false, isReporter: false, instructorName: "อาจารย์ ก", isInstructor: false, isAdvisee: true, isResponsible: true,
  student: { id: studentId, name: `นศ ${studentId}`, studentId, studyYear: 1, section: null }, steps: [], ...changed,
});
const planStep = (changed: Partial<LearningIssue["steps"][number]> = {}) =>
  ({ id: "p", title: "สอนเสริม", owner: "INSTRUCTOR" as const, dueAt: null, doneAt: null, result: null, ...changed });

it("shows one row per student however many sources report them", () => {
  const { people } = build({
    students: [student("a", "high")], reviews: [review("a", "WAITING")],
    alerts: [alert("x", "a")], consultations: [consult("c", "a", "PENDING")],
  });
  assert.equal(people.length, 1);
  assert.deepEqual(people[0].tasks.map(({ kind }) => kind), ["review", "alert", "consultation"]);
});

it("removes a student once followed up, even when still high risk", () => {
  const { people, followedUp } = build({ students: [student("a", "high")], reviews: [review("a", "FOLLOWED_UP")] });
  assert.equal(people.length, 0);
  assert.deepEqual(followedUp.map(({ studentUserId }) => studentUserId), ["a"]);
});

it("keeps acknowledged work and drops finished or waiting-on-others work", () => {
  const { people } = build({
    reviews: [review("a", "ACKNOWLEDGED")],
    alerts: [alert("x", "b", { status: "ACKNOWLEDGED" }), alert("y", "c", { status: "CLOSED" })],
    consultations: [consult("1", "d", "SCHEDULED"), consult("2", "e", "CLOSED"), consult("3", "f", "AWAITING_OUTCOME")],
  });
  assert.deepEqual(people.map(({ key }) => key).sort(), ["a", "b", "f"]);
});

it("puts urgent students first, then the longest waiting", () => {
  const { people } = build({
    reviews: [review("high", "WAITING"), review("urgent", "WAITING", { urgent: true })],
    alerts: [alert("chat", "crisis", { type: "ADVISOR_FOLLOW_UP", sourceType: "StudentWellnessTrend", priority: "CRITICAL" })],
    consultations: [consult("1", "ask", "PENDING")],
  });
  assert.deepEqual(people.map(({ key }) => key), ["crisis", "urgent", "high", "ask"]);
  assert.deepEqual(people.map(({ urgent }) => urgent), [true, true, false, false]);
});

it("does not list a student as both waiting and followed up, and keeps reports without a student", () => {
  const { people, followedUp } = build({ reviews: [review("a", "FOLLOWED_UP")], alerts: [alert("x", "a"), alert("y", null)] });
  assert.deepEqual(people.map(({ key }) => key).sort(), ["a", "y"]);
  assert.equal(followedUp.length, 0);
});

it("separates students to contact first from routine replies", () => {
  const { people } = build({
    reviews: [review("high", "WAITING"), review("medium", "WAITING", { riskLevel: "medium" })],
    alerts: [alert("severe", "s", { priority: "HIGH" }), alert("mild", "m")], consultations: [consult("1", "ask", "PENDING")],
  });
  assert.deepEqual(people.filter(isContactFirst).map(({ key }) => key).sort(), ["high", "s"]);
});

it("gives each student one next step and keeps the rest as a count", () => {
  const { people } = build({
    alerts: [alert("x", "a"), alert("y", "a")],
    consultations: [consult("1", "a", "AWAITING_OUTCOME"), consult("2", "b", "AWAITING_OUTCOME"), consult("3", "b", "PENDING"), consult("4", "c", "ACCEPTED")],
  });
  const groups = groupTodayByAction(people);
  const rows = (action: keyof typeof groups) => groups[action].map(({ person, main, others }) => [person.key, main.id, others.length]).sort();
  assert.deepEqual(rows("contact"), [["a", "x", 2]]);
  // จำนวนในกลุ่มนัดและผลนัดเท่ากับจำนวนคำขอ แม้คนนั้นมีเรื่องอื่นด้วย
  assert.equal(rows("outcome").length + rows("schedule").length, 4);
  assert.ok(rows("outcome").some(([key]) => key === "b") && rows("schedule").some(([key]) => key === "b"));
  assert.deepEqual(rows("schedule").filter(([key]) => key === "c"), [["c", "4", 0]]);
});

it("lists learning problems only while this advisor has something to do", () => {
  const { people } = build({
    alerts: [alert("x", "both")],
    learningIssues: [
      learning("plan", "a"), learning("other", "b", { isResponsible: false }), learning("onTrack", "c", { steps: [planStep()] }),
      learning("late", "d", { steps: [planStep({ dueAt: "2026-12-29T17:00:00Z" })] }),
      learning("done", "e", { steps: [planStep({ doneAt: "2026-12-30T05:00:00Z" })] }), learning("extra", "both"),
    ],
  });
  assert.deepEqual(people.map(({ key }) => key).sort(), ["a", "both", "d", "e"]);
  assert.deepEqual(people.find(({ key }) => key === "both")!.tasks.map(({ kind }) => kind), ["alert", "learning"]);
  assert.equal(groupTodayByAction(people).contact.length, 4);
  const now = new Date("2026-12-31T05:00:00Z");
  const overdue = Object.fromEntries(people.map(({ key, tasks }) => [key, tasks.some((task) => task.kind === "learning" && isOverdue(task, now))]));
  assert.deepEqual(overdue, { a: false, both: false, d: true, e: false });
});

it("opens the most pressing group and moves on when the picked one is finished", () => {
  const counts = { contact: 2, outcome: 0, schedule: 7, done: 2 };
  assert.equal(activeTodayTab(null, counts), "contact");
  assert.equal(activeTodayTab("schedule", counts), "schedule");
  assert.equal(activeTodayTab("contact", { ...counts, contact: 0 }), "schedule");
  assert.equal(activeTodayTab(null, { contact: 0, outcome: 0, schedule: 0, done: 2 }), null);
});

it("marks work overdue by what it is waiting for", () => {
  const now = new Date("2026-12-31T05:00:00Z");
  const at = "2026-12-28T05:00:00Z"; // รอมา 3 วัน
  assert.equal(isOverdue({ kind: "alert", at, alert: { status: "OPEN" } }, now), true);
  assert.equal(isOverdue({ kind: "alert", at, alert: { status: "ACKNOWLEDGED" } }, now), false);
  assert.equal(isOverdue({ kind: "consultation", at, consultation: { status: "PENDING" } }, now), true);
  assert.equal(isOverdue({ kind: "consultation", at, consultation: { status: "ACCEPTED" } }, now), false);
  assert.equal(isOverdue({ kind: "consultation", at: "2026-12-30T05:00:00Z", consultation: { status: "AWAITING_OUTCOME" } }, now), false);
  assert.equal(isOverdue({ kind: "review", at: "2026-12-29T05:00:00Z", review: { followUp: "WAITING" } }, now), false);
});

it("counts waiting time and groups appointments by Bangkok day", () => {
  const now = new Date("2026-12-30T18:00:00Z"); // 31 ธ.ค. 01:00 เวลาไทย
  assert.equal(waitingLabel("2026-12-30T17:30:00Z", now), "วันนี้");
  assert.equal(waitingLabel("2026-12-30T16:00:00Z", now), "เมื่อวาน");
  assert.equal(waitingLabel("2026-12-28T10:00:00Z", now), "3 วันแล้ว");
  const days = groupAgendaByDay([{ scheduledAt: "2027-01-01T02:00:00Z" }, { scheduledAt: "2026-12-31T07:30:00Z" }, { scheduledAt: "2026-12-31T02:00:00Z" }, { scheduledAt: "" }], now);
  assert.deepEqual(days.map(({ isToday, items }) => [isToday, items.map(({ time }) => time)]), [[true, ["09:00", "14:30"]], [false, ["09:00"]]]);
});

it("brings a student back on the chosen follow-up day unless a visit is already booked", () => {
  const due = (id: string, nextFollowUpDueAt: string) => ({ ...student(id), nextFollowUpDueAt });
  const { people } = build({
    students: [due("today", "2026-12-30T17:00:00Z"), due("late", "2026-12-27T17:00:00Z"), due("later", "2027-01-05T17:00:00Z"), due("booked", "2026-12-28T17:00:00Z")],
    consultations: [{ ...consult("1", "booked", "SCHEDULED"), scheduledAt: "2027-01-20T03:00:00Z" }],
  });
  assert.deepEqual(people.map(({ key, tasks }) => [key, tasks[0].kind]), [["late", "followUp"], ["today", "followUp"]]);
  const now = new Date("2026-12-31T05:00:00Z");
  assert.deepEqual(people.map(({ tasks }) => isOverdue(tasks[0] as never, now)), [true, false]);
});

it("waits for a visit booked within a week, but never for an urgent result", () => {
  const visit = (studentId: string, scheduledAt: string) => ({ ...consult(`c-${studentId}`, studentId, "SCHEDULED"), scheduledAt });
  const { people } = build({
    reviews: [review("soon", "WAITING"), review("urgent", "WAITING", { urgent: true }), review("far", "WAITING")],
    consultations: [visit("soon", "2027-01-04T03:00:00Z"), visit("urgent", "2027-01-04T03:00:00Z"), visit("far", "2027-01-20T03:00:00Z")],
  });
  assert.deepEqual(people.map(({ key }) => key), ["urgent", "far"]);
});

it("hands the student back to the advisor after specialist care ends, unless a visit is booked", () => {
  const ended = { ...student("a", "high"), careHandover: { endedAt: "2026-12-29T01:00:00Z", message: "ดูการเข้าเรียน" } };
  const { people } = build({ students: [ended], reviews: [review("a", "FOLLOWED_UP")] });
  assert.deepEqual(people.map(({ key, tasks }) => [key, tasks[0].kind, tasks[0].rank]), [["a", "handover", 1]]);
  assert.equal(groupTodayByAction(people).contact.length, 1);
  assert.equal(build({ students: [ended], consultations: [{ ...consult("1", "a", "SCHEDULED"), scheduledAt: "2027-01-20T03:00:00Z" }] }).people.length, 0);
});

it("treats a report marked urgent by the teacher as urgent", () => {
  const { people } = build({ students: [student("a")], alerts: [alert("x", "a", { priority: "HIGH" })] });
  assert.deepEqual([people[0].urgent, people[0].tasks[0].rank], [true, 0]);
});
