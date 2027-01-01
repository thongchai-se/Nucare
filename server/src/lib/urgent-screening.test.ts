import assert from "node:assert/strict";
import { test } from "node:test";
import { Role } from "@prisma/client";
import { useFakePrisma } from "../test-support/fake-prisma";
import { recordScreeningFollowUp, resolveScreeningReviewScope } from "./screening-review";
import { listUrgentScreenings } from "./urgent-screening";

const now = new Date("2027-01-02T05:00:00Z");
const at = new Date("2027-01-01T05:00:00Z");

test("URS-01 ผู้เชี่ยวชาญเห็นเฉพาะคนที่ยังไม่มีใครในสามฝ่ายติดต่อ พร้อมบอกว่ามีเคสอยู่แล้วหรือไม่", async (t) => {
  const student = (id: string) => ({ id, name: `นักศึกษา ${id}`, studentId: "681100001", studyYear: 2, phone: "0810000001", guardianPhone: null, email: `${id}@example.test` });
  useFakePrisma(t, {
    alert: { findMany: async ({ where }) => where.recipientUserId ? ["new", "called", "cased"].map((id) => ({ sourceId: `r-${id}`, createdAt: at, studentId: id })) : [] },
    user: { findMany: async () => ["new", "called", "cased"].map(student) },
    careRecord: { groupBy: async () => [{ studentId: "called", _max: { createdAt: now } }] },
    caseReferral: { findMany: async ({ select }) => select.acceptedBy ? [{ studentId: "cased", acceptedBy: { name: "ผู้ดูแล" } }] : [] },
    auditLog: { findMany: async () => [] },
    studentAdvisorAssignment: { findMany: async () => [] },
  });
  const rows = await listUrgentScreenings("specialist", now);
  assert.deepEqual(rows.map((row) => [row.responseId, row.hasOpenCase, row.caseOwnerName]), [["r-new", false, null], ["r-cased", true, "ผู้ดูแล"]]);
  assert.equal(rows[0].student.phone, "0810000001");
});

test("URS-02 ผู้เชี่ยวชาญบันทึกการติดต่อได้เฉพาะผลที่ระบบแจ้งตน", async (t) => {
  assert.equal(resolveScreeningReviewScope([Role.MENTAL_HEALTH], "specialist"), "alerted");
  assert.equal(resolveScreeningReviewScope([Role.ADVISOR], "specialist"), "none");
  assert.equal(resolveScreeningReviewScope([Role.MENTAL_HEALTH]), "none");
  let where: any;
  useFakePrisma(t, {
    surveyResponse: { findFirst: async () => ({ id: "r1", studentId: "s1", riskLevel: "HIGH", scoringSnapshot: null }) },
    alert: { findFirst: async (args) => { where = args.where; return null; } },
  });
  const input = { actorUserId: "specialist", roles: [Role.MENTAL_HEALTH], viewer: "specialist" as const, responseId: "r1", contactType: "โทรศัพท์", note: "x" };
  assert.deepEqual(await recordScreeningFollowUp(input), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual([where.recipientUserId, where.sourceId, where.studentId], ["specialist", "r1", "s1"]);
});
