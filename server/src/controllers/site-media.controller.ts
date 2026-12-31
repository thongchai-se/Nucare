import { activityPhotoFileSelect, deleteActivityPhotoFile, storeActivityPhoto } from "../lib/activity-photo-storage";
import { Prisma, SiteMediaSlot } from "@prisma/client";
import { Request, Response } from "express";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { prisma } from "../lib/prisma";
import { canManageSiteMediaSlot, getManageableSiteMediaSlots } from "../lib/site-media-access";
import {
  buildReorderSortAssignments,
  deleteSiteMediaImage,
  parseImageDataUrl,
  type ParsedDataImage,
  resolveNextSortOrder,
  sanitizeYoutubeWatchUrl,
  saveSiteMediaImage,
  serializeSiteMediaItem,
  SITE_MEDIA_LINK_ONLY_PATH,
} from "../lib/site-media";
import {
  createSiteMediaSchema,
  getSiteMediaSlotIssue,
  getSiteMediaValidationMessage,
  listSiteMediaQuerySchema,
  publicSiteMediaQuerySchema,
  reorderSiteMediaSchema,
  updateSiteMediaSchema,
} from "../validators/site-media";
import {
  getSiteMediaArticleInlineImages,
  getSiteMediaArticlePhotoIds,
  getUnreferencedSiteMediaPhotoIds,
  persistSiteMediaArticleInlineImages,
} from "../validators/site-media-article";

/** อ่านลำดับถัดไปของช่องสื่อ */
async function nextSortOrderForSlot(slot: SiteMediaSlot): Promise<number> {
  const aggregate = await prisma.siteMediaItem.aggregate({
    where: { slot },
    _max: { sortOrder: true },
  });
  return resolveNextSortOrder(aggregate._max.sortOrder);
}

const actorFromRequest = (req: Request) => {
  if (!req.user) {
    return undefined;
  }
  return {
    role: req.user.role,
    roles: req.user.roles,
  };
};

/** บันทึกการเปลี่ยนแปลงสื่อพร้อมข้อมูลในธุรกรรมเดียวกัน โดยไม่เก็บเนื้อหาบทความ */
const auditSiteMedia = (
  req: Request, tx: Prisma.TransactionClient, action: "create" | "update" | "reorder" | "delete",
  item: { id?: string; slot: SiteMediaSlot; isActive?: boolean; count?: number },
) => writeAuditLog({
  actorUserId: req.user?.userId, action: `site-media.${action}`, entityType: "SiteMediaItem", entityId: item.id,
  description: formatAuditMetadata({ slot: item.slot, isActive: item.isActive, count: item.count }), ipAddress: getRequestIpAddress(req),
}, tx);

/** รายการสื่อสาธารณะตามช่อง — เฉพาะรายการที่เปิดใช้งาน */
export async function listPublicSiteMedia(req: Request, res: Response): Promise<void> {
  const parsed = publicSiteMediaQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "พารามิเตอร์ไม่ถูกต้อง", errors: parsed.error.flatten() });
    return;
  }

  const items = await prisma.siteMediaItem.findMany({
    where: {
      isActive: true,
      ...(parsed.data.slot ? { slot: parsed.data.slot } : {}),
    },
    orderBy: parsed.data.slot === "HOME_GALLERY"
      ? [{ sortOrder: "desc" }, { createdAt: "desc" }, { id: "desc" }]
      : [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    ...(parsed.data.view === "home" ? { take: parsed.data.slot === "HOME_GALLERY" ? 6 : 1 } : {}),
  });

  res.status(200).json({ items: items.map(serializeSiteMediaItem) });
}

