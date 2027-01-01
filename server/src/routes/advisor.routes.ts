import { Role, StaffConsultationSide } from "@prisma/client";
import { Router } from "express";
import {
  createAppointment,
  createCareRecord,
  createObservationRecord,
  createReferral,
  getStudentHistory,
  listAdvisorConsultationRequests,
  listAdvisorReferrals,
  listAdvisorStudents,
  listObservationRecords,
  searchObservationStudents,
  updateAdvisorConsultationRequest,
} from "../controllers/advisor.controller";
import {
  closeLearningIssue, createLearningIssue, createLearningSteps, deleteLearningStep, getLearningIssues, patchLearningStep, putLearningInstructor,
  searchLearningIssueStudents, searchLearningTeachers,
} from "../controllers/learning-issues.controller";
import { getAdvisorAssessmentHistory } from "../controllers/assessment-history.controller";
import {
  makeAcknowledgeScreeningReview,
  makeCreateReferralFromScreening,
  makeGetScreeningReviewDetail,
  makeListScreeningReviews,
  makeRecordScreeningFollowUp,
} from "../controllers/screening-review.controller";
import { makeStaffConsultationHandlers } from "../controllers/staff-consultation.controller";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware";

const router = Router();

router.use(
  authenticateToken,
  authorizeRoles(Role.ADVISOR)
);

/** คิวทบทวนผลคัดกรอง — เฉพาะนิสิตในความดูแลของที่ปรึกษา */
router.get("/screening-reviews", makeListScreeningReviews("advisor"));
router.get("/screening-reviews/:responseId", makeGetScreeningReviewDetail("advisor"));
router.post("/screening-reviews/:responseId/acknowledge", makeAcknowledgeScreeningReview("advisor"));
router.post("/screening-reviews/:responseId/follow-up", makeRecordScreeningFollowUp("advisor"));
router.post(
  "/screening-reviews/:responseId/referrals",
  makeCreateReferralFromScreening("advisor")
);

router.get("/students", listAdvisorStudents);
router.get("/referrals", listAdvisorReferrals);
router.get("/consultation-requests", listAdvisorConsultationRequests);
router.patch("/consultation-requests/:requestId", updateAdvisorConsultationRequest);
router.post("/consultation-requests/:requestId/referrals", createReferral);
router.get("/students/:studentUserId/history", getStudentHistory);
router.get("/students/:studentUserId/assessment-history", getAdvisorAssessmentHistory);
router.post("/students/:studentUserId/care-records", createCareRecord);
router.post("/students/:studentUserId/appointments", createAppointment);
router.post("/students/:studentUserId/referrals", createReferral);
router.get("/observation-students", searchObservationStudents);
router.get("/observation-records", listObservationRecords);
router.post("/observation-records", createObservationRecord);

/** เรื่องที่คุยกับงานพัฒนานักศึกษาโดยตรง ถามเรื่องนักศึกษาคนใดก็ได้ แต่เห็นเฉพาะเรื่องของตน */
const consultations = makeStaffConsultationHandlers(StaffConsultationSide.TEACHER);
router.get("/staff-consultations", consultations.list);
router.get("/staff-consultations/summary", consultations.summary);
router.get("/staff-consultations/:consultationId", consultations.read);
router.post("/staff-consultations", consultations.create);
router.post("/staff-consultations/:consultationId/messages", consultations.reply);
router.post("/staff-consultations/:consultationId/close", consultations.close);

/** ปัญหาการเรียนและการฝึก: แจ้งได้ทุกคน วางแผนและปิดเรื่องได้เฉพาะที่ปรึกษาหรือผู้แจ้ง */
router.get("/learning-issues", getLearningIssues);
router.get("/learning-issues/students", searchLearningIssueStudents);
router.get("/learning-issues/teachers", searchLearningTeachers);
router.put("/learning-issues/:issueId/instructor", putLearningInstructor);
router.post("/learning-issues", createLearningIssue);
router.post("/learning-issues/:issueId/steps", createLearningSteps);
router.patch("/learning-issues/:issueId/steps/:stepId", patchLearningStep);
router.delete("/learning-issues/:issueId/steps/:stepId", deleteLearningStep);
router.post("/learning-issues/:issueId/resolve", closeLearningIssue);

export default router;
