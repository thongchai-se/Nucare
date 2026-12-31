import { Router, type Request } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { prisma } from "../lib/prisma";
import { parseImageDataUrl } from "../lib/site-media";
import { activityPhotoFileSelect, deleteActivityPhotoFile, readActivityPhoto, storeActivityPhoto } from "../lib/activity-photo-storage";
import { getSiteMediaArticlePhotoIds } from "../validators/site-media-article";

const uploadSchema = z.strictObject({ imageDataUrl: z.string().min(32).max(3_500_000) });
const captionSchema = z.strictObject({ caption: z.string().trim().max(200) });
const photoIdSchema = z.coerce.number().int().positive().max(2_147_483_647);

/** บันทึกการแก้ไขภาพของกิจกรรม โดยไม่เก็บคำบรรยาย */
const auditPhoto = (req: Request, action: "add" | "update" | "delete", activityId: string, photoId: number) => writeAuditLog({
  actorUserId: req.user?.userId, action: `site-media.photo.${action}`, entityType: "SiteMediaItem", entityId: activityId,
  description: `photo=${photoId}`, ipAddress: getRequestIpAddress(req),
});

/** เส้นทางจัดการต้องตรวจ session และบทบาทฝ่ายพัฒนานักศึกษาก่อนเข้า router นี้ */
export function activityPhotosRouter(managed: boolean) {
  const router = Router({ mergeParams: true });
  router.use(async (req, res, next) => {
    try {
      const { id } = req.params as { id?: string };
      if (!id || id.length > 128) { res.sendStatus(400); return; }
      const activity = await prisma.siteMediaItem.findFirst({
        where: { id, slot: "HOME_GALLERY", ...(managed ? {} : { isActive: true }) },
        select: { id: true },
      });
      if (!activity) { res.sendStatus(404); return; }
      res.locals.activityId = activity.id;
      res.set("Cache-Control", "private, no-store");
      next();
    } catch (error) { next(error); }
  });
  router.get("/", async (_req, res, next) => {
    try {
      const photos = await prisma.activityPhoto.findMany({
        where: { activityId: res.locals.activityId },
        orderBy: { id: "asc" }, select: { id: true, caption: true },
      });
      res.json({ photos });
    } catch (error) { next(error); }
  });
  router.param("photoId", (_req, res, next, value: string) => {
    const id = photoIdSchema.safeParse(value);
    if (!id.success) { res.sendStatus(400); return; }
    res.locals.photoId = id.data;
    next();
  });
  router.get("/:photoId", async (_req, res, next) => {
    try {
      const photo = await prisma.activityPhoto.findFirst({
        where: { activityId: res.locals.activityId, id: res.locals.photoId,
          ...(managed ? {} : { activity: { isActive: true } }) },
        select: { ...activityPhotoFileSelect, content: true },
      });
      if (!photo) { res.sendStatus(404); return; }
      const bytes = await readActivityPhoto(photo);
      if (!bytes) { res.sendStatus(404); return; }
      res.type(photo.mime).set("X-Content-Type-Options", "nosniff").send(bytes);
    } catch (error) { next(error); }
  });
  if (!managed) return router;
  router.post("/", async (req, res, next) => {
    try {
      const data = uploadSchema.safeParse(req.body);
      if (!data.success) { res.status(400).json({ message: "ข้อมูลภาพไม่ถูกต้อง" }); return; }
      const image = parseImageDataUrl(data.data.imageDataUrl);
      if ("error" in image) { res.status(400).json({ message: image.error }); return; }
      const photo = await prisma.$transaction((tx) => storeActivityPhoto(tx, res.locals.activityId, image));
      if (photo.created) await auditPhoto(req, "add", res.locals.activityId, photo.id);
      res.status(photo.created ? 201 : 200).json({ photoId: photo.id });
    } catch (error) { next(error); }
  });
  router.patch("/:photoId", async (req, res, next) => {
    try {
      const data = captionSchema.safeParse(req.body);
      if (!data.success) { res.status(400).json({ message: "คำบรรยายยาวได้ไม่เกิน 200 ตัวอักษร" }); return; }
      const result = await prisma.activityPhoto.updateMany({
        where: { activityId: res.locals.activityId, id: res.locals.photoId }, data: data.data,
      });
      if (result.count) await auditPhoto(req, "update", res.locals.activityId, res.locals.photoId);
      res.sendStatus(result.count ? 204 : 404);
    } catch (error) { next(error); }
  });
  router.delete("/:photoId", async (req, res, next) => {
    try {
      const activity = await prisma.siteMediaItem.findUnique({
        where: { id: res.locals.activityId },
        select: { articleContent: true },
      });
      if (getSiteMediaArticlePhotoIds(activity?.articleContent).includes(res.locals.photoId)) {
        res.status(409).json({ message: "นำภาพออกจากเนื้อหากิจกรรมก่อนลบ" });
        return;
      }
      const removed = await prisma.$transaction(async (tx) => {
        const where = { activityId: res.locals.activityId, id: res.locals.photoId };
        const photo = await tx.activityPhoto.findFirst({ where, select: activityPhotoFileSelect });
        if (!photo) return null;
        const result = await tx.activityPhoto.deleteMany({ where });
        return result.count ? photo : null;
      });
      if (removed) {
        await auditPhoto(req, "delete", res.locals.activityId, res.locals.photoId);
        await deleteActivityPhotoFile(removed);
      }
      res.sendStatus(removed ? 204 : 404);
    } catch (error) { next(error); }
  });
  return router;
}
