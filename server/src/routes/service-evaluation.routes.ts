import { Router } from "express";
import { getPendingEvaluation, sendEvaluationResponse } from "../controllers/service-evaluation.controller";
import { authenticateToken } from "../middleware/auth.middleware";

const router = Router();
router.use(authenticateToken);
router.get("/pending", getPendingEvaluation);
router.post("/:id/responses", sendEvaluationResponse);

export default router;
