import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { useFakePrisma, type FakeTables } from "../test-support/fake-prisma";
import { getEmailProvider } from "./email";
import {
  addLearningSteps, completeOwnLearningStep, LearningIssueError, listStudentLearningPlans, removeLearningStep, reportLearningIssues,
  resolveLearningIssue, setLearningInstructor, updateLearningStep,
} from "./learning-issues";

const actor = { userId: "teacher", ipAddress: null };
const report = {
  type: "COURSE" as const, students: [{ studentId: "student" }, { studentId: "second" }, { studentId: "alone" }], category: "PERFORMANCE" as const, courseName: "วิชาตัวอย่าง",
  occurredAt: "2026-01-15", details: "ข้อความสมมติ",
};
const openIssue = { id: "issue", resolvedAt: null as Date | null, student: { id: "student", email: null, studentAssignments: [] as { advisorId: string }[] }, reporter: { id: "teacher", email: "teacher@example.invalid", isActive: true }, instructor: null as { id: string; email: string; isActive: boolean } | null, steps: [] as { id: string }[] };
const rejects = (work: Promise<unknown>, status: 403 | 404 | 409) =>
  assert.rejects(work, (error: unknown) => error instanceof LearningIssueError && error.status === status);

function change(t: TestContext, issue: typeof openIssue | null, tables: FakeTables = {}) {
  const audits: any[] = [];
  let where: any;
  useFakePrisma(t, {
    learningIssue: { findFirst: async (args) => { where = args.where; return issue; }, update: async (args) => { audits.push({ update: args }); return { id: "issue" }; } },
    auditLog: { create: async ({ data }) => { audits.push(data); return {}; } },
    ...tables,
  });
  return { audits, where: () => where };
}