/** รายการสื่อสำหรับผู้มีสิทธิ์จัดการ (กรองช่องตามบทบาท) */
export async function listManagedSiteMedia(req: Request, res: Response): Promise<void> {
  const allowedSlots = getManageableSiteMediaSlots(actorFromRequest(req));
  if (allowedSlots.length === 0) {
    res.status(403).json({ message: "ไม่มีสิทธิ์จัดการสื่อ" });
    return;
  }

  const parsed = listSiteMediaQuerySchema.safeParse({
    slot: typeof req.query.slot === "string" ? req.query.slot : undefined,
    includeInactive:
      typeof req.query.includeInactive === "string" ? req.query.includeInactive : undefined,
  });
  if (!parsed.success) {
    res.status(400).json({ message: "พารามิเตอร์ไม่ถูกต้อง", errors: parsed.error.flatten() });
    return;
  }

  if (parsed.data.slot && !allowedSlots.includes(parsed.data.slot)) {
    res.status(403).json({ message: "ไม่มีสิทธิ์ดูช่องสื่อนี้" });
    return;
  }

  const includeInactive = parsed.data.includeInactive === true;
  const items = await prisma.siteMediaItem.findMany({
    where: {
      slot: parsed.data.slot ? parsed.data.slot : { in: allowedSlots },
      ...(includeInactive ? {} : { isActive: true }),
    },
    orderBy: parsed.data.slot === "HOME_GALLERY"
      ? [{ sortOrder: "desc" }, { createdAt: "desc" }, { id: "desc" }]
      : [{ slot: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });

  res.status(200).json({ items: items.map(serializeSiteMediaItem) });
}

/** เพิ่มสื่อใหม่ — รูปอัปโหลด หรือคลิปจากลิงก์ YouTube */
export async function createSiteMedia(req: Request, res: Response): Promise<void> {
  const parsed = createSiteMediaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      message: getSiteMediaValidationMessage(parsed.error),
      errors: parsed.error.flatten(),
    });
    return;
  }

  if (!canManageSiteMediaSlot(actorFromRequest(req), parsed.data.slot)) {
    res.status(403).json({ message: "ไม่มีสิทธิ์เพิ่มสื่อในช่องนี้" });
    return;
  }

  if (
    getSiteMediaArticlePhotoIds(parsed.data.articleContent).length ||
    getSiteMediaArticleInlineImages(parsed.data.articleContent).length
  ) {
    res.status(400).json({ message: "เพิ่มรูปในเนื้อหาได้หลังสร้างกิจกรรมแล้ว" });
    return;
  }

  const sortOrder = await nextSortOrderForSlot(parsed.data.slot);

  if (parsed.data.slot === SiteMediaSlot.HOME_VIDEO) {
    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.siteMediaItem.create({
        data: {
          slot: parsed.data.slot,
          title: parsed.data.title,
          altText: parsed.data.altText || parsed.data.title,
          imagePath: SITE_MEDIA_LINK_ONLY_PATH,
          href: parsed.data.href,
          ctaLabel: parsed.data.ctaLabel,
          tag: parsed.data.tag,
          summary: parsed.data.summary,
          sortOrder,
          isActive: parsed.data.isActive,
          createdByUserId: req.user?.userId ?? null,
        },
      });
      await auditSiteMedia(req, tx, "create", created);
      return created;
    });
    res.status(201).json({ item: serializeSiteMediaItem(item) });
    return;
  }

  if (!parsed.data.imageDataUrl) {
    res.status(400).json({ message: "กรุณาเลือกรูปภาพ" });
    return;
  }

  const image = parseImageDataUrl(parsed.data.imageDataUrl);
  if ("error" in image) {
    res.status(400).json({ message: image.error });
    return;
  }

  const imagePath = await saveSiteMediaImage(image.buffer, image.extension, parsed.data.slot);
  try {
    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.siteMediaItem.create({
        data: {
          slot: parsed.data.slot,
          title: parsed.data.title,
          altText: parsed.data.altText || parsed.data.title,
          imagePath,
          articleContent: parsed.data.articleContent ?? Prisma.DbNull,
          href: parsed.data.href,
          ctaLabel: parsed.data.ctaLabel,
          tag: parsed.data.tag,
          summary: parsed.data.summary,
          sortOrder,
          isActive: parsed.data.isActive,
          createdByUserId: req.user?.userId ?? null,
        },
      });
      await auditSiteMedia(req, tx, "create", created);
      return created;
    });
    res.status(201).json({ item: serializeSiteMediaItem(item) });
  } catch (error) {
    await deleteSiteMediaImage(imagePath);
    throw error;
  }
}

/**
 * จัดลำดับรายการในช่องเดียวตาม orderedIds
 * ภาระเบา: อัปเดตเฉพาะฟิลด์ sortOrder เป็นชุดสั้น ๆ
 */
