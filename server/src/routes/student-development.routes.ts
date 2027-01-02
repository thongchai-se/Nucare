import { makeCarePlanHandlers } from "../controllers/care-plan.controller";
import { ReferralTarget, Role, StaffConsultationSide } from "@prisma/client";
import { Router } from "express";
import { createStaffIntake } from "../controllers/case-intake.controller";
import {
  getStudentMeetings, postCancelStudentMeeting, postStudentMeeting,
} from "../controllers/student-meeting.controller";
import { getCareMonitorCase, listCareMonitor } from "../controllers/care-monitor.controller";
import { makeStaffConsultationHandlers } from "../controllers/staff-consultation.controller";
import { listCareStudents, sendCareAdvisorReminder } from "../controllers/student-care.controller";
import {
  claimStudentDevelopmentReferral,
  createStudentDevelopmentReminder,
  getStudentDevelopmentDashboard,
  updateStudentDevelopmentReferralStatus,
} from "../controllers/student-development.controller";
import {
  makeAcknowledgeScreeningReview,
  makeCreateReferralFromScreening,
  makeGetScreeningReviewDetail,
  makeListScreeningReviews,
  makeRecordScreeningFollowUp,
} from "../controllers/screening-review.controller";
import {
  createSiteMedia,
  deleteSiteMedia,
  listManagedSiteMedia,
  reorderSiteMedia,
  updateSiteMedia,
} from "../controllers/site-media.controller";
import {
  createAdminSurvey,
  deleteAdminSurvey,
  duplicateAdminSurvey,
  getAdminSurvey,
  listAdminSurveyOverview,
  getAdminRetainedSurveyAnswers,
  exportAdminSurveyResponses,
  listAdminSurveyResponses,
  listAdminSurveyVersions,
  listAdminSurveys,
  previewAdminSurvey,
  publishAdminSurveyVersion,
  updateAdminSurvey,
} from "../controllers/survey.controller";
import {
  cancelAdminSurveyWave,
  closeAdminSurveyWave,
  createAdminSurveyWave,
  listAdminSurveyWaveAssignments,
  listAdminSurveyWaveResponses,
  listAdminSurveyWaves,
  openAdminSurveyWave,
  previewAdminSurveyEligibility,
} from "../controllers/survey-wave.controller";
import { getAdminAnnouncements, patchAdminAnnouncement } from "../controllers/site-announcements.controller";
import { activityPhotosRouter } from "./activity-photos.routes";
import { getOverdueWork, getStudentDevelopmentCareOverview } from "../controllers/care-overview.controller";
import { getGroupProtocol, updateGroupProtocol } from "../controllers/group-protocol.controller";
import { deleteSurveyLink, getSurveyLinks, putSurveyLink } from "../controllers/survey-link.controller";
import { makeCreateCaseFollowUp, makeListCaseFollowUps } from "../controllers/case-follow-up.controller";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware";
import {
  changeEvaluationStatus, createEvaluation, editEvaluation, getEvaluationResults, makeListEvaluations,
} from "../controllers/service-evaluation.controller";

const router = Router();

router.use(authenticateToken, authorizeRoles(Role.STUDENT_DEVELOPMENT));

router.get("/dashboard", getStudentDevelopmentDashboard);
router.get("/care-overview", getStudentDevelopmentCareOverview);
router.get("/overdue-work", getOverdueWork);
router.get("/group-protocol", getGroupProtocol);
router.put("/group-protocol", updateGroupProtocol);
router.get("/survey-links", getSurveyLinks);
router.post("/survey-links", putSurveyLink);
router.put("/survey-links/:linkId", putSurveyLink);
router.delete("/survey-links/:linkId", deleteSurveyLink);
router.get("/care-students", listCareStudents);
router.post("/care-students/:studentId/advisor-reminder", sendCareAdvisorReminder);
router.get("/care-monitor", listCareMonitor);
router.get("/care-monitor/:referralId", getCareMonitorCase);
router.post("/case-intakes", createStaffIntake);
router.get("/meetings", getStudentMeetings);
router.post("/meetings", postStudentMeeting);
router.post("/meetings/:meetingId/cancel", postCancelStudentMeeting);

