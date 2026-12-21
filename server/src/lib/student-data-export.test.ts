import assert from "node:assert/strict";
import { test } from "node:test";
import { ReferralStatus, RiskLevel } from "@prisma/client";
import { serializeStudentDataExport, studentExportSelect } from "./student-data-export";

test("queries scope both consultation modes to the student's own messages and omit staff data", () => {
  const now = new Date("2026-12-13T00:00:00Z");
  const select = studentExportSelect("student-fixture", now);
  assert.deepEqual(select.ephemeralChatMessagesSent.where, { session: { studentId: "student-fixture" } });
  assert.deepEqual(select.openConsultationAsStudent.select.messages.where, { author: "STUDENT", room: { expiresAt: { gt: now } } });
  assert.ok(!("password" in select));
  assert.ok(!("advisorNote" in select.studentConsultationRequests.select));
  assert.deepEqual(select.studentReferrals.where, {
    target: "COUNSELING_CENTER",
    OR: [
      { sourceType: "StudentCounselingRequest" },
      { advisorId: null, reason: { in: ["นักศึกษาขอปรึกษาผู้เชี่ยวชาญ", "นิสิตขอปรึกษาผู้เชี่ยวชาญ"] } },
    ],
  });
  assert.ok(!("staffNote" in select.studentReferrals.select));
  assert.ok(!("score" in select.studentAssessments.select.answers.select));
  assert.ok(!("anonymousId" in select.consentRecords.select));
  assert.ok(!("studentCareRecords" in select));
});

test("export serializes visible survey totals and retained answers while excluding staff scoring data", () => {
  const now = new Date("2026-12-13T00:00:00Z");
  const exported = serializeStudentDataExport({
    name: "Fixture", email: "student@example.invalid", studentId: "synthetic", studyYear: 1, section: null,
    phone: null, guardianPhone: null, image: null, createdAt: now, updatedAt: now,
    surveyResponses: [{
      id: "response", surveyId: "survey", waveId: "wave", submittedAt: now, totalScore: 1, maxScore: 4,
      riskLevel: RiskLevel.NORMAL, scoringSnapshot: { hiddenNumber: 789, weights: [5, 20] },
      survey: { title: "Fixture survey" }, version: { title: "Original title" },
      answers: [
        { questionId: "q1", value: "a", reviewSnapshot: { prompt: "Question", order: 1, labels: ["Answer"], audience: "CARE_TEAM" } },
        { questionId: "q2", value: "invalid legacy answer", reviewSnapshot: null },
      ],
    }],
    studentAssessments: [],
    mentalHealthAppointmentsAsStudent: [{ id: "specialist", scheduledAt: now, status: "AWAITING_OUTCOME" }],
    studentConsultationRequests: [{
      id: "advisor-request", topic: "Advisor", note: "My advisor note", preferredChannel: "IN_PERSON",
      status: "AWAITING_OUTCOME", createdAt: now,
    }],
    studentReferrals: [
      { id: "selected", sourceType: null, reason: "นักศึกษาขอปรึกษาผู้เชี่ยวชาญ", studentRequestNote: "My specialist note",
        studentRequestChannel: "IN_PERSON", status: ReferralStatus.PENDING, createdAt: now },
      { id: "legacy", sourceType: "StudentCounselingRequest", reason: "นิสิตขอนัดผู้เชี่ยวชาญสุขภาพจิต: My legacy note",
        studentRequestNote: null, studentRequestChannel: null, status: ReferralStatus.CLOSED, createdAt: now },
    ],
    ephemeralChatMessagesSent: [{ sessionId: "advisor-chat", body: "My advisor message", createdAt: now }],
    openConsultationAsStudent: {
      id: "room", mode: "ANONYMOUS", createdAt: now, expiresAt: new Date("2026-12-14T00:00:00Z"),
      messages: [{ body: "My open-consultation message", createdAt: now }],
    },
    studentChatMemories: [],
    healthDataConsents: [{ granted: true, version: "fixture", createdAt: now }], consentRecords: [], erasureRequests: [],
  }, "student-fixture", now);
  assert.equal(exported.surveyResponses[0].title, "Original title");
  assert.equal(exported.surveyResponses[0].totalScore, 1);
  assert.deepEqual(exported.surveyResponses[0].answers, [{ questionId: "q1", prompt: "Question", order: 1, value: ["Answer"] }]);
  assert.equal(exported.consents.healthData[0].version, "fixture");
  assert.equal(exported.mentalHealthAppointments[0].status, "AWAITING_OUTCOME");
  assert.equal(exported.consultationRequests[0].status, "AWAITING_OUTCOME");
  assert.deepEqual(exported.consultationRequests.map(({ id }) => id), ["advisor-request"]);
  assert.deepEqual(exported.counselingRequests.map(({ id, studentRequestNote }) => [id, studentRequestNote]), [
    ["selected", "My specialist note"], ["legacy", "My legacy note"],
  ]);
  assert.equal(exported.openConsultationRequest?.id, "room");
  assert.equal(exported.chatHistory.consultationMessages[0].body, "My advisor message");
  assert.equal(exported.chatHistory.openConsultationMessages[0].body, "My open-consultation message");
  assert.doesNotMatch(JSON.stringify(exported), /scoringSnapshot|riskLevel|hiddenNumber|CARE_TEAM|invalid legacy answer|sourceType|นักศึกษาขอปรึกษา/);
});
