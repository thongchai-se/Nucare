import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { useFakePrisma, type FakeTables } from "../test-support/fake-prisma";
import { getEmailProvider } from "./email";
import {
  addLearningStep, LearningIssueError, listStudentLearningPlans, removeLearningStep, reportLearningIssue,
  resolveLearningIssue, updateLearningStep,
} from "./learning-issues";

const actor = { userId: "teacher", ipAddress: null };
const report = {
  type: "COURSE" as const, studentId: "student", category: "PERFORMANCE" as const, courseName: "วิชาตัวอย่าง",
  occurredAt: "2026-01-15", details: "ข้อความสมมติ",
};
const openIssue = { id: "issue", resolvedAt: null as Date | null, student: { id: "student", email: null }, steps: [] as { id: string }[] };
const rejects = (work: Promise<unknown>, status: number) =>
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
  it("LI-10 บันทึกเรื่อง เขียน audit และส่งอีเมลเฉพาะที่ปรึกษาคนอื่น โดยไม่มีรายละเอียด", async (t) => {
    const mails: any[] = [];
    t.mock.method(getEmailProvider(), "send", async (message: any) => { mails.push(message); return { ok: true as const }; });
    const created: any[] = [];
    const audits: any[] = [];
    useFakePrisma(t, {
      user: {
        findFirst: async () => ({ id: "student" }),
        findMany: async () => [{ id: "teacher", email: "teacher@example.invalid" }, { id: "advisor", email: "advisor@example.invalid" }],
      },
      learningIssue: { create: async ({ data }) => { created.push(data); return { id: "issue" }; } },
      auditLog: { create: async ({ data }) => { audits.push(data); return {}; } },
    });
    assert.deepEqual(await reportLearningIssue(report, actor), { id: "issue", hasAdvisor: true, notifiedAdvisorCount: 1 });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(created[0].reporterId, "teacher");
    assert.equal(created[0].occurredAt.toISOString().slice(0, 4) >= "2026", true);
    assert.equal(audits[0].action, "advisor.learning-issue.create");
    assert.deepEqual(mails.map(({ to }) => to), ["advisor@example.invalid"]);
    assert.doesNotMatch(mails[0].text, /ข้อความสมมติ|วิชาตัวอย่าง/);
  });

  it("LI-11 ไม่พบนักศึกษาที่เปิดใช้งานจะไม่บันทึกอะไร", async (t) => {
    useFakePrisma(t, { user: { findFirst: async () => null }, learningIssue: {}, auditLog: {} });
    await rejects(reportLearningIssue(report, actor), 404);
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
    const state = change(t, openIssue, { learningPlanStep: { updateMany: async (args) => { writes.push(args); return { count }; } } });
    await updateLearningStep("issue", "step", { done: true, result: "ครบแล้ว" }, actor);
    assert.deepEqual(writes[0].where, { id: "step", issueId: "issue", doneAt: null });
    assert.equal(writes[0].data.result, "ครบแล้ว");
    assert.ok(writes[0].data.doneAt instanceof Date);
    await updateLearningStep("issue", "step", { done: false }, actor);
    assert.deepEqual(writes[1].data, { doneAt: null, result: null });
    assert.equal(state.audits.length, 2);
    count = 0;
    await rejects(updateLearningStep("issue", "step", { done: false }, actor), 409);
    assert.equal(state.audits.length, 2);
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
      learningPlanStep: { create: async ({ data }) => { steps.push(data); return {}; } },
      alert: { findFirst: async () => null, create: async ({ data }) => { alerts.push(data); return { id: "a" }; } },
    });
    await addLearningStep("issue", { title: "นัดสอนเสริม", owner: "INSTRUCTOR" }, actor);
    assert.deepEqual([steps[0].issueId, steps[0].dueAt], ["issue", null]);
    assert.deepEqual([alerts[0].recipientUserId, alerts[0].sourceId], ["student", "issue"]);
    issue.steps = Array.from({ length: 20 }, (_, index) => ({ id: String(index) }));
    await rejects(addLearningStep("issue", { title: "เกิน", owner: "INSTRUCTOR" }, actor), 409);
    assert.equal(steps.length, 1);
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
