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
import {
  getAdminSiteSettings,
  getAdminSystemHealth,
  patchAdminSiteSettings,
} from "../controllers/site-settings.controller";
import { importAdvisorAssignments } from "../controllers/advisor-assignment.controller";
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

export default router;
