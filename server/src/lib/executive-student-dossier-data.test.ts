import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConsultationRequestStatus, EmergencyCaseStatus, ReferralStatus, ReferralTarget, RiskLevel } from "@prisma/client";
import { fakeDb, useFakePrisma } from "../test-support/fake-prisma";
import { getExecutiveStudentDossier } from "./executive-student-dossier";

const day = (value: string) => new Date(`${value}T00:00:00Z`);
const student = {
  id: "u1", studentId: "6512345678", studyYear: 2, section: "1", email: "u1@example.invalid",
  phone: "0800000000", guardianPhone: "0811111111", name: "นักศึกษา ตัวอย่าง",
  studentAssessments: [], _count: { studentCareRecords: 1, studentBehaviorRecords: 0 },
};
const many = (rows: unknown[]) => ({ findMany: async () => rows });

describe("getExecutiveStudentDossier", () => {
  it("ไม่พบนิสิตคืน not_found โดยไม่อ่านประวัติ", async () => {
    const db = fakeDb<any>({ user: { findFirst: async () => null } });
    assert.equal(await getExecutiveStudentDossier(db, "exec", "missing"), "not_found");
  });

  it("รวมประวัติโดยไม่ส่งเบอร์ผู้ปกครองและเนื้อหาคลินิก", async (t) => {
    useFakePrisma(t, { surveyResponse: many([]) });
    const db = fakeDb<any>({
      user: { findFirst: async () => student },
      studentWellnessTrendSummary: many([]),
      consultationRequest: many([{ id: "q1", topic: "การเรียน", status: ConsultationRequestStatus.PENDING, createdAt: day("2026-03-01"), teacherId: "t1", teacher: { name: "อาจารย์ ตัวอย่าง" } }]),
      caseReferral: {
        findMany: async ({ where }: any) => where.AND ? [] : [{ id: "r1", target: ReferralTarget.COUNSELING_CENTER, status: ReferralStatus.PENDING, isUrgent: true, createdAt: day("2026-04-01"), advisor: null }],
      },
      careRecord: many([]),
      specializedCareRecord: many([{ id: "s1", sessionDate: day("2026-05-01"), mentalHealthUser: { name: "ผู้เชี่ยวชาญ" }, summary: "ความลับ" }]),
      behaviorRecord: many([]),
      emergencyCase: many([{ id: "e1", status: EmergencyCaseStatus.IN_PROGRESS, openedAt: day("2026-02-01"), resolvedAt: null }]),
      surveyResponse: many([{ id: "a1", submittedAt: day("2026-06-01"), totalScore: 40, instrument: "GHQ-28", riskLevel: RiskLevel.HIGH, scoringSnapshot: { urgent: true }, survey: { title: "GHQ-28" } }]),
      studentAssessment: many([{ id: "l1", assessedAt: day("2026-01-01"), totalScore: 3, instrument: "เดิม", riskLevel: RiskLevel.NORMAL }]),
    });

    const result = await getExecutiveStudentDossier(db, "exec", "u1");
    assert.ok(typeof result === "object");
    assert.equal("guardianPhone" in result.student, false);
    assert.deepEqual([result.consultationTotal, result.referrals.open, result.referrals.urgentOpen, result.emergencies.open], [1, 1, 1, 1]);
    assert.equal(result.referrals.recent[0]?.advisorName, "นักศึกษาขอปรึกษาโดยตรง");
    assert.deepEqual(result.assessments.map((item) => [item.score, item.riskLevel, item.urgent]), [[40, "high", true], [3, "normal", false]]);
    assert.equal(result.specializedCareNotes[0]?.interventionPlan, "");
    assert.doesNotMatch(JSON.stringify(result), /ความลับ|0811111111/);
    assert.equal(result.activity[0]?.kind, "ASSESSMENT");
  });
});
