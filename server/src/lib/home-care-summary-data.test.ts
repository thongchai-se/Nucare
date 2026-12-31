import assert from "node:assert/strict";
import { it } from "node:test";
import { ReferralStatus, RiskLevel } from "@prisma/client";
import { useFakePrisma } from "../test-support/fake-prisma";
import { loadHomeCareSummary } from "./home-care-summary";

it("สรุปหน้าแรกจากผลคัดกรองและเคสที่ยังไม่ปิดของนักศึกษาที่ใช้งานอยู่", async (t) => {
  const none = { findMany: async () => [] };
  let referralWhere: any;
  useFakePrisma(t, {
    user: { findMany: async () => [{ id: "a", studyYear: 1, section: null }, { id: "b", studyYear: 1, section: null }] },
    studentAssessment: { findMany: async () => [{ studentId: "a", riskLevel: RiskLevel.HIGH, assessedAt: new Date() }] },
    surveyResponse: none, academicTermCalendar: none, caseFollowUp: none, consultationRequest: none, learningIssue: none,
    specializedCareRecord: none, careRecord: none,
    caseReferral: {
      findMany: async (args) => {
        // คำขอของรายงานตามช่วงเวลา ไม่ใช่เคสที่ยังไม่ปิด
        if (!args.where.student) return args.where.acceptedByUserId ? [{ studentId: "a", status: ReferralStatus.ACCEPTED, updatedAt: new Date() }] : [];
        referralWhere = args.where;
        return [{ studentId: "b", status: ReferralStatus.ACCEPTED }];
      },
    },
  });

  const summary = await loadHomeCareSummary();
  assert.deepEqual(referralWhere.student, { role: "STUDENT", isActive: true });
  assert.deepEqual([summary.totalStudents, summary.needsCare, summary.inCare, summary.openReferrals], [2, 2, 1, 1]);
  assert.equal(summary.risk.HIGH, 1);
  assert.deepEqual([summary.careCoverage.students, summary.careCoverage.cared], [1, 1]);
  assert.match(summary.careCoverage.label, /^ปีการศึกษา \d{4}$/);
});
