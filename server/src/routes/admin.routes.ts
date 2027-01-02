import {
  getIntegrations, postTestAi, postTestEmail, postTestSso, putAiSettings, putEmailSettings, putLoginMethods, putSsoSettings,
} from "../controllers/integration-settings.controller";
import { Role } from "@prisma/client";
import { Router } from "express";
import {
  assignAdvisorStudents,
  getStudyYearPromotion,
  promoteStudentStudyYears,
  checkExistingStaffUsers,
  createUser,
  listAuditLogs,
  listAdminRoster,
  listStaffUsers,
  checkExistingStudents,
  deleteUser,
  createStudent,
  exportAdminRoster,
  getAdminRosterSummary,
  getAdminReportsSummary,
  importStaffUsers,
  listUsers,
  deleteStudent,
  importStudents,
  listStudents,
  updateUser,
  updateStudent,
} from "../controllers/admin.controller";
import { getAcademicCalendar, putAcademicCalendar } from "../controllers/academic-calendar.controller";
import { getExecutivePeriodReport, getReportPeriodOptions } from "../controllers/executive.controller";
import {
  getAdminSiteSettings,
  getAdminSystemHealth,
  patchAdminSiteSettings,
} from "../controllers/site-settings.controller";
import { importAdvisorAssignments } from "../controllers/advisor-assignment.controller";
import { decideAccessRequest, getPendingAccessRequestCount, listAccessRequests } from "../controllers/access-request.controller";
import { listConsentLogs } from "../controllers/consent-log.controller";
import { createContentPage, deleteContentPage, listContentPages, updateContentPage } from "../controllers/content-page.controller";
import { createEmailBlast, listEmailBlasts, previewEmailBlast } from "../controllers/email-blast.controller";
import {
  decidePrivacyRequest,
  getPendingPrivacyRequestCount,
  listPrivacyRequests,
} from "../controllers/privacy-request.controller";
import { emailBlastRateLimit } from "../middleware/rate-limit.middleware";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware";

const router = Router();


router.post(
  "/students/check-existing",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  checkExistingStudents
);

router.post(
  "/staff/check-existing",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  checkExistingStaffUsers
);

router.get(
  "/staff",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  listStaffUsers
);

router.get(
  "/roster/summary",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  getAdminRosterSummary
);

router.get(
  "/roster/export",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  exportAdminRoster
);

router.get(
  "/roster",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  listAdminRoster
);

router.get(
  "/users",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  listUsers
);

router.post(
  "/users",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  createUser
);

router.put(
  "/users/:id",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  updateUser
);

router.delete(
  "/users/:id",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  deleteUser
);

router.post(
  "/advisor-assignments",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  assignAdvisorStudents
);

router.get(
  "/audit-logs",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  listAuditLogs
);

router.get(
  "/students",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  listStudents
);

router.post(
  "/students",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  createStudent
);

router.put(
  "/students/:id",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  updateStudent
);

router.delete(
  "/students/:id",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  deleteStudent
);

router.post(
  "/students/import",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  importStudents
);

router.post(
  "/advisor-assignments/import",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  importAdvisorAssignments
);

router.post(
  "/staff/import",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  importStaffUsers
);

router.get(
  "/system/health",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  getAdminSystemHealth
);

router.get(
  "/system/settings",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  getAdminSiteSettings
);

router.patch(
  "/system/settings",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  patchAdminSiteSettings
);

router.use("/system/integrations", authenticateToken, authorizeRoles(Role.ADMIN));
router.get("/system/integrations", getIntegrations);
router.put("/system/integrations/login", putLoginMethods);
router.put("/system/integrations/sso", putSsoSettings);
router.post("/system/integrations/sso/test", postTestSso);
router.put("/system/integrations/email", putEmailSettings);
router.post("/system/integrations/email/test", postTestEmail);
router.put("/system/integrations/ai", putAiSettings);
router.post("/system/integrations/ai/test", postTestAi);

router.get(
  "/students/study-year-promotion",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  getStudyYearPromotion
);

router.post(
  "/students/study-year-promotion",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  promoteStudentStudyYears
);

router.get(
  "/reports/summary",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  getAdminReportsSummary
);

router.get(
  "/reports/period",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  getExecutivePeriodReport
);

router.get(
  "/reports/period/options",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  getReportPeriodOptions
);

router.get(
  "/system/academic-calendar",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  getAcademicCalendar
);

router.put(
  "/system/academic-calendar/:academicYear",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  putAcademicCalendar
);

router.get(
  "/privacy-requests",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  listPrivacyRequests
);

router.get(
  "/privacy-requests/pending-count",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  getPendingPrivacyRequestCount
);

router.patch(
  "/privacy-requests/:kind/:requestId",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  decidePrivacyRequest
);

router.get(
  "/access-requests",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  listAccessRequests
);

router.get(
  "/access-requests/pending-count",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  getPendingAccessRequestCount
);

router.patch(
  "/access-requests/:requestId",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  decideAccessRequest
);

router.get(
  "/consent-logs",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  listConsentLogs
);

router.get(
  "/email-blasts",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  listEmailBlasts
);

router.get(
  "/email-blasts/recipients",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  previewEmailBlast
);

router.post(
  "/email-blasts",
  authenticateToken,
  authorizeRoles(Role.ADMIN),
  emailBlastRateLimit,
  createEmailBlast
);

router.get("/content-pages", authenticateToken, authorizeRoles(Role.ADMIN), listContentPages);
router.post("/content-pages", authenticateToken, authorizeRoles(Role.ADMIN), createContentPage);
router.put("/content-pages/:pageId", authenticateToken, authorizeRoles(Role.ADMIN), updateContentPage);
router.delete("/content-pages/:pageId", authenticateToken, authorizeRoles(Role.ADMIN), deleteContentPage);

export default router;
