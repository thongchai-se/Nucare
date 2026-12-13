import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConsultationPreferredChannel, ConsultationRequestStatus } from "@prisma/client";
import type { Request, Response } from "express";
import {
  canAdvisorCloseCompletedConsultation,
  canAdvisorConfirmCancelConsultation,
  canAdvisorDirectCancelConsultation,
  canStudentCancelConsultation,
  consultationChannelLabel,
  isStudentRequestChannel,
  scheduleLocationPlaceholder,
  studentRequestChannelOptions,
} from "./consultation-channels";

describe("consultation-channels", () => {
  it("จำกัดช่องทางที่นิสิตเลือกได้แค่ออนไลน์และออนไซต์", () => {
    assert.deepEqual(Object.keys(studentRequestChannelOptions()).sort(), [
      "IN_PERSON",
      "ONLINE",
    ]);
    assert.equal(isStudentRequestChannel("ONLINE"), true);
    assert.equal(isStudentRequestChannel("IN_PERSON"), true);
    assert.equal(isStudentRequestChannel("MESSAGE"), false);
    assert.equal(isStudentRequestChannel("PHONE"), false);
  });

  it("ป้ายและ placeholder สถานที่ตามช่องทาง", () => {
    assert.equal(consultationChannelLabel(ConsultationPreferredChannel.ONLINE), "ออนไลน์");
    assert.equal(consultationChannelLabel(ConsultationPreferredChannel.IN_PERSON), "ออนไซต์");
    assert.equal(consultationChannelLabel(ConsultationPreferredChannel.MESSAGE), "ข้อความในระบบ (เดิม)");
    assert.match(scheduleLocationPlaceholder(ConsultationPreferredChannel.MESSAGE), /ห้องที่ปรึกษาหรือลิงก์ประชุม/);
    assert.match(
      scheduleLocationPlaceholder(ConsultationPreferredChannel.ONLINE),
      /Teams|Zoom/
    );
    assert.match(
      scheduleLocationPlaceholder(ConsultationPreferredChannel.IN_PERSON),
      /ห้อง/
    );
  });

  it("นิสิตขอยกเลิกได้เฉพาะก่อนยืนยันนัด และอาจารย์ยืนยัน/ปิดตามสถานะ", () => {
    assert.equal(canStudentCancelConsultation(ConsultationRequestStatus.PENDING), true);
    assert.equal(canStudentCancelConsultation(ConsultationRequestStatus.ACCEPTED), true);
    assert.equal(canStudentCancelConsultation(ConsultationRequestStatus.SCHEDULED), false);
    assert.equal(canStudentCancelConsultation(ConsultationRequestStatus.CANCEL_REQUESTED), false);
    assert.equal(canStudentCancelConsultation(ConsultationRequestStatus.CLOSED), false);
    assert.equal(canStudentCancelConsultation(ConsultationRequestStatus.CANCELLED), false);

    assert.equal(canAdvisorConfirmCancelConsultation(ConsultationRequestStatus.CANCEL_REQUESTED), true);
    assert.equal(canAdvisorConfirmCancelConsultation(ConsultationRequestStatus.PENDING), false);
    assert.equal(canAdvisorDirectCancelConsultation(ConsultationRequestStatus.PENDING), true);
    assert.equal(canAdvisorDirectCancelConsultation(ConsultationRequestStatus.ACCEPTED), true);
    assert.equal(canAdvisorDirectCancelConsultation(ConsultationRequestStatus.SCHEDULED), false);
    assert.equal(canAdvisorCloseCompletedConsultation(ConsultationRequestStatus.SCHEDULED), true);
    assert.equal(canAdvisorCloseCompletedConsultation(ConsultationRequestStatus.PENDING), false);
    assert.equal(
      canAdvisorCloseCompletedConsultation(
        ConsultationRequestStatus.ACCEPTED,
        ConsultationPreferredChannel.MESSAGE
      ),
      true
    );
    assert.equal(
      canAdvisorCloseCompletedConsultation(
        ConsultationRequestStatus.PENDING,
        ConsultationPreferredChannel.MESSAGE
      ),
      false
    );
  });
});

it("ยกเลิกนัดที่ยืนยันโดยตรวจเจ้าของและสถานะเดิมตอนบันทึก", async (context) => {
  const reason = "ตารางเวลาไม่สะดวกในช่วงนี้";
  const scheduledAt = new Date(Date.now() + 60_000);
  const teacher = { id: "teacher", name: "Test teacher", email: null, role: "ADVISOR", additionalRoles: [], image: null, employeeId: null };
  const existing = {
    id: "appointment", studentId: "student", teacherId: teacher.id, status: "SCHEDULED", scheduledAt,
    scheduleLocation: "Test room", alertId: "alert", teacher, student: { id: "student", name: "Test student" },
    topic: "Test consultation", preferredChannel: "IN_PERSON", note: null, advisorNote: null,
    createdAt: scheduledAt, updatedAt: scheduledAt, acceptedAt: scheduledAt, closedAt: null, scheduleOffers: [],
  };
  let stale = false;
  let saved: Record<string, unknown> | undefined;
  let sideEffects = 0;
  const tx = {
    consultationRequest: {
      updateManyAndReturn: async () => [],
      updateMany: async ({ where, data }: { where: unknown; data: Record<string, unknown> }) => {
        assert.deepEqual(where, { id: existing.id, studentId: "student", status: "SCHEDULED", scheduledAt });
        if (stale) return { count: 0 };
        saved = { ...existing, ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) };
        return { count: 1 };
      },
      findUniqueOrThrow: async () => saved,
    },
    consultationScheduleOffer: { updateMany: async () => { sideEffects++; } },
    mentalHealthAppointment: { updateMany: async () => { return { count: 0 }; } },
    alert: {
      updateMany: async () => { sideEffects++; },
      create: async () => { sideEffects++; return { id: "notice" }; },
    },
    auditLog: { create: async () => { sideEffects++; } },
  };
  const fixturePrisma = {
    consultationRequest: {
      findFirst: async ({ where }: { where: { studentId: string } }) =>
        where.studentId === existing.studentId ? existing : null,
    },
    $transaction: async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
    $queryRaw: async () => [],
  };
  const shared = globalThis as typeof globalThis & { prisma?: unknown };
  const original = shared.prisma;
  shared.prisma = fixturePrisma;
  context.after(() => { shared.prisma = original; });
  const { cancelConsultationRequest } = await import("../controllers/student.controller");

  const cancel = async (userId: string) => {
    const req = { user: { userId, role: "STUDENT", roles: ["STUDENT"] }, params: { requestId: existing.id }, body: { reason }, ip: "127.0.0.1" } as unknown as Request;
    const res = { statusCode: 0, status(code: number) { this.statusCode = code; return this; }, json() {} };
    await cancelConsultationRequest(req, res as unknown as Response);
    return res.statusCode;
  };

  assert.equal(await cancel("different-student"), 404);
  stale = true;
  assert.equal(await cancel("student"), 409);
  assert.equal(sideEffects, 0);
  stale = false;
  assert.equal(await cancel("student"), 200);
  assert.equal(saved?.status, "CANCELLED");
  assert.equal(saved?.scheduledAt, scheduledAt);
  assert.equal(saved?.scheduleLocation, existing.scheduleLocation);
  assert.ok(saved?.closedAt instanceof Date);
  assert.equal(sideEffects, 4);
});
