import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ADVISOR_CANCEL_REASON_OTHER,
  ADVISOR_CANCEL_REASONS,
  CANCELLED_CASE_LABEL,
  CANCEL_REQUESTED_LABEL,
  CANCEL_REQUEST_MARKER,
  CANCEL_REQUEST_PREFIX,
  CLOSED_CASE_LABEL,
  consultationClosedStatusLabel,
  consultationClosedTone,
  formatAdvisorDirectCancelNote,
  formatStudentCancelRequestNote,
  isAdvisorCancelReason,
  isCancelRequestNote,
  isStudentCancelReason,
  STUDENT_CANCEL_REASONS,
  validateAdvisorCancelReasonInput,
} from "./consultation-close";

describe("consultation-close", () => {
  it("CC-01 เหตุผลนักศึกษาครบและกันค่าแปลก", () => {
    assert.ok(STUDENT_CANCEL_REASONS.length >= 6);
    assert.equal(isStudentCancelReason(STUDENT_CANCEL_REASONS[0]), true);
    assert.equal(isStudentCancelReason("ปิดเพราะขี้เกียจ"), false);
    assert.equal(isStudentCancelReason(""), false);
  });

  it("CC-02 จัดรูปหมายเหตุขอยกเลิก", () => {
    const studentNote = formatStudentCancelRequestNote("ตารางเวลาไม่สะดวกในช่วงนี้");
    assert.equal(studentNote, `${CANCEL_REQUEST_PREFIX}ตารางเวลาไม่สะดวกในช่วงนี้`);
    assert.equal(isCancelRequestNote(studentNote), true);
  });

  it("CC-03 ป้ายยกเลิกเหลือง / ปิดเคสแล้วเขียว", () => {
    assert.equal(consultationClosedStatusLabel("AWAITING_OUTCOME"), "รอบันทึกผล");
    assert.equal(consultationClosedTone("AWAITING_OUTCOME"), "pending");
    assert.equal(consultationClosedStatusLabel("CANCELLED"), CANCELLED_CASE_LABEL);
    assert.equal(consultationClosedStatusLabel("CANCEL_REQUESTED"), CANCEL_REQUESTED_LABEL);
    assert.equal(CANCEL_REQUESTED_LABEL, "นศขอยกเลิก");
    assert.equal(consultationClosedStatusLabel("CLOSED", null), CLOSED_CASE_LABEL);
    assert.equal(consultationClosedStatusLabel("CLOSED", "พูดคุยเรียบร้อย"), CLOSED_CASE_LABEL);
    assert.equal(
      consultationClosedStatusLabel("CLOSED", `${CANCEL_REQUEST_PREFIX}ยังไม่พร้อม`),
      CANCELLED_CASE_LABEL
    );

    assert.equal(consultationClosedTone("CANCELLED"), "cancelled");
    assert.equal(consultationClosedTone("CLOSED", null), "done");
    assert.equal(consultationClosedTone("CLOSED", CANCEL_REQUEST_MARKER), "cancelled");
  });

  it("CC-04 อาจารย์ยกเลิกเองต้องมีเหตุผล และอื่นๆ ต้องกรอกเพิ่ม", () => {
    assert.ok(ADVISOR_CANCEL_REASONS.includes(ADVISOR_CANCEL_REASON_OTHER));
    assert.equal(isAdvisorCancelReason("นักศึกษาติดต่อไม่ได้ / ไม่ตอบกลับ"), true);
    assert.equal(isAdvisorCancelReason("ไม่มีในรายการ"), false);
    assert.equal(validateAdvisorCancelReasonInput(undefined), "กรุณาเลือกเหตุผลการยกเลิก");
    assert.equal(validateAdvisorCancelReasonInput("นักศึกษาติดต่อไม่ได้ / ไม่ตอบกลับ"), null);
    assert.match(
      validateAdvisorCancelReasonInput(ADVISOR_CANCEL_REASON_OTHER, "") || "",
      /รายละเอียด/
    );
    assert.equal(
      validateAdvisorCancelReasonInput(ADVISOR_CANCEL_REASON_OTHER, "นัดไม่ตรงช่วงสอบ"),
      null
    );
    assert.match(
      formatAdvisorDirectCancelNote("นักศึกษาติดต่อไม่ได้ / ไม่ตอบกลับ"),
      /อาจารย์ยกเลิก/
    );
    assert.match(
      formatAdvisorDirectCancelNote(ADVISOR_CANCEL_REASON_OTHER, "ติดภารกิจคณะ"),
      /อื่นๆ: ติดภารกิจคณะ/
    );
  });
});

