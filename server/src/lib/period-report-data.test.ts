import assert from "node:assert/strict";
import { it } from "node:test";
import { CareProgress, ReferralStatus, ReferralTarget, RiskLevel, SurveyInstrumentCode } from "@prisma/client";
import { useFakePrisma } from "../test-support/fake-prisma";
import { loadPeriodReport } from "./period-report";
import { resolveReportRange } from "./report-period";

it("โหลดเหตุการณ์ทุกแหล่งในช่วงที่เลือกแล้วรวมเป็นรายงาน และกรองหลักสูตรได้", async (t) => {
  const range = resolveReportRange({ kind: "month", value: "2026-12" }, new Map());
  const at = new Date("2026-12-10T05:00:00Z");
  const many = (rows: unknown[]) => ({ findMany: async () => rows });
  let referralWithin: unknown;
  useFakePrisma(t, {
    user: many([
      { id: "a", studyYear: 1, section: "1", program: "หลักสูตร ข" },
      { id: "b", studyYear: 2, section: "1", program: "หลักสูตร ก" },
    ]),
    surveyResponse: many([{ studentId: "a", submittedAt: at, riskLevel: RiskLevel.HIGH, surveyId: "g", survey: { instrumentCode: SurveyInstrumentCode.GHQ28 } }]),
    studentAssessment: many([{ studentId: "b", assessedAt: at, riskLevel: RiskLevel.NORMAL }]),
    careRecord: many([]),
    caseReferral: {
      findMany: async (args) => {
        if (args.where.AND) return [];
        if (args.where.acceptedByUserId) return [{ studentId: "a", status: ReferralStatus.ACCEPTED, updatedAt: at }];
        if (args.where.hospitalReferredAt) return [{ studentId: "a", hospitalReferredAt: at }];
        referralWithin = args.where.createdAt;
        return [{ studentId: "a", createdAt: at, status: ReferralStatus.ACCEPTED, target: ReferralTarget.COUNSELING_CENTER }];
      },
    },
    caseFollowUp: many([{ createdAt: at, referral: { studentId: "a" } }]),
    consultationRequest: many([{ studentId: "b", createdAt: at }]),
    learningIssue: many([{ studentId: "a", occurredAt: at }]),
    specializedCareRecord: many([{ studentId: "a", sessionDate: at, progress: CareProgress.BETTER }]),
  });

  const now = new Date("2026-12-15T00:00:00Z");
  const all = await loadPeriodReport(range, {}, now);
  assert.deepEqual(referralWithin, { gte: range.from, lt: range.to });
  assert.equal(all.generatedAt, now.toISOString());
  assert.deepEqual(all.programs, ["หลักสูตร ก", "หลักสูตร ข"]);
  assert.deepEqual(
    [all.overall.screened, all.overall.high, all.overall.normal, all.overall.inCare, all.overall.followUps,
      all.overall.hospitalReferrals, all.overall.consultations, all.overall.learningIssues],
    [2, 1, 1, 1, 1, 1, 1, 1],
  );
  assert.equal(all.progress.better, 1);
  assert.deepEqual(all.careCoverage, { students: 1, cared: 1 });

  const scoped = await loadPeriodReport(range, { program: "หลักสูตร ก" }, now);
  assert.deepEqual([scoped.overall.screened, scoped.overall.opened, scoped.overall.consultations], [1, 0, 1]);
  assert.equal(scoped.programs.length, 2);
});
