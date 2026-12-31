import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { assertActiveStudentTarget, createStudentObservation, listReporterObservations, searchStudentsForObservation } from "./behavior-observation";

const at = new Date("2026-12-01T00:00:00Z");
const later = new Date("2026-12-02T00:00:00Z");

describe("behavior observation data", () => {
  it("BO-10 เป้าหมายต้องเป็นนักศึกษาที่ใช้งานอยู่", async (t) => {
    let found: object | null = { id: "student" };
    let where: any;
    useFakePrisma(t, { user: { findFirst: async (args) => { where = args.where; return found; } } });
    assert.deepEqual(await assertActiveStudentTarget("student"), { ok: true });
    assert.deepEqual([where.role, where.isActive], ["STUDENT", true]);
    found = null;
    const refused = await assertActiveStudentTarget("gone");
    assert.equal(refused.ok, false);
    assert.equal(!refused.ok && refused.status, 404);
  });

  it("BO-11 ค้นหาตัดนักศึกษาในสังกัดผู้แจ้ง และคำค้นสั้นไม่อ่านฐานข้อมูล", async (t) => {
    let args: any;
    useFakePrisma(t, { user: { findMany: async (input) => { args = input; return [{ id: "s", name: "นักศึกษา ตัวอย่าง", studentId: "1234567890", studyYear: 2, section: "1" }]; } } });
    assert.deepEqual(await searchStudentsForObservation(" ก ", "teacher"), []);
    assert.equal(args, undefined);
    const [row] = await searchStudentsForObservation(" ตัวอย่าง ", "teacher");
    assert.equal(row.studentId, "123456789-0");
    assert.equal(args.where.OR[0].name.contains, "ตัวอย่าง");
    assert.deepEqual(args.where.NOT.studentAssignments.some, { advisorId: "teacher", isActive: true });
    await searchStudentsForObservation("ตัวอย่าง");
    assert.ok(!("NOT" in args.where));
  });

  const input = { reporterUserId: "teacher", studentId: "student", observedAt: at, category: "การเรียน", details: "ข้อความสมมติ", severity: "LOW" as const };

  it("BO-12 ห้ามบันทึกนักศึกษาในสังกัดตัวเอง และบันทึกของคนอื่นถึงที่ปรึกษา", async (t) => {
    let own: object | null = { id: "assignment" };
    const records: any[] = [];
    const alerts: any[] = [];
    useFakePrisma(t, {
      studentAdvisorAssignment: { findFirst: async () => own },
      behaviorRecord: { create: async ({ data }) => { records.push(data); return { id: "record", ...data, student: { name: "นักศึกษา ตัวอย่าง" } }; } },
      user: { findMany: async () => [{ id: "advisor", email: null }] },
      alert: { createMany: async ({ data }) => { alerts.push(...data); return { count: data.length }; } },
    });
    await assert.rejects(createStudentObservation(input), /OWN_ADVISEE_NOT_ALLOWED/);
    assert.equal(records.length, 0);
    own = null;
    const saved = await createStudentObservation(input);
    assert.equal(records[0].instructorId, "teacher");
    assert.deepEqual([saved.notifiedAdvisorCount, saved.notifiedStaffCount], [1, 0]);
    assert.deepEqual(alerts.map((a) => [a.recipientUserId, a.sourceId]), [["advisor", "record"]]);
  });

  it("BO-13 รายการของผู้แจ้งรวมสถานะ ผู้รับ และเส้นทางส่งต่อ โดยปิดเหตุผลเคสสวัสดิการ", async (t) => {
    const record = (id: string) => ({
      id, category: "การเรียน", details: "ข้อความสมมติ", severity: "LOW", observedAt: at, createdAt: at,
      student: { id: "student", name: "นักศึกษา ตัวอย่าง", studentId: "1234567890" },
    });
    const referral = (id: string, target: string, createdAt: Date, studentId = "student") => ({
      id, studentId, createdAt, target, reason: "เหตุผลสมมติ", acceptedByUserId: null, status: "PENDING", advisor: null,
    });
    let where: any;
    useFakePrisma(t, {
      behaviorRecord: { findMany: async (args) => { where = args.where; return [record("r1"), record("r2")]; } },
      alert: { findMany: async () => [
        { id: "a1", sourceId: "r1", status: "CLOSED", updatedAt: later, acknowledgedAt: later, closedAt: later, resolutionNote: "ติดตามแล้ว", recipient: { name: "อาจารย์ ตัวอย่าง" } },
        { id: "a2", sourceId: null, status: "OPEN", updatedAt: later, acknowledgedAt: null, closedAt: null, resolutionNote: null, recipient: { name: "อื่น" } },
      ] },
      caseReferral: { findMany: async () => [
        referral("m", "COUNSELING_CENTER", later), referral("s", "STUDENT_DEVELOPMENT", later), referral("o", "OTHER", later),
        referral("old", "OTHER_OLD", new Date("2026-11-01T00:00:00Z")), referral("x", "COUNSELING_CENTER", later, "someone"),
      ] },
    });
    const [first, second] = await listReporterObservations("teacher");
    assert.deepEqual(where, { instructorId: "teacher" });
    assert.deepEqual([first.status, second.status], ["COMPLETED", "PENDING"]);
    assert.deepEqual(first.advisorRecipients, ["อาจารย์ ตัวอย่าง"]);
    assert.equal(first.student.studentId, "123456789-0");
    const sent = second.roadmap.filter((step) => step.kind === "referred");
    assert.deepEqual(sent.map((step) => step.label).sort(), ["ส่งต่อ\nOTHER", "ส่งต่อ\nงานพัฒนานักศึกษา", "ส่งต่อ\nทีมสุขภาพจิต / จิตแพทย์"].sort());
    const welfare = sent.find((step) => step.label.includes("พัฒนา"))!;
    assert.doesNotMatch(welfare.detail!, /เหตุผลสมมติ/);
  });

  it("BO-14 ไม่มีรายการจะไม่อ่านแจ้งเตือนหรือเคส", async (t) => {
    useFakePrisma(t, { behaviorRecord: { findMany: async () => [] }, alert: {}, caseReferral: {} });
    assert.deepEqual(await listReporterObservations("teacher"), []);
  });
});
