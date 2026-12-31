import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ReferralStatus, RiskLevel } from "@prisma/client";
import { mergeStudentScreeningProfile } from "./executive-analytics";
import { buildHomeCareSummary } from "./home-care-summary";

const student = (id: string, studyYear: number | null, riskLevel?: RiskLevel) => mergeStudentScreeningProfile({
  id, studyYear, section: null,
  latestAssessment: riskLevel ? { riskLevel, assessedAt: new Date("2026-12-01") } : null,
});

describe("home care summary", () => {
  const profiles = [
    student("none", null),
    student("high", 2, RiskLevel.HIGH),
    student("medium", 1, RiskLevel.MEDIUM),
    student("normal", 1, RiskLevel.NORMAL),
    student("referred", 1, RiskLevel.NORMAL),
  ];

  it("HC-01 counts each student once even with several open referrals", () => {
    const summary = buildHomeCareSummary(profiles, [
      { studentId: "high", status: ReferralStatus.ACCEPTED },
      { studentId: "high", status: ReferralStatus.PENDING },
      { studentId: "referred", status: ReferralStatus.PENDING },
    ]);
    assert.equal(summary.needsCare, 3);
    assert.equal(summary.inCare, 1);
    assert.equal(summary.openReferrals, 3);
  });

  it("HC-02 ignores closed referrals and students who are no longer active", () => {
    const summary = buildHomeCareSummary(profiles, [
      { studentId: "normal", status: ReferralStatus.CLOSED },
      { studentId: "left", status: ReferralStatus.ACCEPTED },
    ]);
    assert.deepEqual([summary.needsCare, summary.inCare, summary.openReferrals], [2, 0, 0]);
  });

  it("HC-03 splits risk by study year, unknown year last, and years add up to the total", () => {
    const { byStudyYear, risk, totalStudents } = buildHomeCareSummary(profiles, []);
    assert.deepEqual(byStudyYear.map(({ studyYear }) => studyYear), [1, 2, null]);
    assert.deepEqual(byStudyYear[0]!.risk, { NORMAL: 2, MEDIUM: 1, HIGH: 0, unscreened: 0 });
    assert.deepEqual(risk, { NORMAL: 2, MEDIUM: 1, HIGH: 1, unscreened: 1 });
    assert.equal(byStudyYear.reduce((sum, year) => sum + year.totalStudents, 0), totalStudents);
  });

  it("HC-04 returns zeros without students and never exposes student ids", () => {
    assert.deepEqual(buildHomeCareSummary([], []), {
      totalStudents: 0, needsCare: 0, inCare: 0, openReferrals: 0,
      risk: { NORMAL: 0, MEDIUM: 0, HIGH: 0, unscreened: 0 }, byStudyYear: [],
    });
    assert.doesNotMatch(JSON.stringify(buildHomeCareSummary(profiles, [])), /"(id|studentId|name)"/);
  });
});
