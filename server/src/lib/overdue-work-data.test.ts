import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { DAY_MS } from "./escalation-config";
import { HOSPITAL_OUTCOME_LABEL, HOSPITAL_PENDING_LABEL } from "./hospital-outcome";
import { listOverdueWork } from "./overdue-work";

const now = new Date("2026-12-20T09:00:00Z");
const ago = (days: number) => new Date(+now - days * DAY_MS);
const student = { id: "student", name: "นักศึกษา ตัวอย่าง", studentId: null };
const owner = { id: "owner", name: "ผู้ดูแล", email: null, isActive: true, role: "MENTAL_HEALTH", additionalRoles: [] };
const referral = (id: string, data: object) => ({
  id, status: "ACCEPTED", target: "COUNSELING_CENTER", advisorId: "advisor", createdAt: ago(40), updatedAt: ago(30), student,
  acceptedBy: owner, careLevel: null, followUpDueAt: null, specializedCareRecords: [], mentalHealthAppointments: [], ...data,
});

describe("list overdue work", () => {
  it("OW-10 จัดชนิด ทีม และผู้ดูแลของเรื่องค้าง เรียงค้างนานก่อน", async (t) => {
    const request = (id: string, status: string, recipientId = "owner") => ({
      id, status, studentId: "student", createdAt: ago(9), acknowledgedAt: ago(8), recipient: { ...owner, id: recipientId },
    });
    useFakePrisma(t, {
      caseReferral: { findMany: async ({ where, distinct }) => distinct ? [
        { id: "ended", studentId: "student", updatedAt: ago(4), advisorMessage: null }, { id: "just-ended", studentId: "talked", updatedAt: ago(4), advisorMessage: null },
      ] : where.AND ? [] : !where.hospitalReferredAt ? [
        referral("due", { followUpDueAt: ago(1), careLevel: "RED" }),
        referral("waiting", { status: "PENDING", target: "STUDENT_DEVELOPMENT", createdAt: ago(5) }),
        referral("direct", { status: "PENDING", advisorId: null, createdAt: ago(4) }),
        referral("idle", { specializedCareRecords: [{ createdAt: ago(20) }] }),
      ] : [
        { id: "hospital", studentId: "a", hospitalReferredAt: ago(10), followUpDueAt: null, closedReason: HOSPITAL_PENDING_LABEL, updatedAt: ago(10), student, acceptedBy: owner },
        { id: "arrived", studentId: "b", hospitalReferredAt: ago(20), followUpDueAt: ago(0.5), closedReason: HOSPITAL_OUTCOME_LABEL.ARRIVED, updatedAt: ago(7.5), student, acceptedBy: owner },
        { id: "recent", studentId: "c", hospitalReferredAt: ago(20), followUpDueAt: ago(-5), closedReason: HOSPITAL_OUTCOME_LABEL.ARRIVED, updatedAt: ago(2), student, acceptedBy: owner },
        { id: "stopped", studentId: "d", hospitalReferredAt: ago(20), followUpDueAt: null, closedReason: HOSPITAL_OUTCOME_LABEL.STOPPED, updatedAt: ago(10), student, acceptedBy: owner },
      ], groupBy: async () => [] },
      consultationRequest: { findMany: async () => [
        { id: "asked", status: "PENDING", createdAt: ago(6), updatedAt: ago(6), scheduledAt: null, student, teacher: owner, scheduleOffers: [] },
        { id: "unbooked", status: "ACCEPTED", createdAt: ago(20), updatedAt: ago(15), scheduledAt: null, student, teacher: owner, scheduleOffers: [{ createdAt: ago(12) }] },
        { id: "outcome", status: "AWAITING_OUTCOME", createdAt: ago(20), updatedAt: ago(1), scheduledAt: ago(3), student, teacher: owner, scheduleOffers: [] },
      ] },
      mentalHealthAppointment: { findMany: async () => [{ id: "visit", scheduledAt: ago(2.5), student, mentalHealthUser: owner }] },
      alert: { findMany: async () => [request("open", "OPEN"), request("taken", "ACKNOWLEDGED"), request("former", "OPEN", "former")] },
      user: { findMany: async () => [{ ...student, studentAssignments: [{ advisor: { id: "owner", name: "ผู้ดูแล" } }] }] },
      careRecord: { findMany: async () => [{ id: "talk", nextDueAt: ago(0.2), student: { ...student, studentAssignments: [{ advisor: { ...owner, id: "current" } }] } }], groupBy: async () => [{ studentId: "talked", _max: { createdAt: ago(1) } }] },
    });
    const items = await listOverdueWork(now);
    assert.deepEqual(items.map((i) => [i.id, i.kind]), [
      ["idle", "CASE_IDLE"], ["unbooked", "CONSULTATION_UNSCHEDULED"], ["hospital", "HOSPITAL_OUTCOME"], ["open", "ADVISOR_REQUEST_UNACCEPTED"],
      ["taken", "ADVISOR_REQUEST_UNRECORDED"], ["asked", "CONSULTATION_UNANSWERED"], ["waiting", "REFERRAL_UNACCEPTED"],
      ["direct", "REFERRAL_UNACCEPTED"], ["ended", "CARE_HANDOVER"], ["outcome", "CONSULTATION_OUTCOME"], ["visit", "APPOINTMENT_OUTCOME"], ["due", "FOLLOW_UP_DUE"], ["arrived", "HOSPITAL_FOLLOW_UP"], ["talk", "ADVISOR_FOLLOW_UP_DUE"],
    ]);
    const byId = new Map(items.map((i) => [i.id, i]));
    assert.deepEqual([byId.get("waiting")!.team, byId.get("waiting")!.owner, byId.get("waiting")!.remind], ["STUDENT_DEVELOPMENT", null, false]);
    assert.equal(byId.get("direct")!.remind, true);
    assert.equal(byId.get("asked")!.remind, false);
    assert.deepEqual(byId.get("idle")!.since, ago(20));
    assert.deepEqual(byId.get("unbooked")!.since, ago(12));
    assert.equal(byId.get("due")!.careLevel, "RED");
    assert.equal(byId.get("talk")!.owner?.id, "current", "เตือนที่ปรึกษาคนปัจจุบัน");
  });
});
