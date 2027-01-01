import { getDevelopmentRequest, submitDevelopmentRequest, withdrawDevelopmentRequest } from "../controllers/student-development-request.controller";
import { Role } from "@prisma/client";
import { Router } from "express";
import {
  cancelConsultationRequest,
  cancelStudentCounselingRequest,
  cancelStudentMentalHealthAppointment,
  createConsultationRequest,
  createStudentCounselingRequest,
  getStudentDashboard,
  listConsultationRequests,
  listConsultationTeachers,
  submitAssessment,
  updateStudentContacts,
} from "../controllers/student.controller";
import {
  getStudentChatMemoryGreeting,
  listStudentChatPersonas,
  postStudentChatMessage,
} from "../controllers/student-chat.controller";
import {
  getActiveStudentSurvey,
  getMySurveyResults,
  startSelfAssessment,
  submitStudentSurveyResponse,
} from "../controllers/survey.controller";
import { completeMyCarePlanStep } from "../controllers/care-plan.controller";
import { completeStudentLearningStep } from "../controllers/learning-issues.controller";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware";
import { requirePilotFeature } from "../lib/pilot-features";
import { openConsultationRoutes } from "./open-consultation.routes";
import { requireHealthDataConsent } from "../lib/health-data-consent";
import {
  getHealthConsent, setHealthConsent,
} from "../controllers/student-privacy.controller";
import { getMyPrivacyRequests, submitMyPrivacyRequest } from "../controllers/privacy-request.controller";
import {
  assessmentSubmitRateLimit,
  consultationRequestRateLimit,
  privacyRequestRateLimit,
  studentChatRateLimit,
  surveySubmitRateLimit,
} from "../middleware/rate-limit.middleware";

const router = Router();

router.use(authenticateToken, authorizeRoles(Role.STUDENT));

router.get("/me/health-consent", getHealthConsent);
router.put("/me/health-consent", setHealthConsent);
router.get("/me/privacy-requests", getMyPrivacyRequests);
router.post("/me/privacy-requests", privacyRequestRateLimit, submitMyPrivacyRequest);
router.use("/consultation-room", openConsultationRoutes("STUDENT"));
router.get("/dashboard", getStudentDashboard);
router.post("/care-plan-steps/:stepId/done", completeMyCarePlanStep);
router.post("/learning-plans/:issueId/steps/:stepId/done", completeStudentLearningStep);
router.get("/consultation-teachers", listConsultationTeachers);
router.get("/consultation-requests", listConsultationRequests);
router.get("/surveys/active", getActiveStudentSurvey);
router.get("/surveys/results", getMySurveyResults);
router.get("/surveys/start", requireHealthDataConsent, getActiveStudentSurvey);
router.use("/chat", requirePilotFeature("studentAiChatEnabled"), requireHealthDataConsent);
router.get("/chat/personas", listStudentChatPersonas);
router.get("/chat/memory", getStudentChatMemoryGreeting);
router.post("/chat", studentChatRateLimit, postStudentChatMessage);
router.post("/assessments", requireHealthDataConsent, assessmentSubmitRateLimit, submitAssessment);
router.post("/surveys/self-start", requireHealthDataConsent, surveySubmitRateLimit, startSelfAssessment);
router.post("/surveys/:id/responses", requireHealthDataConsent, surveySubmitRateLimit, submitStudentSurveyResponse);
router.post("/consultation-requests", requireHealthDataConsent, consultationRequestRateLimit, createConsultationRequest);
router.post(
  "/counseling-requests",
  requireHealthDataConsent,
  consultationRequestRateLimit,
  createStudentCounselingRequest
);
router.get("/development-request", getDevelopmentRequest);
router.post("/development-requests", requireHealthDataConsent, consultationRequestRateLimit, submitDevelopmentRequest);
router.post("/development-requests/:id/cancel", consultationRequestRateLimit, withdrawDevelopmentRequest);
router.post("/counseling-requests/:referralId/cancel", consultationRequestRateLimit, cancelStudentCounselingRequest);
router.post(
  "/consultation-requests/:requestId/cancel",
  consultationRequestRateLimit,
  cancelConsultationRequest
);
router.post("/mental-health-appointments/:appointmentId/cancel", consultationRequestRateLimit, cancelStudentMentalHealthAppointment);
router.patch("/contacts", consultationRequestRateLimit, updateStudentContacts);

export default router;