export async function reorderSiteMedia(req: Request, res: Response): Promise<void> {
  const parsed = reorderSiteMediaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "ข้อมูลไม่ถูกต้อง", errors: parsed.error.flatten() });
    return;
  }

  const slot = parsed.data.slot as SiteMediaSlot;
  if (!canManageSiteMediaSlot(actorFromRequest(req), slot)) {
    res.status(403).json({ message: "ไม่มีสิทธิ์จัดเรียงสื่อในช่องนี้" });
    return;
  }

  const existing = await prisma.siteMediaItem.findMany({
    where: {
      slot,
      id: { in: parsed.data.orderedIds },
    },
    select: { id: true },
  });

  if (existing.length !== parsed.data.orderedIds.length) {
    res.status(400).json({ message: "รายการจัดเรียงไม่ตรงกับช่องที่เลือก" });
    return;
  }

  const assignments = buildReorderSortAssignments(
    parsed.data.orderedIds,
    slot === SiteMediaSlot.HOME_GALLERY,
  );
  await prisma.$transaction(async (tx) => {
    for (const entry of assignments) {
      await tx.siteMediaItem.update({ where: { id: entry.id }, data: { sortOrder: entry.sortOrder } });
    }
    await auditSiteMedia(req, tx, "reorder", { slot, count: assignments.length });
  });

  const items = await prisma.siteMediaItem.findMany({
    where: { slot },
    orderBy: slot === SiteMediaSlot.HOME_GALLERY
      ? [{ sortOrder: "desc" }, { createdAt: "desc" }, { id: "desc" }]
      : [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });

  res.status(200).json({ items: items.map(serializeSiteMediaItem) });
}

/** แก้ไขข้อมูลสื่อและบทความ หรือแทนที่ไฟล์รูป */
export async function updateSiteMedia(req: Request, res: Response): Promise<void> {
  const id = typeof req.params.id === "string" ? req.params.id.trim() : "";
  if (!id) {
    res.status(400).json({ message: "ไม่พบรหัสรายการ" });
    return;
  }

  const parsed = updateSiteMediaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      message: getSiteMediaValidationMessage(parsed.error),
      errors: parsed.error.flatten(),
    });
    return;
  }

  const existing = await prisma.siteMediaItem.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ message: "ไม่พบรายการ" });
    return;
  }

  if (!canManageSiteMediaSlot(actorFromRequest(req), existing.slot)) {
    res.status(403).json({ message: "ไม่มีสิทธิ์แก้ไขสื่อในช่องนี้" });
    return;
  }

  const slotIssue = getSiteMediaSlotIssue(existing.slot, parsed.data);
  if (slotIssue) {
    res.status(400).json({ message: slotIssue.message });
    return;
  }

  const articlePhotoIds = getSiteMediaArticlePhotoIds(parsed.data.articleContent);
  const inlineImageDataUrls = getSiteMediaArticleInlineImages(parsed.data.articleContent);
  if (articlePhotoIds.length) {
    const linkedPhotos = await prisma.activityPhoto.findMany({
      where: { activityId: id, id: { in: articlePhotoIds } },
      select: { id: true },
    });
    if (linkedPhotos.length !== articlePhotoIds.length) {
      res.status(400).json({ message: "รูปที่แทรกต้องเป็นภาพของกิจกรรมนี้" });
      return;
    }
  }

  const inlineImages = new Map<string, ParsedDataImage>();
  for (const imageDataUrl of inlineImageDataUrls) {
    if (inlineImages.has(imageDataUrl)) continue;
    const image = parseImageDataUrl(imageDataUrl);
    if ("error" in image) {
      res.status(400).json({ message: image.error });
      return;
    }
    inlineImages.set(imageDataUrl, image);
  }

  let nextHref = parsed.data.href;
  if (existing.slot === SiteMediaSlot.HOME_VIDEO && parsed.data.href !== undefined) {
    if (parsed.data.href == null) {
      res.status(400).json({ message: "คลิปต้องมีลิงก์ YouTube" });
      return;
    }
    const youtube = sanitizeYoutubeWatchUrl(parsed.data.href);
    if (!youtube) {
      res.status(400).json({ message: "รองรับเฉพาะลิงก์ YouTube (youtube.com / youtu.be)" });
      return;
    }
    nextHref = youtube;
  }

  if (existing.slot === SiteMediaSlot.HOME_VIDEO && parsed.data.imageDataUrl) {
    res.status(400).json({ message: "ช่องคลิปใช้ลิงก์ YouTube เท่านั้น ไม่ต้องอัปโหลดรูป" });
    return;
  }

  let nextImagePath: string | undefined;
  let previousImagePath: string | undefined;
  if (parsed.data.imageDataUrl) {
    const image = parseImageDataUrl(parsed.data.imageDataUrl);
    if ("error" in image) {
      res.status(400).json({ message: image.error });
      return;
    }
    nextImagePath = await saveSiteMediaImage(image.buffer, image.extension, existing.slot);
    previousImagePath = existing.imagePath;
  }

  const updateData = {
    ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
    ...(parsed.data.altText !== undefined ? { altText: parsed.data.altText } : {}),
    ...(nextImagePath ? { imagePath: nextImagePath } : {}),
    ...(parsed.data.href !== undefined ? { href: nextHref } : {}),
    ...(parsed.data.ctaLabel !== undefined ? { ctaLabel: parsed.data.ctaLabel } : {}),
    ...(parsed.data.tag !== undefined ? { tag: parsed.data.tag } : {}),
    ...(parsed.data.summary !== undefined ? { summary: parsed.data.summary } : {}),
    ...(parsed.data.sortOrder !== undefined ? { sortOrder: parsed.data.sortOrder } : {}),
    ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
  };
  const articleContentInput = parsed.data.articleContent;

  let removedPhotos: Prisma.ActivityPhotoGetPayload<{ select: typeof activityPhotoFileSelect }>[] = [];
  try {
    const item = articleContentInput === undefined
      ? await prisma.$transaction(async (tx) => {
        const updatedItem = await tx.siteMediaItem.update({ where: { id }, data: updateData });
        await auditSiteMedia(req, tx, "update", updatedItem);
        return updatedItem;
      })
      : await prisma.$transaction(async (tx) => {
        const photoIdsByDataUrl = new Map<string, number>();
        for (const [imageDataUrl, image] of inlineImages) {
          const photo = await storeActivityPhoto(tx, id, image);
          photoIdsByDataUrl.set(imageDataUrl, photo.id);
        }

        const articleContent = articleContentInput === null
          ? null
          : persistSiteMediaArticleInlineImages(articleContentInput, photoIdsByDataUrl);
        const updatedItem = await tx.siteMediaItem.update({
          where: { id },
          data: {
            ...updateData,
            articleContent: articleContent === null ? Prisma.DbNull : articleContent,
          },
        });
        const existingPhotos = await tx.activityPhoto.findMany({
          where: { activityId: id },
          select: activityPhotoFileSelect,
        });
        const removedPhotoIds = getUnreferencedSiteMediaPhotoIds(
          existingPhotos.map(({ id: photoId }) => photoId),
          articleContent,
        );
        if (removedPhotoIds.length) {
          await tx.activityPhoto.deleteMany({
            where: { activityId: id, id: { in: removedPhotoIds } },
          });
          const removedIds = new Set(removedPhotoIds);
          removedPhotos = existingPhotos.filter((photo) => removedIds.has(photo.id));
        }
        await auditSiteMedia(req, tx, "update", updatedItem);
        return updatedItem;
      });

    await Promise.all(removedPhotos.map(deleteActivityPhotoFile));
    if (previousImagePath && previousImagePath !== item.imagePath) {
      await deleteSiteMediaImage(previousImagePath);
    }

    res.status(200).json({ item: serializeSiteMediaItem(item) });
  } catch (error) {
    if (nextImagePath) {
      await deleteSiteMediaImage(nextImagePath);
    }
    throw error;
  }
}