describe("learning issue data", () => {
  it("LI-10 แจ้งหลายคนแยกเป็นคนละเรื่อง ที่ปรึกษาคนเดียวกันได้อีเมลฉบับเดียว โดยไม่มีรายละเอียด", async (t) => {
    const mails: any[] = [];
    t.mock.method(getEmailProvider(), "send", async (message: any) => { mails.push(message); return { ok: true as const }; });
    const created: any[] = [];
    const audits: any[] = [];
    useFakePrisma(t, {
      user: { count: async () => 3 },
      studentAdvisorAssignment: { findMany: async () => [
        { studentId: "student", advisor: { id: "teacher", email: "teacher@example.invalid" } },
        { studentId: "student", advisor: { id: "advisor", email: "advisor@example.invalid" } },
        { studentId: "second", advisor: { id: "advisor", email: "advisor@example.invalid" } },
      ] },
      learningIssue: { create: async ({ data }) => { created.push(data); return { id: `issue${created.length}` }; } },
      auditLog: { create: async ({ data }) => { audits.push(data); return {}; } },
    });
    assert.deepEqual(await reportLearningIssues(report, actor), { ids: ["issue1", "issue2", "issue3"], notifiedAdvisorCount: 1, withoutAdvisorCount: 1 });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(created.map(({ studentId }) => studentId), ["student", "second", "alone"]);
    assert.ok(!("students" in created[0]));
    assert.equal(audits.length, 3);
    assert.equal(created[0].reporterId, "teacher");
    assert.equal(created[0].occurredAt.toISOString().slice(0, 4) >= "2026", true);
    assert.equal(audits[0].action, "advisor.learning-issue.create");
    assert.deepEqual(mails.map(({ to }) => to), ["advisor@example.invalid"]);
    assert.doesNotMatch(mails[0].text, /ข้อความสมมติ|วิชาตัวอย่าง/);
  });

  it("LI-11 ไม่พบนักศึกษาที่เปิดใช้งานจะไม่บันทึกอะไร", async (t) => {
    useFakePrisma(t, { user: { count: async () => 2 }, learningIssue: {}, auditLog: {} });
    await rejects(reportLearningIssues(report, actor), 404);
  });

  it("LI-12 เรื่องที่ไม่มีสิทธิ์หรือปิดแล้วแก้ไม่ได้", async (t) => {
    const state = change(t, null, { learningPlanStep: {} });
    await rejects(updateLearningStep("issue", "step", { done: true }, actor), 404);
    assert.deepEqual(state.where().AND[0].OR[0], { reporterId: "teacher" });
    assert.equal(state.audits.length, 0);
  });

  it("LI-13 เรื่องที่ปิดแล้วลบขั้นตอนหรือปิดซ้ำไม่ได้", async (t) => {
    const state = change(t, { ...openIssue, resolvedAt: new Date() }, { learningPlanStep: {} });
    await rejects(removeLearningStep("issue", "step", actor), 409);
    await rejects(resolveLearningIssue("issue", "สรุป", actor), 409);
    assert.equal(state.audits.length, 0);
  });

  it("LI-14 ทำขั้นตอนเสร็จและเปิดกลับ ขั้นตอนที่เปลี่ยนไปแล้วถูกปฏิเสธ", async (t) => {
    const writes: any[] = [];
    let count = 1;
    const state = change(t, openIssue, { learningPlanStep: { updateMany: async (args) => { writes.push(args); return { count }; }, findUnique: async () => ({ owner: "ADVISOR" }) } });
    await updateLearningStep("issue", "step", { done: true, result: "ครบแล้ว" }, actor);
    assert.deepEqual(writes[0].where, { id: "step", issueId: "issue", doneAt: null, owner: { in: ["ADVISOR", "REGISTRAR", "INSTRUCTOR"] } });
    assert.equal(writes[0].data.result, "ครบแล้ว");
    assert.ok(writes[0].data.doneAt instanceof Date);
    await updateLearningStep("issue", "step", { done: false }, actor);
    assert.deepEqual(writes[1].data, { doneAt: null, result: null });
    assert.equal(state.audits.length, 2);
    count = 0;
    await rejects(updateLearningStep("issue", "step", { done: false }, actor), 409);
    assert.equal(state.audits.length, 2);
  });

  it("LI-21 กดเสร็จแทนคนอื่นไม่ได้ ผู้ดูแลเรื่องขอให้ทำใหม่ได้ และผู้แจ้งลบขั้นตอนไม่ได้", async (t) => {
    const owners: unknown[] = [];
    const issue = { ...openIssue, student: { ...openIssue.student, studentAssignments: [{ advisorId: "advisor" }] } };
    change(t, issue, { learningPlanStep: {
      updateMany: async ({ where }) => { owners.push(where.owner); return { count: 1 }; }, findUnique: async () => ({ owner: "ADVISOR" }),
    } });
    const advisor = { userId: "advisor", ipAddress: null };
    await updateLearningStep("issue", "step", { done: true }, advisor);
    await updateLearningStep("issue", "step", { done: true }, actor);
    await updateLearningStep("issue", "step", { done: false }, advisor);
    await updateLearningStep("issue", "step", { done: false }, actor);
    assert.deepEqual(owners, [{ in: ["ADVISOR", "REGISTRAR"] }, { in: ["INSTRUCTOR"] }, undefined, { in: ["INSTRUCTOR"] }]);
    await rejects(removeLearningStep("issue", "step", actor), 409);
  });

  it("LI-15 ลบได้เฉพาะขั้นตอนที่ยังไม่ทำ", async (t) => {
    let where: unknown;
    let count = 1;
    const state = change(t, openIssue, { learningPlanStep: { deleteMany: async (args) => { where = args.where; return { count }; } } });
    await removeLearningStep("issue", "step", actor);
    assert.deepEqual(where, { id: "step", issueId: "issue", doneAt: null });
    assert.equal(state.audits[0].action, "advisor.learning-issue.plan");
    count = 0;
    await rejects(removeLearningStep("issue", "step", actor), 409);
  });

  it("LI-16 ปิดเรื่องพร้อมสรุปและผู้ปิด", async (t) => {
    const state = change(t, openIssue);
    await resolveLearningIssue("issue", "เรียบร้อย", actor);
    const { data } = state.audits[0].update;
    assert.deepEqual([data.resolvedByUserId, data.resolutionNote], ["teacher", "เรียบร้อย"]);
    assert.ok(data.resolvedAt instanceof Date);
    assert.equal(state.audits[1].action, "advisor.learning-issue.resolve");
  });

  it("LI-17 เพิ่มขั้นตอนแล้วแจ้งนักศึกษา และไม่เกินยี่สิบขั้นตอน", async (t) => {
    const steps: any[] = [];
    const alerts: any[] = [];
    const issue = { ...openIssue, steps: [] as { id: string }[] };
    change(t, issue, {
      learningPlanStep: { createMany: async ({ data }) => { steps.push(...data); return { count: data.length }; } },
      alert: { findFirst: async () => null, create: async ({ data }) => { alerts.push(data); return { id: "a" }; } },
    });
    const teach = { title: "นัดสอนเสริม", owner: "INSTRUCTOR" as const };
    await addLearningSteps("issue", { steps: [teach, { title: "เข้าเรียนเสริม", owner: "STUDENT" }] }, actor);
    assert.deepEqual([steps.length, steps[0].issueId, steps[0].dueAt], [2, "issue", null]);
    assert.ok(steps[0].createdAt < steps[1].createdAt);
    assert.equal(alerts.length, 1);
    assert.deepEqual([alerts[0].recipientUserId, alerts[0].sourceId], ["student", "issue"]);
    issue.steps = Array.from({ length: 19 }, (_, index) => ({ id: String(index) }));
    await rejects(addLearningSteps("issue", { steps: [teach, teach] }, actor), 409);
    assert.equal(steps.length, 2);
  });

  it("LI-19 ผู้แจ้งได้อีเมลเมื่อคนอื่นขอให้ช่วยหรือปิดเรื่อง แต่ไม่ได้เมื่อทำเอง", async (t) => {
    const mails: any[] = [];
    t.mock.method(getEmailProvider(), "send", async (message: any) => { mails.push(message); return { ok: true as const }; });
    change(t, openIssue, {
      learningPlanStep: { createMany: async () => ({ count: 1 }) }, alert: { findFirst: async () => ({ id: "unread" }) },
    });
    const advisor = { userId: "advisor", ipAddress: null };
    await addLearningSteps("issue", { steps: [{ title: "ขั้นของนักศึกษา", owner: "STUDENT" }] }, advisor);
    await addLearningSteps("issue", { steps: [{ title: "ขั้นของผู้สอน", owner: "INSTRUCTOR" }] }, advisor);
    await resolveLearningIssue("issue", "สรุปลับ", advisor);
    await resolveLearningIssue("issue", "สรุปลับ", actor);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(mails.map(({ to }) => to), ["teacher@example.invalid", "teacher@example.invalid"]);
    assert.doesNotMatch(JSON.stringify(mails), /ขั้นของผู้สอน|สรุปลับ/);
  });

  it("LI-22 ที่ปรึกษาเลือกอาจารย์ผู้สอน คนนั้นทำได้เฉพาะขั้นตอนของตน และได้อีเมลแทนผู้แจ้ง", async (t) => {
    const mails: any[] = [];
    t.mock.method(getEmailProvider(), "send", async (message: any) => { mails.push(message); return { ok: true as const }; });
    const advisor = { userId: "advisor", ipAddress: null };
    const lecturer = { id: "lecturer", email: "lecturer@example.invalid", isActive: true };
    const issue = { ...openIssue, student: { ...openIssue.student, studentAssignments: [{ advisorId: "advisor" }] } };
    const owners: unknown[] = [];
    let found: typeof lecturer | null = lecturer;
    const state = change(t, issue, {
      user: { findFirst: async () => found },
      learningPlanStep: { createMany: async () => ({ count: 1 }), updateMany: async ({ where }) => { owners.push(where.owner); return { count: 1 }; } },
      alert: { findFirst: async () => ({ id: "unread" }) },
    });
    await setLearningInstructor("issue", { instructorId: "lecturer" }, advisor);
    assert.deepEqual(state.audits[0].update.data, { instructorId: "lecturer" });
    assert.equal(state.audits[1].action, "advisor.learning-issue.instructor");
    await rejects(setLearningInstructor("issue", { instructorId: "advisor" }, advisor), 409);
    await rejects(setLearningInstructor("issue", { instructorId: "lecturer" }, actor), 403);
    found = null;
    await rejects(setLearningInstructor("issue", { instructorId: "gone" }, advisor), 404);

    issue.instructor = lecturer;
    const asLecturer = { userId: "lecturer", ipAddress: null };
    const teach = { steps: [{ title: "นัดสอนเสริม", owner: "INSTRUCTOR" as const }] };
    await addLearningSteps("issue", teach, advisor);
    await updateLearningStep("issue", "step", { done: true }, asLecturer);
    // ผู้แจ้งไม่ได้เป็นผู้สอนของเรื่องนี้แล้ว จึงไม่มีขั้นตอนของตน
    await updateLearningStep("issue", "step", { done: true }, actor);
    assert.deepEqual(owners, [{ in: ["INSTRUCTOR"] }, { in: [] }]);
    await rejects(addLearningSteps("issue", teach, asLecturer), 403);
    await rejects(resolveLearningIssue("issue", "ปิด", asLecturer), 403);
    await rejects(removeLearningStep("issue", "step", asLecturer), 409);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(mails.map(({ to }) => to), ["lecturer@example.invalid", "lecturer@example.invalid"]);
    assert.doesNotMatch(JSON.stringify(mails), /นัดสอนเสริม/);
  });

  it("LI-20 นักศึกษาทำเครื่องหมายได้เฉพาะขั้นตอนของตนในเรื่องที่ยังไม่จบ", async (t) => {
    let args: any;
    let count = 1;
    const audits: any[] = [];
    useFakePrisma(t, {
      learningPlanStep: { updateMany: async (input) => { args = input; return { count }; } },
      auditLog: { create: async ({ data }) => { audits.push(data); return {}; } },
    });
    const student = { userId: "student", ipAddress: null };
    await completeOwnLearningStep("issue", "step", student);
    assert.deepEqual(args.where, { id: "step", issueId: "issue", owner: "STUDENT", doneAt: null, issue: { studentId: "student", resolvedAt: null } });
    assert.equal(audits[0].action, "student.learning-step.done");
    count = 0;
    await rejects(completeOwnLearningStep("issue", "step", student), 409);
    assert.equal(audits.length, 1);
  });

  it("LI-18 แผนของนักศึกษามีเฉพาะเรื่องของตนที่ยังไม่จบ และไม่เปิดสิ่งที่อาจารย์แจ้ง", async (t) => {
    let args: any;
    useFakePrisma(t, { learningIssue: { findMany: async (input) => { args = input; return [{ id: "issue" }]; } } });
    assert.deepEqual(await listStudentLearningPlans("student"), [{ id: "issue" }]);
    assert.deepEqual(args.where, { studentId: "student", resolvedAt: null, steps: { some: {} } });
    for (const hidden of ["details", "reporter", "resolutionNote"]) assert.ok(!(hidden in args.select));
    assert.ok(!("result" in args.select.steps.select));
  });
});
