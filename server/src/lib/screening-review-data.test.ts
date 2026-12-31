import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { AlertStatus, ReferralStatus, ReferralTarget, RiskLevel, Role } from "@prisma/client";
import { useFakePrisma, type FakeTables } from "../test-support/fake-prisma";
import { acknowledgeScreeningReview, listScreeningReviews, SCREENING_REVIEW_ACK_ACTION } from "./screening-review";

const submittedAt = new Date("2026-12-01T00:00:00Z");
const now = new Date("2026-12-15T00:00:00Z");

const row = (id: string, studentId: string, riskLevel: RiskLevel, extra: object = {}) => ({
  id, studentId, surveyId: "s1", riskLevel, submittedAt, scoringSnapshot: null,
  survey: { title: "GHQ-28" }, wave: { label: "รอบ 1" },
  student: {
    id: studentId, name: "นักศึกษา ตัวอย่าง", studentId: "6512345678", studyYear: 2, section: "1",
    phone: null, guardianPhone: null, studentAssignments: [],
  },
  ...extra,
});

const listTables = (input: {
  rows: ReturnType<typeof row>[];
  seen?: any[];
  referrals?: object[];
  acks?: object[];
  answers?: object[];
}): FakeTables => ({
  surveyResponse: {
    findMany: async (args) => { input.seen?.push(args); return input.rows; },
    groupBy: async () => input.rows.map((item) => ({ studentId: item.studentId, surveyId: item.surveyId, _max: { submittedAt } })),
  },
  caseReferral: { findMany: async () => input.referrals ?? [] },
  careRecord: { groupBy: async () => [] },
  alert: { findMany: async () => [] },
  studentAdvisorAssignment: { findMany: async () => [] },
  auditLog: {
    findMany: async (args) => (args.where.actorUserId ? input.acks ?? [] : []),
  },
  surveyAnswer: { findMany: async () => input.answers ?? [] },
});

describe("listScreeningReviews", () => {
  it("บทบาทไม่มีคิวได้รายการว่างโดยไม่อ่านฐาน", async (t) => {
    useFakePrisma(t, {});
    const result = await listScreeningReviews({ actorUserId: "mh", roles: [Role.MENTAL_HEALTH], now });
    assert.deepEqual(result, { scope: "none", items: [], truncated: false });
  });

  it("ที่ปรึกษาค้นเฉพาะนิสิตในความดูแล และเรียงเสี่ยงสูงก่อน", async (t) => {
    const seen: any[] = [];
    useFakePrisma(t, listTables({
      rows: [row("r-mid", "u1", RiskLevel.MEDIUM), row("r-high", "u2", RiskLevel.HIGH)],
      seen,
      acks: [{ entityId: "r-mid", createdAt: now }],
    }));
    const result = await listScreeningReviews({ actorUserId: "adv", roles: [Role.ADVISOR], now });
    assert.deepEqual(seen[0].where.student.studentAssignments, { some: { advisorId: "adv", isActive: true } });
    assert.deepEqual(result.items.map((item) => [item.responseId, item.status]), [["r-high", "PENDING"], ["r-mid", "ACKNOWLEDGED"]]);
    assert.equal(result.truncated, false);
  });

  it("เคสที่ติดตามผลแล้วถูกซ่อนจากคิว OPEN แต่เห็นเมื่อขอ REFERRED", async (t) => {
    useFakePrisma(t, listTables({
      rows: [row("r1", "u1", RiskLevel.HIGH)],
      referrals: [{
        id: "c1", studentId: "u1", target: ReferralTarget.COUNSELING_CENTER, status: ReferralStatus.ACCEPTED,
        advisorId: "a", acceptedByUserId: "mh", sourceType: null, sourceId: null, createdAt: now,
        specializedCareRecords: [], mentalHealthAppointments: [], followUps: [],
      }],
    }));
    const open = await listScreeningReviews({ actorUserId: "admin", roles: [Role.ADMIN], now });
    const referred = await listScreeningReviews({ actorUserId: "admin", roles: [Role.ADMIN], status: "REFERRED", now });
    assert.equal(open.items.length, 0);
    assert.deepEqual(referred.items.map((item) => item.responseId), ["r1"]);
  });

  it("งานพัฒนานิสิตเห็นข้อความขอความช่วยเหลือ ผู้ดูแลระบบไม่เห็น", async (t) => {
    useFakePrisma(t, listTables({
      rows: [row("r1", "u1", RiskLevel.NORMAL, { scoringSnapshot: { helpRequested: true } })],
      answers: [{ responseId: "r1", value: "  อยากคุยเรื่องความเครียด " }],
    }));
    const staff = await listScreeningReviews({ actorUserId: "sd", roles: [Role.STUDENT_DEVELOPMENT], now });
    const admin = await listScreeningReviews({ actorUserId: "admin", roles: [Role.ADMIN], now });
    assert.equal(staff.items[0]?.helpRequest, "อยากคุยเรื่องความเครียด");
    assert.equal(admin.items[0]?.helpRequest, null);
  });
});