/** เรื่องที่คุยกับอาจารย์โดยตรง */
const consultations = makeStaffConsultationHandlers(StaffConsultationSide.STUDENT_DEVELOPMENT);
router.get("/staff-consultations", consultations.list);
router.get("/staff-consultations/summary", consultations.summary);
router.get("/staff-consultations/teachers", consultations.teachers);
router.get("/staff-consultations/:consultationId", consultations.read);
router.post("/staff-consultations", consultations.create);
router.post("/staff-consultations/:consultationId/messages", consultations.reply);
router.post("/staff-consultations/:consultationId/close", consultations.close);

router.post("/screening-reminders", createStudentDevelopmentReminder);
router.get("/service-evaluations", makeListEvaluations(true));
router.post("/service-evaluations", createEvaluation);
router.patch("/service-evaluations/:id", editEvaluation);
router.patch("/service-evaluations/:id/status", changeEvaluationStatus);
router.get("/service-evaluations/:id/results", getEvaluationResults);
router.get("/referrals/:referralId/follow-ups", makeListCaseFollowUps(ReferralTarget.STUDENT_DEVELOPMENT));
router.post("/referrals/:referralId/follow-ups", makeCreateCaseFollowUp(ReferralTarget.STUDENT_DEVELOPMENT));
const carePlan = makeCarePlanHandlers(ReferralTarget.STUDENT_DEVELOPMENT);
router.get("/referrals/:referralId/care-plan", carePlan.read);
router.put("/referrals/:referralId/care-plan", carePlan.save);
router.patch("/referrals/:referralId/care-plan/steps/:stepId", carePlan.updateStep);
router.patch("/referrals/:referralId/status", updateStudentDevelopmentReferralStatus);
router.post("/referrals/:referralId/claim", claimStudentDevelopmentReferral);

/** คิวทบทวนผลคัดกรอง MEDIUM/HIGH — ส่งต่อได้เฉพาะเมื่อเจ้าหน้าที่กดเอง ไม่สร้างอัตโนมัติ */
router.get("/screening-reviews", makeListScreeningReviews("staff"));
router.get("/screening-reviews/:responseId", makeGetScreeningReviewDetail("staff"));
router.post("/screening-reviews/:responseId/acknowledge", makeAcknowledgeScreeningReview("staff"));
router.post("/screening-reviews/:responseId/follow-up", makeRecordScreeningFollowUp("staff"));
router.post("/screening-reviews/:responseId/referrals", makeCreateReferralFromScreening("staff"));

/** จัดการแบบสอบถาม รอบ และผลตอบของคณะ */
router.get("/surveys", listAdminSurveys);
router.post("/surveys", createAdminSurvey);
router.get("/surveys/overview", listAdminSurveyOverview);
router.get("/surveys/:id", getAdminSurvey);
router.put("/surveys/:id", updateAdminSurvey);
router.delete("/surveys/:id", deleteAdminSurvey);
router.get("/surveys/:id/versions", listAdminSurveyVersions);
router.post("/surveys/:id/publish-version", publishAdminSurveyVersion);
router.post("/surveys/:id/duplicate", duplicateAdminSurvey);
router.get("/surveys/:id/preview", previewAdminSurvey);
router.get("/surveys/:id/responses", listAdminSurveyResponses);
router.get("/surveys/:id/responses/:responseId/answers", getAdminRetainedSurveyAnswers);
router.get("/surveys/:id/responses/export", exportAdminSurveyResponses);
router.get("/surveys/:id/waves", listAdminSurveyWaves);
router.post("/surveys/:id/waves", createAdminSurveyWave);
router.post("/surveys/:id/waves/:waveId/open", openAdminSurveyWave);
router.post("/surveys/:id/waves/:waveId/close", closeAdminSurveyWave);
router.post("/surveys/:id/waves/:waveId/cancel", cancelAdminSurveyWave);
router.get("/surveys/:id/waves/:waveId/assignments", listAdminSurveyWaveAssignments);
router.get("/surveys/:id/waves/:waveId/responses", listAdminSurveyWaveResponses);
router.post("/surveys/:id/eligibility-preview", previewAdminSurveyEligibility);

router.get("/announcements", getAdminAnnouncements);
router.patch("/announcements", patchAdminAnnouncement);

/** จัดการสื่อประชาสัมพันธ์ทั้งหน้าเว็บและหน้านิสิต */
router.use("/site-media/:id/photos", activityPhotosRouter(true));
router.get("/site-media", listManagedSiteMedia);
router.post("/site-media", createSiteMedia);
router.put("/site-media/reorder", reorderSiteMedia);
router.put("/site-media/:id", updateSiteMedia);
router.delete("/site-media/:id", deleteSiteMedia);

export default router;
