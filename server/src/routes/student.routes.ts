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
  submitStudentSurveyResponse,
} from "../controllers/survey.controller";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware";
import { requirePilotFeature } from "../lib/pilot-features";
import { openConsultationRoutes } from "./open-consultation.routes";
import {
  assessmentSubmitRateLimit,
  consultationRequestRateLimit,
  studentChatRateLimit,
  surveySubmitRateLimit,
} from "../middleware/rate-limit.middleware";

const router = Router();

router.use(authenticateToken, authorizeRoles(Role.STUDENT));

router.use("/consultation-room", openConsultationRoutes("STUDENT"));
router.get("/dashboard", getStudentDashboard);
router.get("/consultation-teachers", listConsultationTeachers);
router.get("/consultation-requests", listConsultationRequests);
router.get("/surveys/active", getActiveStudentSurvey);
router.use("/chat", requirePilotFeature("studentAiChatEnabled"));
router.get("/chat/personas", listStudentChatPersonas);
router.get("/chat/memory", getStudentChatMemoryGreeting);
router.post("/chat", studentChatRateLimit, postStudentChatMessage);
router.post("/assessments", assessmentSubmitRateLimit, submitAssessment);
router.post("/surveys/:id/responses", surveySubmitRateLimit, submitStudentSurveyResponse);
router.post("/consultation-requests", consultationRequestRateLimit, createConsultationRequest);
router.post(
  "/counseling-requests",
  consultationRequestRateLimit,
  createStudentCounselingRequest
);
router.post("/counseling-requests/:referralId/cancel", consultationRequestRateLimit, cancelStudentCounselingRequest);
router.post(
  "/consultation-requests/:requestId/cancel",
  consultationRequestRateLimit,
  cancelConsultationRequest
);
router.post("/mental-health-appointments/:appointmentId/cancel", consultationRequestRateLimit, cancelStudentMentalHealthAppointment);
router.patch("/contacts", consultationRequestRateLimit, updateStudentContacts);

export default router;
