import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ADVISOR_ROADMAP_WORDS, buildReferralRoadmap } from "./referral-roadmap";

describe("buildReferralRoadmap", () => {
  it("ที่ปรึกษาเห็นคำว่าเรื่อง ส่วนผู้บริหารเห็นคำเดิม", () => {
    const input = {
      createdAt: new Date("2026-11-01T10:00:00.000Z"), status: "CLOSED" as const, advisorName: "อ.ทดสอบ",
      targetLabel: "ทีมสุขภาพจิต", reason: "ติดตามเครียด", isUrgent: false, careSessionCount: 0,
    };
    assert.deepEqual(buildReferralRoadmap(input, ADVISOR_ROADMAP_WORDS).map(({ label }) => label), ["ส่งต่อ", "รับเรื่องแล้ว", "ปิดเรื่อง"]);
    assert.doesNotMatch(JSON.stringify(buildReferralRoadmap(input, ADVISOR_ROADMAP_WORDS)), /เคส/);
    assert.deepEqual(buildReferralRoadmap(input).map(({ label }) => label), ["ส่งต่อเคส", "รับเคสแล้ว", "ปิดเคส"]);
  });

  it("PENDING only has sent step", () => {
    const steps = buildReferralRoadmap({
      createdAt: new Date("2026-11-01T10:00:00.000Z"),
      status: "PENDING",
      advisorName: "อ.ทดสอบ",
      targetLabel: "ทีมสุขภาพจิต",
      reason: "ติดตามเครียด",
      isUrgent: false,
      careSessionCount: 0,
    });
    assert.equal(steps.length, 1);
    assert.equal(steps[0]?.kind, "sent");
  });

  it("ACCEPTED adds accept pin and optional care", () => {
    const steps = buildReferralRoadmap({
      createdAt: new Date("2026-11-01T10:00:00.000Z"),
      status: "ACCEPTED",
      advisorName: "อ.ทดสอบ",
      targetLabel: "ทีมสุขภาพจิต",
      reason: "ติดตามเครียด",
      isUrgent: true,
      acceptedAt: new Date("2026-11-01T12:00:00.000Z"),
      acceptedByName: "อ.สุขภาพจิต",
      careSessionCount: 1,
      latestCareSessionAt: new Date("2026-11-02T09:00:00.000Z"),
      latestCareProviderName: "อ.สุขภาพจิต",
    });
    assert.deepEqual(
      steps.map((step) => step.kind),
      ["sent", "accepted", "care"]
    );
  });

  it("CLOSED ends with closed pin", () => {
    const steps = buildReferralRoadmap({
      createdAt: new Date("2026-11-01T10:00:00.000Z"),
      status: "CLOSED",
      advisorName: "อ.ทดสอบ",
      targetLabel: "พัฒนานักศึกษา",
      reason: "ทุน",
      isUrgent: false,
      acceptedAt: new Date("2026-11-01T11:00:00.000Z"),
      closedAt: new Date("2026-11-03T08:00:00.000Z"),
      careSessionCount: 0,
    });
    assert.equal(steps.at(-1)?.kind, "closed");
  });

  it("CLOSED tells the advisor what the case owner asked them to do next", () => {
    const steps = buildReferralRoadmap({
      createdAt: new Date("2026-11-01T10:00:00.000Z"), status: "CLOSED", advisorName: "อ.ทดสอบ", targetLabel: "ทีมสุขภาพจิต",
      reason: "ติดตามเครียด", isUrgent: false, closedAt: new Date("2026-11-03T08:00:00.000Z"), careSessionCount: 0,
      closingMessage: "ดูการเข้าเรียนต่อ",
    });
    assert.ok(JSON.stringify(steps.at(-1)).includes("ดูการเข้าเรียนต่อ"));
  });
});
