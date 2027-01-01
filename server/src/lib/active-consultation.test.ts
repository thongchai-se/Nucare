import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConsultationRequestStatus } from "@prisma/client";
import {
  ACTIVE_CONSULTATION_STATUSES,
  activeConsultationConflictMessage,
  isActiveConsultationStatus,
} from "./active-consultation";

describe("active-consultation", () => {
  it("PENDING / ACCEPTED / SCHEDULED ถือว่ายังเปิดอยู่", () => {
    assert.equal(isActiveConsultationStatus(ConsultationRequestStatus.PENDING), true);
    assert.equal(isActiveConsultationStatus(ConsultationRequestStatus.ACCEPTED), true);
    assert.equal(isActiveConsultationStatus(ConsultationRequestStatus.SCHEDULED), true);
    assert.equal(isActiveConsultationStatus(ConsultationRequestStatus.CANCEL_REQUESTED), false);
    assert.equal(isActiveConsultationStatus(ConsultationRequestStatus.AWAITING_OUTCOME), false);
    assert.equal(isActiveConsultationStatus(ConsultationRequestStatus.CLOSED), false);
    assert.equal(isActiveConsultationStatus(ConsultationRequestStatus.CANCELLED), false);
  });

  it("ACTIVE_CONSULTATION_STATUSES ครอบคลุมเฉพาะสถานะที่ยังไม่จบ", () => {
    assert.deepEqual(ACTIVE_CONSULTATION_STATUSES, [
      ConsultationRequestStatus.PENDING,
      ConsultationRequestStatus.ACCEPTED,
      ConsultationRequestStatus.SCHEDULED,
    ]);
  });

  it("ข้อความขัดแย้งแยกตามสถานะ", () => {
    assert.match(
      activeConsultationConflictMessage(ConsultationRequestStatus.SCHEDULED),
      /นัดปรึกษาที่ยืนยันแล้ว/
    );
    assert.match(
      activeConsultationConflictMessage(ConsultationRequestStatus.ACCEPTED),
      /รับแล้ว/
    );
    assert.match(
      activeConsultationConflictMessage(ConsultationRequestStatus.PENDING),
      /รออาจารย์รับ/
    );
  });
});

it("ยกเลิกคำขอทันที ปิดแจ้งเตือน แจ้งอาจารย์ และขอปรึกษาใหม่ได้ทั้งสองช่องทาง", async (context) => {
  const teacher = { id: "teacher", name: "Teacher", role: "ADVISOR", additionalRoles: [], email: null };
  const student = { id: "student", name: "Student" };
  const row = {
    id: "request", studentId: student.id, teacherId: teacher.id, teacher, student,
    topic: "Fixture", preferredChannel: "IN_PERSON", scheduledAt: null, scheduleOffers: [],
    status: "PENDING" as ConsultationRequestStatus, alertId: "linked", closedAt: null as Date | null,
    createdAt: new Date(), updatedAt: new Date(),
  };
  const writes: string[] = [];
  const tx = {
    consultationRequest: {
      updateManyAndReturn: async () => [],
      findFirst: async ({ where }: { where: { status?: { in: string[] } } }) =>
        !where.status || where.status.in.includes(row.status) ? row : null,
      findMany: async ({ where }: { where: { status: { in: string[] } } }) => where.status.in.includes(row.status) ? [row] : [],
      updateMany: async ({ where, data }: { where: unknown; data: Partial<typeof row> }) => {
        assert.deepEqual(where, { id: row.id, studentId: student.id, status: row.status, scheduledAt: null });
        Object.assign(row, data);
        return { count: 1 };
      },
      findUniqueOrThrow: async () => row,
    },
    caseReferral: { findFirst: async () => null },
    mentalHealthAppointment: { updateManyAndReturn: async () => [] },
    consultationScheduleOffer: { updateMany: async () => { writes.push("offers"); } },
    alert: {
      updateMany: async ({ where, data }: { where: unknown; data: { status: string } }) => {
        assert.deepEqual(where, { id: row.alertId, recipientUserId: teacher.id });
        assert.equal(data.status, "CLOSED");
        writes.push("close");
      },
      create: async ({ data }: { data: { title: string; recipientUserId: string } }) => {
        assert.equal(data.recipientUserId, teacher.id);
        assert.equal(data.title, "นักศึกษายกเลิกคำขอปรึกษา");
        writes.push("notice");
        return { id: "notice" };
      },
    },
    auditLog: { create: async () => { writes.push("audit"); } },
  };
  const shared = globalThis as typeof globalThis & { prisma?: unknown };
  const original = shared.prisma;
  shared.prisma = { ...tx, $transaction: async (run: (db: typeof tx) => Promise<unknown>) => run(tx) };
  context.after(() => { shared.prisma = original; });
  const { cancelConsultationRequest } = await import("../controllers/student.controller");
  const { findStudentConsultationConflict } = await import("./student-counseling-request");
  const db = tx as unknown as Parameters<typeof findStudentConsultationConflict>[0];
  const req = {
    user: { userId: student.id, role: "STUDENT", roles: ["STUDENT"] },
    params: { requestId: row.id }, body: { reason: "ตารางเวลาไม่สะดวกในช่วงนี้" }, ip: "127.0.0.1",
  } as unknown as import("express").Request;
  for (const status of ["PENDING", "ACCEPTED"] as const) {
    Object.assign(row, { status, closedAt: null });
    writes.length = 0;
    const res = { statusCode: 0, status(code: number) { this.statusCode = code; return this; }, json() {} };
    assert.ok(await findStudentConsultationConflict(db, student.id, "advisor"));
    await cancelConsultationRequest(req, res as unknown as import("express").Response);
    assert.equal(res.statusCode, 200);
    assert.equal(row.status, "CANCELLED");
    assert.ok(row.closedAt instanceof Date);
    assert.deepEqual(writes, ["offers", "close", "notice", "audit"]);
    for (const target of ["advisor", "specialist"] as const) {
      assert.equal(await findStudentConsultationConflict(db, student.id, target), null);
    }
  }
});
