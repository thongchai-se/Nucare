import { Role } from "@prisma/client";
import { Router } from "express";
import {
  getExecutiveDashboard,
  getExecutiveHomeSummary,
  getExecutivePeriodReport,
  getExecutiveReferralDetail,
  getExecutiveScreeningComparison,
  getExecutiveScreeningOverview,
  getExecutiveStudentDetail,
  getReportPeriodOptions,
  listExecutiveReferrals,
  listExecutiveStudents,
} from "../controllers/executive.controller";
import { exportExecutiveAssessmentAnswers, getExecutiveAssessmentHistory } from "../controllers/assessment-history.controller";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware";
import { requirePilotFeature } from "../lib/pilot-features";
import { getEvaluationResults, makeListEvaluations } from "../controllers/service-evaluation.controller";

const router = Router();

router.use(authenticateToken, authorizeRoles(Role.EXECUTIVE));

router.get("/dashboard", getExecutiveDashboard);
router.get("/home-summary", getExecutiveHomeSummary);
router.get("/period-report", getExecutivePeriodReport);
router.get("/period-report/options", getReportPeriodOptions);
router.get("/screening-overview", getExecutiveScreeningOverview);
router.get("/screening-comparison", getExecutiveScreeningComparison);
router.get("/service-evaluations", makeListEvaluations(false));
router.get("/service-evaluations/:id/results", getEvaluationResults);
router.use(["/referrals", "/students"], requirePilotFeature("executiveDetailsEnabled"));
router.get("/referrals", listExecutiveReferrals);
router.post("/referrals", listExecutiveReferrals);
router.get("/referrals/:referralId", getExecutiveReferralDetail);
router.get("/students", listExecutiveStudents);
router.post("/students", listExecutiveStudents);
router.get("/students/:studentUserId/assessment-history", getExecutiveAssessmentHistory);
router.get("/students/:studentUserId/assessment-history/export", exportExecutiveAssessmentAnswers);
// ผู้บริหารไม่เห็นคำตอบดิบที่เก็บไว้: ไม่มี route /assessment-history/:responseId/answers
router.get("/students/:studentUserId", getExecutiveStudentDetail);

export default router;
