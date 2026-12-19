import { activityPhotosRouter } from "./activity-photos.routes";
import { Router } from "express";
import { listPublicSiteMedia } from "../controllers/site-media.controller";

const router = Router();

/** สาธารณะ — รายการสื่อที่เปิดใช้งาน (หน้าแรก / หน้านิสิต) */
router.use("/:id/photos", activityPhotosRouter(false));

router.get("/", listPublicSiteMedia);

export default router;
