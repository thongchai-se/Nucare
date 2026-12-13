import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
    advisor: { id: string; status: ConsultationRequestStatus } | null,
    specialist: { id: string; status: ReferralStatus } | null
  ) {
    return {
      consultationRequest: { findFirst: async ({ where }: { where: { studentId: string; status: { in: string[] } } }) => {
        assert.equal(where.studentId, "student");
        assert.deepEqual(where.status.in, ["PENDING", "ACCEPTED", "SCHEDULED", "CANCEL_REQUESTED"]);
        return advisor;
      } },
      caseReferral: { findFirst: async ({ where }: { where: { studentId: string; target: ReferralTarget; status: { in: string[] } } }) => {
        assert.equal(where.studentId, "student");
        assert.equal(where.target, ReferralTarget.COUNSELING_CENTER);
        assert.deepEqual(where.status.in, ["PENDING", "ACCEPTED"]);
        return specialist;
      } },
    } as unknown as Parameters<typeof findStudentConsultationConflict>[0];
  }

  it("บล็อกผู้เชี่ยวชาญเมื่อคำขออาจารย์ยังรอยืนยันยกเลิก", async () => {
    const conflict = await findStudentConsultationConflict(
      database({ id: "advisor-case", status: "CANCEL_REQUESTED" }, null), "student", "specialist"
    );
    assert.equal(conflict?.code, "ACTIVE_CONSULTATION");
    assert.equal(conflict?.openStatus, "CANCEL_REQUESTED");
    assert.match(conflict?.message ?? "", /อาจารย์ที่ปรึกษา/);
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
