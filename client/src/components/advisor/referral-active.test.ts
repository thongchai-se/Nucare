import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { availableReferralTargets, hasActiveReferral, pickReferralForStudent, referralTargetsForStudent } from "./referral-active";
import type { AdvisorReferralItem } from "./types";

const base = {
  studentName: "นศ",
  studentCode: null,
  year: "2",
  target: "COUNSELING_CENTER" as const,
  reason: "x",
  isUrgent: false,
  createdAt: "2026-11-02T00:00:00.000Z",
  updatedAt: "2026-11-02T00:00:00.000Z",
  currentOwnerName: null,
  currentOwnerAssignedAt: null,
  careSessionCount: 0,
  latestCareSessionAt: null,
};

describe("hasActiveReferral", () => {
  it("blocks PENDING and ACCEPTED (กำลังดูแล)", () => {
    assert.equal(hasActiveReferral("PENDING"), true);
    assert.equal(hasActiveReferral("ACCEPTED"), true);
  });

  it("allows CLOSED or missing", () => {
    assert.equal(hasActiveReferral("CLOSED"), false);
    assert.equal(hasActiveReferral(undefined), false);
    assert.equal(hasActiveReferral(null), false);
  });
});

describe("pickReferralForStudent", () => {
  it("prefers open referral over newer CLOSED", () => {
    const referrals: AdvisorReferralItem[] = [
      { ...base, id: "closed-new", studentId: "s1", status: "CLOSED" },
      { ...base, id: "accepted-old", studentId: "s1", status: "ACCEPTED" },
    ];
    const picked = pickReferralForStudent(referrals, "s1");
    assert.equal(picked?.id, "accepted-old");
    assert.equal(hasActiveReferral(picked?.status), true);
  });
});

describe("availableReferralTargets", () => {
  it("ปิดเฉพาะหน่วยงานที่มีเคสเปิดอยู่", () => {
    assert.deepEqual(availableReferralTargets(), ["COUNSELING_CENTER", "STUDENT_DEVELOPMENT"]);
    assert.deepEqual(availableReferralTargets([{ target: "STUDENT_DEVELOPMENT", status: "PENDING" }]), ["COUNSELING_CENTER"]);
    assert.deepEqual(availableReferralTargets([{ target: "STUDENT_DEVELOPMENT", status: "CLOSED" }]), ["COUNSELING_CENTER", "STUDENT_DEVELOPMENT"]);
    assert.deepEqual(availableReferralTargets([
      { target: "STUDENT_DEVELOPMENT", status: "PENDING" },
      { target: "COUNSELING_CENTER", status: "ACCEPTED" },
    ]), []);
  });

  it("งานพัฒนานักศึกษารับเรื่องเพิ่มได้เมื่อเรื่องก่อนมีผู้รับแล้ว", () => {
    assert.deepEqual(availableReferralTargets([{ target: "STUDENT_DEVELOPMENT", status: "ACCEPTED" }]),
      ["COUNSELING_CENTER", "STUDENT_DEVELOPMENT"]);
  });

  it("นับเรื่องของนักศึกษาคนนั้นทั้งที่ตนส่งและคนอื่นส่ง", () => {
    const own: AdvisorReferralItem[] = [
      { ...base, id: "mine", studentId: "s1", status: "PENDING" },
      { ...base, id: "other-student", studentId: "s2", status: "PENDING", target: "STUDENT_DEVELOPMENT" },
    ];
    assert.deepEqual(referralTargetsForStudent(own, "s1"), ["STUDENT_DEVELOPMENT"]);
    assert.deepEqual(referralTargetsForStudent(own, "s1", [{ target: "STUDENT_DEVELOPMENT", status: "PENDING" }]), []);
  });
});
