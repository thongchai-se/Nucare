import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { loadScreeningFollowUps } from "./screening-follow-up";

const submittedAt = new Date("2026-12-10T00:00:00Z");
const after = new Date("2026-12-11T00:00:00Z");
const review = (id: string, studentId = id, hasHelpRequest = false) => ({ id, studentId, submittedAt, hasHelpRequest });

describe("load screening follow-ups", () => {
  it("SF-10 รวมหลักฐานรายผล นับการรับทราบเฉพาะที่ปรึกษาปัจจุบัน", async (t) => {
    let alertWhere: any;
    useFakePrisma(t, {
      careRecord: { groupBy: async () => [{ studentId: "care", _max: { createdAt: after } }] },
      caseReferral: { findMany: async () => [{
        studentId: "referred", target: "COUNSELING_CENTER", status: "ACCEPTED", createdAt: after, sourceType: null, sourceId: null,
        advisorId: "a", acceptedByUserId: "mh", specializedCareRecords: [], mentalHealthAppointments: [], followUps: [],
      }] },
      alert: { findMany: async (args) => { alertWhere = args.where; return [
        { sourceId: "noted", status: "CLOSED", resolutionNote: "บันทึกแล้ว", recipientUserId: "x", acknowledgedAt: null },
        { sourceId: "acked", status: "ACKNOWLEDGED", resolutionNote: null, recipientUserId: "advisor", acknowledgedAt: after },
        { sourceId: "stranger", status: "ACKNOWLEDGED", resolutionNote: null, recipientUserId: "other", acknowledgedAt: after },
      ]; } },
      auditLog: { findMany: async () => [{ entityId: "logged", actorUserId: "advisor" }] },
      studentAdvisorAssignment: { findMany: async () => ["acked", "logged", "stranger"].map((studentId) => ({ studentId, advisorId: "advisor" })) },
    });
    const states = await loadScreeningFollowUps(
      ["care", "referred", "noted", "acked", "logged", "stranger"].map((id) => review(id)), "ack", "SurveyResponse",
    );
    assert.deepEqual(Object.fromEntries(states), {
      care: "FOLLOWED_UP", referred: "FOLLOWED_UP", noted: "FOLLOWED_UP",
      acked: "ACKNOWLEDGED", logged: "ACKNOWLEDGED", stranger: "WAITING",
    });
    assert.deepEqual(alertWhere.sourceType, { in: ["SurveyResponse"] });
  });

  it("SF-11 คำขอความช่วยเหลือไม่นับเคสที่นักศึกษาขอเอง", async (t) => {
    let alertWhere: any;
    useFakePrisma(t, {
      careRecord: { groupBy: async () => [] },
      caseReferral: { findMany: async () => [{
        studentId: "s", target: "COUNSELING_CENTER", status: "ACCEPTED", createdAt: after, sourceType: "StudentCounselingRequest", sourceId: null,
        advisorId: null, acceptedByUserId: "mh", specializedCareRecords: [], mentalHealthAppointments: [], followUps: [],
      }] },
      alert: { findMany: async (args) => { alertWhere = args.where; return []; } },
      auditLog: { findMany: async () => [] },
      studentAdvisorAssignment: { findMany: async () => [] },
    });
    assert.equal((await loadScreeningFollowUps([review("help", "s", true)], "ack", "SurveyResponse")).get("help"), "WAITING");
    assert.equal((await loadScreeningFollowUps([review("plain", "s")], "ack", "SurveyResponse")).get("plain"), "FOLLOWED_UP");
    await loadScreeningFollowUps([review("help", "s", true)], "ack", "SurveyResponse");
    assert.deepEqual(alertWhere.sourceType, { in: ["SurveyResponse", "SurveyHelpRequest"] });
  });
});
