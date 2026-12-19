import { OpenConsultationAuthor, Prisma, ReferralTarget } from "@prisma/client";
import { displayAccountImage } from "./account-profile-storage";
import { retainedAnswerSelect, serializeRetainedSurveyAnswers } from "./survey-answer-retention";
import { buildStudentFacingSurveyResult, readSurveyResultLabel } from "./survey-scoring";
import {
  SELECTED_SPECIALIST_REQUEST_LABEL, STUDENT_COUNSELING_NOTE_PREFIX, STUDENT_COUNSELING_SOURCE,
} from "./student-counseling-request";

/** เลือกเฉพาะข้อมูลที่เจ้าของบัญชีเข้าถึงได้และข้อความที่ส่งด้วยตนเอง */
export function studentExportSelect(studentId: string, now: Date) {
  return {
    name: true, studentId: true, email: true, studyYear: true, section: true, phone: true,
    guardianPhone: true, image: true, createdAt: true, updatedAt: true,
    surveyResponses: {
      orderBy: { submittedAt: "asc" },
      select: {
        id: true, surveyId: true, waveId: true, submittedAt: true, totalScore: true, maxScore: true,
        riskLevel: true, scoringSnapshot: true, survey: { select: { title: true } },
        version: { select: { title: true } }, answers: { select: retainedAnswerSelect },
      },
    },
    studentAssessments: {
      orderBy: { assessedAt: "asc" },
      select: { instrument: true, assessedAt: true, answers: {
        select: { questionCode: true, questionText: true, answerValue: true },
      } },
    },
    mentalHealthAppointmentsAsStudent: {
      orderBy: { scheduledAt: "asc" },
      select: { id: true, scheduledAt: true, status: true },
    },
    studentConsultationRequests: {
      orderBy: { createdAt: "asc" },
      select: { id: true, topic: true, note: true, preferredChannel: true, status: true, createdAt: true },
    },
    studentReferrals: {
      where: {
        target: ReferralTarget.COUNSELING_CENTER,
        // คำขอแบบเลือกผู้เชี่ยวชาญรุ่นเดิมไม่มี sourceType และ FK อาจถูกล้างแล้ว
        OR: [
          { sourceType: STUDENT_COUNSELING_SOURCE },
          { advisorId: null, reason: SELECTED_SPECIALIST_REQUEST_LABEL },
        ],
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true, studentRequestNote: true, studentRequestChannel: true, status: true, createdAt: true,
        sourceType: true, reason: true,
      },
    },
    ephemeralChatMessagesSent: {
      where: { session: { studentId } },
      orderBy: { createdAt: "asc" },
      select: { sessionId: true, body: true, createdAt: true },
    },
    openConsultationAsStudent: {
      select: { id: true, mode: true, createdAt: true, expiresAt: true, messages: {
        where: { author: OpenConsultationAuthor.STUDENT, room: { expiresAt: { gt: now } } },
        orderBy: { sequence: "asc" },
        select: { body: true, createdAt: true },
      } },
    },
    studentChatMemories: {
      orderBy: { updatedAt: "asc" },
      select: { personaId: true, summary: true, lastTopic: true, turnCount: true, createdAt: true, updatedAt: true },
    },
    healthDataConsents: { orderBy: { createdAt: "asc" }, select: { version: true, granted: true, createdAt: true } },
    consentRecords: { orderBy: { createdAt: "asc" }, select: { status: true, analytics: true, policyVersion: true, createdAt: true } },
    erasureRequests: { orderBy: { createdAt: "asc" }, select: { status: true, reason: true, reviewReason: true, createdAt: true, reviewedAt: true } },
  } satisfies Prisma.UserSelect;
}

type ExportRow = Prisma.UserGetPayload<{ select: ReturnType<typeof studentExportSelect> }>;

/** ใช้ตัวแปลงผลแบบประเมินเดียวกับหน้านิสิตโดยไม่ส่งกฎคะแนนหรือรหัสความเสี่ยงดิบ */
export function serializeStudentDataExport(row: ExportRow, userId: string, exportedAt: Date) {
  return {
    exportedAt,
    profile: {
      name: row.name, studentId: row.studentId, email: row.email, studyYear: row.studyYear,
      section: row.section, phone: row.phone, guardianPhone: row.guardianPhone,
      image: displayAccountImage(userId, row.image), createdAt: row.createdAt, updatedAt: row.updatedAt,
    },
    surveyResponses: row.surveyResponses.map((item) => {
      const title = item.version?.title ?? item.survey.title;
      return {
        surveyId: item.surveyId, waveId: item.waveId, title,
        ...buildStudentFacingSurveyResult({
          id: item.id, submittedAt: item.submittedAt, surveyTitle: title, totalScore: item.totalScore,
          maxScore: item.maxScore, riskLevel: item.riskLevel, resultLabel: readSurveyResultLabel(item.scoringSnapshot),
        }),
        answers: serializeRetainedSurveyAnswers(item.answers),
      };
    }),
    assessments: row.studentAssessments,
    consultationRequests: row.studentConsultationRequests,
    mentalHealthAppointments: row.mentalHealthAppointmentsAsStudent,
    counselingRequests: row.studentReferrals.map(({ sourceType, reason, studentRequestNote, ...request }) => ({
      ...request,
      // คำขอแบบเดิมเก็บข้อความที่นิสิตกรอกต่อท้ายป้ายใน reason
      studentRequestNote: studentRequestNote ?? (
        sourceType === STUDENT_COUNSELING_SOURCE && reason.startsWith(STUDENT_COUNSELING_NOTE_PREFIX)
          ? reason.slice(STUDENT_COUNSELING_NOTE_PREFIX.length)
          : null
      ),
    })),
    openConsultationRequest: row.openConsultationAsStudent && row.openConsultationAsStudent.expiresAt > exportedAt
      ? {
          id: row.openConsultationAsStudent.id,
          mode: row.openConsultationAsStudent.mode,
          createdAt: row.openConsultationAsStudent.createdAt,
          expiresAt: row.openConsultationAsStudent.expiresAt,
        }
      : null,
    chatHistory: {
      consultationMessages: row.ephemeralChatMessagesSent,
      openConsultationMessages: row.openConsultationAsStudent && row.openConsultationAsStudent.expiresAt > exportedAt
        ? row.openConsultationAsStudent.messages
        : [],
      aiLegacySummaries: row.studentChatMemories,
    },
    consents: { healthData: row.healthDataConsents, cookies: row.consentRecords },
    erasureRequests: row.erasureRequests,
  };
}