describe("acknowledgeScreeningReview", () => {
  const writes = (t: TestContext, options: { response?: object | null; assigned?: boolean; existing?: object | null }) => {
    const alerts: any[] = [];
    const audits: any[] = [];
    useFakePrisma(t, {
      surveyResponse: { findFirst: async () => options.response ?? null },
      studentAdvisorAssignment: { findFirst: async () => (options.assigned ? { id: "a" } : null) },
      auditLog: {
        findFirst: async () => options.existing ?? null,
        create: async (args) => { audits.push(args.data); return args.data; },
      },
      alert: { updateMany: async (args) => { alerts.push(args); return { count: 1 }; } },
    });
    return { alerts, audits };
  };
  const high = { id: "r1", studentId: "u1", riskLevel: RiskLevel.HIGH, scoringSnapshot: null };

  it("บันทึกการรับทราบและปิดเฉพาะแจ้งเตือนของตนเอง", async (t) => {
    const { alerts, audits } = writes(t, { response: high, assigned: true });
    const result = await acknowledgeScreeningReview({ actorUserId: "adv", roles: [Role.ADVISOR], responseId: "r1" });
    assert.deepEqual(result, { ok: true, alreadyAcknowledged: false });
    assert.equal(alerts[0].where.recipientUserId, "adv");
    assert.equal(alerts[0].data.status, AlertStatus.ACKNOWLEDGED);
    assert.equal(audits[0].action, SCREENING_REVIEW_ACK_ACTION);
    assert.equal(audits[0].entityId, "r1");
  });

  it("รับทราบซ้ำไม่เขียนเพิ่ม", async (t) => {
    const { alerts, audits } = writes(t, { response: high, existing: { id: "log" } });
    const result = await acknowledgeScreeningReview({ actorUserId: "sd", roles: [Role.STUDENT_DEVELOPMENT], responseId: "r1" });
    assert.deepEqual(result, { ok: true, alreadyAcknowledged: true });
    assert.equal(alerts.length + audits.length, 0);
  });

  it("ปฏิเสธที่ปรึกษาที่ไม่ได้ดูแลนิสิต และผลปกติ โดยไม่เขียนข้อมูล", async (t) => {
    const { alerts, audits } = writes(t, { response: { ...high, riskLevel: RiskLevel.NORMAL }, assigned: false });
    assert.deepEqual(
      await acknowledgeScreeningReview({ actorUserId: "other", roles: [Role.ADVISOR], responseId: "r1" }),
      { ok: false, code: "NOT_FOUND" },
    );
    assert.deepEqual(
      await acknowledgeScreeningReview({ actorUserId: "admin", roles: [Role.ADMIN], responseId: "r1" }),
      { ok: false, code: "NOT_ELIGIBLE" },
    );
    assert.deepEqual(
      await acknowledgeScreeningReview({ actorUserId: "mh", roles: [Role.MENTAL_HEALTH], responseId: "r1" }),
      { ok: false, code: "NOT_FOUND" },
    );
    assert.equal(alerts.length + audits.length, 0);
  });
});
