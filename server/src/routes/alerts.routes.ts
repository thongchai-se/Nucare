import { Router } from "express";
import { acknowledgeAlert, acknowledgeAllStudentUpdates, closeAlert, listMyAlerts, listStudentUpdates } from "../controllers/alerts.controller";
import { authenticateToken } from "../middleware/auth.middleware";

const router = Router();

router.use(authenticateToken);

router.get("/me", listMyAlerts);
router.get("/student-updates", listStudentUpdates);
router.patch("/student-updates/acknowledge", acknowledgeAllStudentUpdates);
router.patch("/:alertId/acknowledge", acknowledgeAlert);
router.patch("/:alertId/close", closeAlert);

export default router;