it("เฉพาะอาจารย์เจ้าของนัดรอบันทึกผลเท่านั้นที่ปิด ยกเลิก หรือบันทึกไม่มาตามนัดได้", async (context) => {
  const scheduledAt = new Date("2026-01-10T04:00:00Z");
  const fixture = {
    id: "request", studentId: "student", teacherId: "owner", alertId: "linked",
    student: { id: "student", name: "Student", email: null, studentId: null, studyYear: null },
    topic: "Fixture", preferredChannel: "IN_PERSON", status: "AWAITING_OUTCOME",
    scheduledAt, scheduleLocation: "Room", scheduleOffers: [],
  };
  let row = { ...fixture };
  let audits = 0;
  const tx = {
    consultationRequest: {
      updateManyAndReturn: async () => [],
      findFirst: async ({ where }: { where: { teacherId: string } }) => where.teacherId === row.teacherId ? row : null,
      update: async ({ where, data }: { where: unknown; data: { status: string; closedAt: Date } }) => {
        assert.deepEqual(where, { id: fixture.id, teacherId: "owner", status: "AWAITING_OUTCOME", scheduledAt });
        assert.ok(data.closedAt instanceof Date);
        row = { ...row, status: data.status };
        return row;
      },
    },
    mentalHealthAppointment: { updateManyAndReturn: async () => [] },
    consultationScheduleOffer: { updateMany: async () => ({ count: 0 }) },
    alert: {
      updateMany: async ({ data }: { data: { status: string } }) => {
        assert.equal(data.status, "CLOSED");
        return { count: 1 };
      },
      create: async () => ({ id: "notice" }),
    },
    auditLog: { create: async () => { audits++; } },
  };
  const shared = globalThis as typeof globalThis & { prisma?: unknown };
  const original = shared.prisma;
  shared.prisma = { ...tx, $transaction: async (run: (db: typeof tx) => Promise<unknown>) => run(tx) };
  context.after(() => { shared.prisma = original; });
  const { updateAdvisorConsultationRequest } = await import("../controllers/advisor.controller");
  const update = async (userId: string, body: object, role = "ADVISOR") => {
    const req = {
      user: { userId, role, roles: [role] }, params: { requestId: row.id }, body, ip: "127.0.0.1",
    } as unknown as import("express").Request;
    const res = { statusCode: 0, status(code: number) { this.statusCode = code; return this; }, json() {} };
    await updateAdvisorConsultationRequest(req, res as unknown as import("express").Response);
    return res.statusCode;
  };
  assert.equal(await update("owner", { status: "CLOSED" }, "STUDENT"), 401);
  assert.equal(await update("owner", { status: "CANCELLED" }), 400);
  assert.equal(await update("owner", { status: "ACCEPTED" }), 409);
  for (const body of [
    { status: "CLOSED" },
    { status: "CANCELLED", noShow: true },
    { status: "CANCELLED", cancelReason: ADVISOR_CANCEL_REASONS[0] },
  ]) {
    row = { ...fixture };
    assert.equal(await update("other", body), 404);
    assert.equal(row.status, "AWAITING_OUTCOME");
    assert.equal(await update("owner", body), 200);
    assert.equal(row.status, body.status);
    assert.equal(await update("owner", body), body.noShow ? 409 : 400);
  }
  assert.equal(audits, 3);
});
