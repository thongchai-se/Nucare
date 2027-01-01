import { makeCarePlanHandlers } from "../controllers/care-plan.controller";
import { ReferralTarget, Role } from "@prisma/client";
import { Router } from "express";
import {
  cancelMentalHealthAppointment,
  clearScheduledMentalHealthAppointments,
  createMentalHealthAppointment,
  createSpecializedCareRecord,
  getMentalHealthDashboard,
  rescheduleMentalHealthAppointment,
  getMentalHealthReferralHistoryDetail,
  getMentalHealthStudentHistoryDetail,
  updateEmergencyCaseStatus,
  updateMentalHealthAppointmentStatus,
  updateReferralStatus,
} from "../controllers/mental-health.controller";
import { getMentalHealthAssessmentHistory } from "../controllers/assessment-history.controller";
import { createSpecialistIntake, searchIntakeStudents } from "../controllers/case-intake.controller";
import { takeOverCounselingCase } from "../controllers/case-takeover.controller";
import { recordHospitalOutcome, referCounselingCaseToHospital } from "../controllers/hospital-referral.controller";
import { makeRecordScreeningFollowUp } from "../controllers/screening-review.controller";
import { makeCreateCaseFollowUp, makeListCaseFollowUps } from "../controllers/case-follow-up.controller";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware";
import { consultationRequestRateLimit } from "../middleware/rate-limit.middleware";
import { openConsultationRoutes } from "./open-consultation.routes";

const router = Router();

router.use(authenticateToken, authorizeRoles(Role.MENTAL_HEALTH));

router.use("/consultation-room", openConsultationRoutes("SPECIALIST"));
router.get("/dashboard", getMentalHealthDashboard);
router.get("/students/:studentUserId/history", getMentalHealthStudentHistoryDetail);
router.get("/students/:studentUserId/assessment-history", getMentalHealthAssessmentHistory);
router.get("/referrals/:referralId/history", getMentalHealthReferralHistoryDetail);
router.get("/referrals/:referralId/follow-ups", makeListCaseFollowUps(ReferralTarget.COUNSELING_CENTER));
router.post("/referrals/:referralId/follow-ups", makeCreateCaseFollowUp(ReferralTarget.COUNSELING_CENTER));
const carePlan = makeCarePlanHandlers(ReferralTarget.COUNSELING_CENTER);
router.get("/referrals/:referralId/care-plan", carePlan.read);
router.put("/referrals/:referralId/care-plan", carePlan.save);
router.patch("/referrals/:referralId/care-plan/steps/:stepId", carePlan.updateStep);
router.patch("/referrals/:referralId/status", updateReferralStatus);
router.post("/referrals/:referralId/hospital-referral", referCounselingCaseToHospital);
router.patch("/referrals/:referralId/hospital-outcome", recordHospitalOutcome);
router.post("/referrals/:referralId/take-over", takeOverCounselingCase);
router.patch("/emergency-cases/:caseId/status", updateEmergencyCaseStatus);
router.get("/intake-students", searchIntakeStudents);
router.post("/case-intakes", createSpecialistIntake);
router.post("/screening-reviews/:responseId/follow-up", makeRecordScreeningFollowUp("specialist"));
router.post("/care-records", createSpecializedCareRecord);
router.post("/appointments", consultationRequestRateLimit, createMentalHealthAppointment);
router.patch("/appointments/:appointmentId/schedule", consultationRequestRateLimit, rescheduleMentalHealthAppointment);
router.patch("/appointments/:appointmentId/cancel", consultationRequestRateLimit, cancelMentalHealthAppointment);
router.patch(
  "/appointments/:appointmentId/status",
  consultationRequestRateLimit,
  updateMentalHealthAppointmentStatus
);
router.post("/appointments/clear-scheduled", consultationRequestRateLimit, clearScheduledMentalHealthAppointments);

export default router;
