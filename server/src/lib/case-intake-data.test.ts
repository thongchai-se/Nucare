import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { CaseIntakeError, openCase, openCaseFromRoom } from "./case-intake";
import { getEmailProvider } from "./email";

const base = { actorUserId: "actor", studentId: "student", channel: "โทรศัพท์", reason: "เรื่องสมมติ", target: "COUNSELING_CENTER" as const, acceptSelf: true };

function setup(t: TestContext, options: { open?: object; room?: object | null } = {}) {
  t.mock.method(getEmailProvider(), "send", async () => ({ ok: true as const }));
  const referrals: any[] = [];
  const alerts: any[] = [];
  const audits: any[] = [];
  let roomWhere: any;
  useFakePrisma(t, {
    user: {
      findFirst: async ({ where }) => where.role === "STUDENT" ? { id: "student", email: "student@example.invalid" } : null,
      findMany: async () => [{ id: "team", email: null }],
    },
    caseReferral: {
      findFirst: async () => options.open ?? null,
      create: async ({ data }) => { referrals.push(data); return { id: "case", status: "PENDING", isUrgent: false, ...data }; },
    },
    alert: {
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
      createMany: async ({ data }) => { alerts.push(...data); return { count: data.length }; },
    },
    studentWellnessTrendSummary: { updateMany: async () => ({ count: 0 }) },
    auditLog: { create: async ({ data }) => { audits.push(data); return {}; } },
    openConsultationRoom: { findFirst: async (args) => { roomWhere = args.where; return options.room ?? null; } },
  });
  return { referrals, alerts, audits, roomWhere: () => roomWhere };
}

describe("case intake", () => {
  it("CI-10 รับดูแลเองสร้างเคสที่รับแล้วและแจ้งนักศึกษา ไม่เข้าคิวทีม", async (t) => {
    const state = setup(t);
    assert.deepEqual(await openCase(base), { id: "case" });
    assert.deepEqual([state.referrals[0].status, state.referrals[0].acceptedByUserId], ["ACCEPTED", "actor"]);
    assert.equal(state.referrals[0].reason, "โทรศัพท์ · เรื่องสมมติ");
    assert.equal(state.referrals[0].sourceType, "StaffIntake");
    assert.deepEqual(state.alerts.map((a) => a.recipientUserId), ["student"]);
    assert.equal(state.audits[0].action, "case-intake.create");
  });

  it("CI-11 ส่งให้ทีมสุขภาพจิตเป็นเคสรอรับและแจ้งทีม", async (t) => {
    const state = setup(t);
    await openCase({ ...base, acceptSelf: false, isUrgent: true });
    assert.ok(!("status" in state.referrals[0]));
    assert.equal(state.referrals[0].isUrgent, true);
    assert.deepEqual(state.alerts.map((a) => [a.recipientUserId, a.type]), [["team", "REFERRAL_RECEIVED"]]);
  });

  it("CI-12 มีเคสเปิดอยู่แล้วเปิดซ้ำไม่ได้", async (t) => {
    const state = setup(t, { open: { status: "PENDING" } });
    await assert.rejects(openCase(base), (e: unknown) => e instanceof CaseIntakeError && e.status === 409);
    assert.equal(state.referrals.length, 0);
  });

  it("CI-13 เปิดจากห้องได้เฉพาะห้องระบุตัวตนของผู้เชี่ยวชาญคนนั้น", async (t) => {
    const options: { room: object | null } = { room: null };
    const state = setup(t, options);
    const input = { actorUserId: "actor", roomId: "room", reason: "เรื่องสมมติ" };
    await assert.rejects(openCaseFromRoom(input), (e: unknown) => e instanceof CaseIntakeError && e.status === 404);
    assert.equal(state.referrals.length, 0);
    assert.deepEqual([state.roomWhere().specialistId, state.roomWhere().mode, state.roomWhere().closingBy], ["actor", "IDENTIFIED", null]);
    options.room = { studentId: "student" };
    await openCaseFromRoom(input);
    assert.equal(state.referrals[0].reason, "ห้องสนทนา · เรื่องสมมติ");
    assert.equal(state.referrals[0].acceptedByUserId, "actor");
  });
});
