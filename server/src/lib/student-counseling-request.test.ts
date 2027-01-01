import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ADVISOR_APPOINTMENT_TOPIC } from "./advisor-appointment";
import { ConsultationRequestStatus, ReferralStatus, ReferralTarget } from "@prisma/client";
import { createCounselingRequestSchema, findStudentConsultationConflict, planStudentCounselingRequest } from "./student-counseling-request";

describe("createCounselingRequestSchema", () => {
  it("เลือกนัดออนไลน์หรือออนไซต์กับผู้เชี่ยวชาญได้ และอ่านคำขอรูปแบบเดิมได้", () => {
    for (const preferredChannel of ["ONLINE", "IN_PERSON"]) {
      assert.deepEqual(createCounselingRequestSchema.parse({ specialistId: " specialist ", preferredChannel }), {
        specialistId: "specialist", preferredChannel,
      });
    }
    assert.deepEqual(createCounselingRequestSchema.parse({ note: " ขอนัด " }), { note: "ขอนัด" });
    assert.deepEqual(createCounselingRequestSchema.parse({ specialistId: "specialist" }), { specialistId: "specialist" });
  });

  it("ปฏิเสธรูปแบบนัดที่ไม่รู้จัก รูปแบบที่ไม่มีผู้รับ และฟิลด์ที่ไม่ได้ประกาศ", () => {
    for (const input of [
      { specialistId: "specialist", preferredChannel: "PHONE" },
      { preferredChannel: "ONLINE" },
      { specialistId: "specialist", preferredChannel: "IN_PERSON", studentId: "other" },
    ]) {
      assert.equal(createCounselingRequestSchema.safeParse(input).success, false);
    }
  });
});

describe("planStudentCounselingRequest", () => {
  it("SCR-01 สร้างคำขอเมื่อมีที่ปรึกษาและไม่มีคิวเปิด", () => {
    const plan = planStudentCounselingRequest({
      assignedAdvisorId: "adv-1",
      hasActiveCounselingReferral: false,
      note: "อยากคุยเรื่องความเครียด",
    });
    assert.equal(plan.action, "create");
    if (plan.action === "create") {
      assert.equal(plan.advisorId, "adv-1");
      assert.match(plan.reason, /อยากคุยเรื่องความเครียด/);
    }
  });

  it("SCR-02 ปฏิเสธเมื่อไม่มีที่ปรึกษา", () => {
    const plan = planStudentCounselingRequest({
      assignedAdvisorId: null,
      hasActiveCounselingReferral: false,
      note: null,
    });
    assert.equal(plan.action, "reject");
    if (plan.action === "reject") {
      assert.equal(plan.reason, "no_assigned_advisor");
    }
  });

  it("SCR-03 ปฏิเสธเมื่อมี counseling เปิดอยู่", () => {
    const plan = planStudentCounselingRequest({
      assignedAdvisorId: "adv-1",
      hasActiveCounselingReferral: true,
      activeStatus: ReferralStatus.ACCEPTED,
      note: null,
    });
    assert.equal(plan.action, "reject");
    if (plan.action === "reject") {
      assert.equal(plan.reason, "active_counseling_referral");
      assert.match(plan.message, /กำลังดูแล/);
    }
  });
});

describe("findStudentConsultationConflict", () => {
  function database(
    advisor: { id: string; status: ConsultationRequestStatus; topic?: string } | null,
    specialist: { id: string; status: ReferralStatus } | null
  ) {
    const openRequest = ({ where }: { where: { studentId: string; status: { in: string[] } } }) => {
      assert.equal(where.studentId, "student");
      assert.deepEqual(where.status.in, ["PENDING", "ACCEPTED", "SCHEDULED"]);
      return advisor;
    };
    return {
      consultationRequest: {
        findFirst: async (args: Parameters<typeof openRequest>[0]) => openRequest(args),
        findMany: async (args: Parameters<typeof openRequest>[0]) => [openRequest(args)].filter(Boolean),
      },
      caseReferral: { findFirst: async ({ where }: { where: { studentId: string; target: ReferralTarget; status: { in: string[] } } }) => {
        assert.equal(where.studentId, "student");
        assert.equal(where.target, ReferralTarget.COUNSELING_CENTER);
        assert.deepEqual(where.status.in, ["PENDING", "ACCEPTED"]);
        return specialist;
      } },
    } as unknown as Parameters<typeof findStudentConsultationConflict>[0];
  }

  it("บล็อกผู้เชี่ยวชาญเมื่อคำขออาจารย์ยังรอรับ", async () => {
    const conflict = await findStudentConsultationConflict(
      database({ id: "advisor-case", status: "PENDING" }, null), "student", "specialist"
    );
    assert.equal(conflict?.code, "ACTIVE_CONSULTATION");
    assert.equal(conflict?.openStatus, "PENDING");
    assert.match(conflict?.message ?? "", /อาจารย์ที่ปรึกษา/);
  });

  it("นัดที่อาจารย์เป็นคนเริ่มไม่กั้นการขอพบผู้เชี่ยวชาญ", async () => {
    const booked = database({ id: "visit", status: "SCHEDULED", topic: ADVISOR_APPOINTMENT_TOPIC }, null);
    assert.equal(await findStudentConsultationConflict(booked, "student", "specialist"), null);
    assert.equal((await findStudentConsultationConflict(booked, "student", "advisor"))?.code, "ACTIVE_CONSULTATION");
  });

  it("บล็อกอาจารย์เมื่อเคสผู้เชี่ยวชาญยังเปิดอยู่", async () => {
    const conflict = await findStudentConsultationConflict(
      database(null, { id: "specialist-case", status: "ACCEPTED" }), "student", "advisor"
    );
    assert.equal(conflict?.code, "ACTIVE_COUNSELING_REFERRAL");
    assert.equal(conflict?.openStatus, "ACCEPTED");
  });

  it("เปิดให้ส่งได้เมื่อทั้งสองช่องทางไม่มีเคสค้าง", async () => {
    assert.equal(await findStudentConsultationConflict(database(null, null), "student", "advisor"), null);
    assert.equal(await findStudentConsultationConflict(database(null, null), "student", "specialist"), null);
  });
});