/** ลบสื่อและไฟล์รูป */
export async function deleteSiteMedia(req: Request, res: Response): Promise<void> {
  const id = typeof req.params.id === "string" ? req.params.id.trim() : "";
  if (!id) {
    res.status(400).json({ message: "ไม่พบรหัสรายการ" });
    return;
  }

  const existing = await prisma.siteMediaItem.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ message: "ไม่พบรายการ" });
    return;
  }

  if (!canManageSiteMediaSlot(actorFromRequest(req), existing.slot)) {
    res.status(403).json({ message: "ไม่มีสิทธิ์ลบสื่อในช่องนี้" });
    return;
  }

  const photos = await prisma.$transaction(async (tx) => {
    const photos = await tx.activityPhoto.findMany({ where: { activityId: id }, select: activityPhotoFileSelect });
    await tx.siteMediaItem.delete({ where: { id } });
    await auditSiteMedia(req, tx, "delete", { id, slot: existing.slot });
    return photos;
  });
  await Promise.all(photos.map(deleteActivityPhotoFile));
  await deleteSiteMediaImage(existing.imagePath);
  res.status(200).json({ ok: true });
}

export const SITE_MEDIA_SLOT_LABELS: Record<SiteMediaSlot, string> = {
  HOME_HERO: "แบนเนอร์หน้าแรก",
  HOME_GALLERY: "แกลเลอรีหน้าแรก",
  HOME_VIDEO: "คลิปหน้าแรก",
  STUDENT_ACTIVITY: "กิจกรรมหน้านักศึกษา",
};
