import assert from "node:assert/strict";
import test from "node:test";
import { fakeDb, useFakePrisma } from "../test-support/fake-prisma";
import {
  ensureStudentAssignmentIfEligible,
  previewEligibilityCount,
  studentHasOpenAssignment,
  syncWaveAssignments,
} from "./survey-eligibility-service";

const students = [
  { id: "a", studyYear: 1, section: "1" },
  { id: "b", studyYear: 2, section: "1" },
];
const rule = (studyYears: number[]) => ({ priorRiskLevels: [], wellnessSignalCodes: [], studyYears, sections: [] });

test("previewEligibilityCount: นับตามกฎ และกฎว่างไม่มีใครเข้าเกณฑ์", async (t) => {
  useFakePrisma(t, { user: { findMany: async () => students } });
  assert.equal(await previewEligibilityCount({ audienceType: "ALL_STUDENTS", rule: null }), 2);
  assert.equal(await previewEligibilityCount({ audienceType: "RULE_BASED", rule: rule([2]) }), 1);
  assert.equal(await previewEligibilityCount({ audienceType: "RULE_BASED", rule: rule([]) }), 0);
});

test("syncWaveAssignments: เพิ่มคนที่เข้าเกณฑ์ ลบเฉพาะคนหลุดเกณฑ์ที่ยังไม่ทำ และ addOnly ไม่ลบ", async () => {
  const deleted: unknown[] = [];
  const created: any[] = [];
  const db = fakeDb<any>({
    user: { findMany: async () => students },
    surveyAssignment: {
      findMany: async () => [
        { id: "old-pending", studentId: "a", completedAt: null },
        { id: "old-done", studentId: "z", completedAt: new Date() },
      ],
      deleteMany: async (args: unknown) => { deleted.push(args); return { count: 1 }; },
      createMany: async ({ data }: any) => { created.push(...data); return { count: data.length }; },
    },
  });
  const input = { waveId: "w1", audienceType: "RULE_BASED" as const, rule: rule([2]), db };

  assert.deepEqual(await syncWaveAssignments(input), { assignedCount: 1 });
  assert.deepEqual(deleted, [{ where: { id: { in: ["old-pending"] } } }]);
  assert.deepEqual(created.map((row) => [row.waveId, row.studentId]), [["w1", "b"]]);

  await syncWaveAssignments({ ...input, addOnly: true });
  assert.equal(deleted.length, 1);
});

test("studentHasOpenAssignment: คืนคลื่นของคนนั้นเท่านั้น ไม่มีคืน null", async (t) => {
  let found: { id: string; waveId: string } | null = { id: "as-1", waveId: "w1" };
  let where: any;
  useFakePrisma(t, { surveyAssignment: { findFirst: async (args: any) => { where = args.where; return found; } } });

  assert.deepEqual(await studentHasOpenAssignment({ studentId: "a", surveyId: "s", waveId: "w1" }), {
    waveId: "w1", assignmentId: "as-1",
  });
  assert.equal(where.studentId, "a");
  assert.equal(where.completedAt, null);
  assert.deepEqual([where.wave.surveyId, where.wave.id, where.wave.status], ["s", "w1", "OPEN"]);

  found = null;
  assert.equal(await studentHasOpenAssignment({ studentId: "a", surveyId: "s" }), null);
});

test("ensureStudentAssignmentIfEligible: สร้างเมื่อเข้าเกณฑ์ และปฏิเสธคนที่ทำแล้ว ไม่พบบัญชี หรือหลุดเกณฑ์", async (t) => {
  let existing: { id: string; completedAt: Date | null } | null = null;
  let student: (typeof students)[number] | null = students[0];
  const created: unknown[] = [];
  useFakePrisma(t, {
    surveyAssignment: {
      findUnique: async () => existing,
      create: async ({ data }: any) => { created.push(data); return data; },
    },
    user: { findFirst: async () => student },
    surveyResponse: { findMany: async () => [] },
    studentAssessment: { findFirst: async () => null },
    studentWellnessTrendSummary: { findMany: async () => [] },
  });
  const call = (studyYears: number[]) => ensureStudentAssignmentIfEligible({
    studentId: "a", waveId: "w1", audienceType: "RULE_BASED", rule: rule(studyYears),
  });

  assert.equal(await call([4]), false);
  assert.equal(created.length, 0);
  assert.equal(await call([1]), true);
  assert.deepEqual(created, [{ waveId: "w1", studentId: "a" }]);

  student = null;
  assert.equal(await call([1]), false);
  existing = { id: "x", completedAt: null };
  assert.equal(await call([1]), true);
  existing = { id: "x", completedAt: new Date() };
  assert.equal(await call([1]), false);
  assert.equal(created.length, 1);
});
