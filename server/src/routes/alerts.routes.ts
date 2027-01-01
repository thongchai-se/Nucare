import { Router } from "express";
import { acknowledgeAlert, acknowledgeAllStudentUpdates, acknowledgeNotices, closeAlert, listMyAlerts, listStudentUpdates } from "../controllers/alerts.controller";
import { createCrisisContact } from "../controllers/crisis-contact.controller";
import { authenticateToken } from "../middleware/auth.middleware";

const router = Router();

router.use(authenticateToken);

router.get("/me", listMyAlerts);
router.get("/student-updates", listStudentUpdates);
router.patch("/student-updates/acknowledge", acknowledgeAllStudentUpdates);
router.post("/crisis-contacts", createCrisisContact);
router.patch("/acknowledge", acknowledgeNotices);
router.patch("/:alertId/acknowledge", acknowledgeAlert);
router.patch("/:alertId/close", closeAlert);

export default router;
