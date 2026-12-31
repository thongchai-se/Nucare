import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { ReferralStatus, ReferralTarget, RiskLevel } from "@prisma/client";
import { fakeDb, useFakePrisma } from "../test-support/fake-prisma";
import { getMentalHealthStudentHistory, getMentalHealthStudentHistoryByReferral } from "./mental-health-student-history";

const day = (value: string) => new Date(`${value}T03:00:00Z`);
const many = (rows: unknown[]) => ({ findMany: async () => rows });

const historyDb = (t: TestContext, referral: object | null) => {
  useFakePrisma(t, { surveyResponse: many([]) });
  return fakeDb<any>({
    user: {
      findFirst: async () => ({
        id: "u1", studentId: "6512345678", studyYear: 2, section: null, email: "u1@example.invalid",
        phone: "0800000000", guardianPhone: "0811111111", name: "นักศึกษา ตัวอย่าง",
        studentAssessments: [], _count: { studentCareRecords: 0, studentBehaviorRecords: 0 },
      }),
    },
    studentWellnessTrendSummary: many([]),
    specializedCareRecord: many([{
      id: "s1", sessionDate: day("2026-05-01"), activityType: null, progress: null, summary: "สรุปคลินิก",
      interventionPlan: "แผน", confidentialNotes: "บันทึกลับ", referralId: "r1", createdAt: day("2026-05-01"),
      mentalHealthUser: { name: "ผู้เชี่ยวชาญ" },
    }]),
    mentalHealthAppointment: many([{
      id: "a1", studentId: "u1", scheduledAt: day("2026-06-01"), location: "ห้องปรึกษา", note: "โน้ตนัด",
      status: "SCHEDULED", referralId: "r1", student: { name: "นักศึกษา ตัวอย่าง" }, mentalHealthUser: { name: "ผู้เชี่ยวชาญ" },
    }]),
    consultationRequest: { findMany: async () => [], count: async () => 105 },
    caseReferral: {
      findFirst: async () => referral,
      // คำค้นสิทธิ์ระบุ target ส่วนประวัติไม่ระบุ
      findMany: async (args) => args.where.target ? [] : [{
        id: "old", target: ReferralTarget.COUNSELING_CENTER, status: ReferralStatus.CLOSED, isUrgent: false,
        closedReason: "ดีขึ้นแล้ว", createdAt: day("2026-01-01"), advisor: null,
      }],
      groupBy: async () => [{ status: ReferralStatus.CLOSED, isUrgent: false, _count: { _all: 60 } }],
    },
    careRecord: many([]),
    behaviorRecord: many([]),
    emergencyCase: many([]),
    surveyResponse: {
      findMany: async (args) => args.take ? [{
        id: "p1", submittedAt: day("2026-04-01"), totalScore: 40, instrument: "GHQ-28",
        riskLevel: RiskLevel.HIGH, scoringSnapshot: null, survey: { title: "GHQ-28" },
      }] : [],
    },
    studentAssessment: many([]),
    surveyAssignment: many([]),
  });
};

const referral = (status: ReferralStatus, acceptedByUserId: string | null, declines: object[] = []) =>
  ({ id: "r1", studentId: "u1", status, acceptedByUserId, declines });

describe("getMentalHealthStudentHistory", () => {
  it("เจ้าของเคสได้เนื้อหาคลินิก เหตุผลปิดเคสเดิม และยอดรวมจากฐาน", async (t) => {
    const db = historyDb(t, referral(ReferralStatus.ACCEPTED, "mh"));
    const result = await getMentalHealthStudentHistoryByReferral(db, "mh", "r1");
    assert.ok(typeof result === "object");
    assert.equal(result.careSessions[0]?.confidentialNotes, "บันทึกลับ");
    assert.equal(result.appointments[0]?.note, "โน้ตนัด");
    assert.equal(result.student.phone, "0800000000");
    assert.deepEqual([result.consultationTotal, result.referrals.total, result.referrals.closed], [105, 60, 60]);
    assert.ok(result.activity.some((item) => item.topic.includes("เหตุผลที่ปิด: ดีขึ้นแล้ว")));
    assert.equal(result.assessments[0]?.riskLevel, "high");
  });

  it("คิวรอรับเห็นผลคัดกรองแต่ไม่เห็นเนื้อหาคลินิกและช่องทางติดต่อ", async (t) => {
    const db = historyDb(t, referral(ReferralStatus.PENDING, null));
    const result = await getMentalHealthStudentHistoryByReferral(db, "mh", "r1");
    assert.ok(typeof result === "object");
    assert.deepEqual(result.careSessions, []);
    assert.equal(result.appointments[0]?.note, "");
    assert.deepEqual([result.student.phone, result.student.email, result.student.guardianPhone], [null, null, null]);
    assert.equal(result.assessments[0]?.score, 40);
    assert.doesNotMatch(JSON.stringify(result), /บันทึกลับ|สรุปคลินิก|โน้ตนัด|ดีขึ้นแล้ว/);
  });

  it("ไม่พบเคส หรือเคสของคนอื่น/ที่ปฏิเสธแล้ว ถูกปฏิเสธ", async (t) => {
    assert.equal(await getMentalHealthStudentHistoryByReferral(historyDb(t, null), "mh", "r1"), "not_found");
    for (const row of [referral(ReferralStatus.ACCEPTED, "other"), referral(ReferralStatus.PENDING, null, [{ userId: "mh" }])]) {
      assert.equal(await getMentalHealthStudentHistoryByReferral(historyDb(t, row), "mh", "r1"), "forbidden");
    }
  });

  it("เรียกตรงโดยไม่มีเคสที่เข้าถึงได้คืน forbidden", async (t) => {
    assert.equal(await getMentalHealthStudentHistory(historyDb(t, null), "mh", "u1"), "forbidden");
  });
});
