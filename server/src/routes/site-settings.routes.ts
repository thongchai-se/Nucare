import { Router } from "express";
import { getPublicContentPage, listPublicContentPages } from "../controllers/content-page.controller";
import { getPublicSiteSettings } from "../controllers/site-settings.controller";

const router = Router();

/** สาธารณะ — โหมดปิดปรับปรุง + ข้อมูลติดต่อคณะ */
router.get("/public", getPublicSiteSettings);
router.get("/pages", listPublicContentPages);
router.get("/pages/:kind/:slug", getPublicContentPage);

export default router;
