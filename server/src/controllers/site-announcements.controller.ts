import { Prisma, Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { NextFunction, Request, Response } from "express";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { prisma } from "../lib/prisma";
import { hasAssignedRole } from "../lib/roles";
import {
  applyStudentAnnouncementPatch,
  readPublicAnnouncement,
  readStudentAnnouncement,
  toPublicAnnouncementDto,
  validatePublicAnnouncementContent,
} from "../lib/site-announcements";
import { deleteSiteMediaImage, parseImageDataUrl, saveSiteMediaImage } from "../lib/site-media";
import { getOrCreateSiteSettings, SITE_SETTINGS_ID } from "../lib/site-settings";
import { patchAnnouncementSchema, type PublicAnnouncement, type StudentAnnouncement } from "../validators/site-announcements";

/** อ่านประกาศและรายการแบบสอบถามสำหรับฝ่ายพัฒนานักศึกษา */
export async function getAdminAnnouncements(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }
  try {
    const [row, surveys] = await Promise.all([
      getOrCreateSiteSettings(),
      prisma.survey.findMany({
        select: { id: true, title: true, status: true },
        orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }],
      }),
    ]);
    res.json({
      public: toPublicAnnouncementDto(readPublicAnnouncement(row.publicAnnouncement), true),
      student: readStudentAnnouncement(row.studentAnnouncement),
      surveys,
    });
  } catch (error) {
    next(error);
  }
}

/** บันทึกประกาศทีละตำแหน่ง โดยป้องกันการเขียนทับและเก็บไฟล์เมื่อบันทึกสำเร็จ */
export async function patchAdminAnnouncement(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.user || !hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }
  const parsed = patchAnnouncementSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0]?.message ?? "ข้อมูลประกาศไม่ถูกต้อง" });
    return;
  }
  const input = parsed.data;
  let uploadedPath: string | null = null;
  let previousPath: string | null = null;
  let committed = false;

  try {
    const row = await getOrCreateSiteSettings();
    const field = input.audience === "public" ? "publicAnnouncement" : "studentAnnouncement";
    const stored = row[field];
    const current = input.audience === "public" ? readPublicAnnouncement(stored) : readStudentAnnouncement(stored);
    if (current.revision !== input.revision) {
      res.status(409).json({ message: "มีการแก้ไขประกาศระหว่างนี้ กรุณาโหลดข้อมูลใหม่" });
      return;
    }

    let value: PublicAnnouncement | StudentAnnouncement;
    if (input.audience === "public") {
      const fields = { enabled: input.enabled, title: input.title, message: input.message, snoozeDays: input.snoozeDays };
      previousPath = "imagePath" in current ? current.imagePath : null;
      const hasImage = input.imageDataUrl === undefined ? Boolean(previousPath) : input.imageDataUrl !== null;
      const contentError = validatePublicAnnouncementContent(input, hasImage);
      if (contentError) {
        res.status(400).json({ message: contentError });
        return;
      }
      if (typeof input.imageDataUrl === "string") {
        const image = parseImageDataUrl(input.imageDataUrl);
        if ("error" in image) {
          res.status(400).json({ message: image.error });
          return;
        }
        uploadedPath = await saveSiteMediaImage(image.buffer, image.extension, "ANNOUNCEMENT");
      }
      const imagePath = input.imageDataUrl === null ? null : uploadedPath ?? previousPath;
      const previousAlt = input.imageDataUrl === undefined && "imageAlt" in current ? current.imageAlt : "";
      value = { ...fields, revision: input.revision, imagePath, imageAlt: imagePath ? input.imageAlt ?? previousAlt : "" };
    } else {
      value = applyStudentAnnouncementPatch(current as StudentAnnouncement, input);
      const { surveyIds } = value;
      if (input.surveyIds !== undefined && surveyIds.length > 0 &&
          await prisma.survey.count({ where: { id: { in: surveyIds } } }) !== surveyIds.length) {
        res.status(400).json({ message: "มีแบบสอบถามที่ถูกลบแล้ว กรุณาโหลดรายการและเลือกใหม่" });
        return;
      }
    }
    if (!isDeepStrictEqual(current, value)) {
      value.revision = randomUUID();
      const actorUserId = req.user.userId;
      const updated = await prisma.$transaction(async (tx) => {
        const result = await tx.siteSettings.updateMany({
          where: { id: SITE_SETTINGS_ID, [field]: { equals: stored ?? Prisma.DbNull } },
          data: { [field]: value, updatedByUserId: actorUserId },
        });
        if (result.count > 0) {
          await writeAuditLog({
            action: "admin.site-settings.update",
            actorUserId,
            entityType: "SiteSettings",
            entityId: SITE_SETTINGS_ID,
            description: input.audience === "public" ? "อัปเดตประกาศหน้าเว็บสาธารณะ"
              : input.audience === "surveyReminder" ? "อัปเดตการเตือนทำแบบสอบถาม" : "อัปเดตประกาศหน้านักศึกษา",
            ipAddress: getRequestIpAddress(req),
          }, tx);
        }
        return result;
      });
      if (updated.count === 0) {
        res.status(409).json({ message: "มีการแก้ไขประกาศระหว่างนี้ กรุณาโหลดข้อมูลใหม่" });
        return;
      }
      committed = true;
      if (previousPath && "imagePath" in value && value.imagePath !== previousPath) {
        await deleteSiteMediaImage(previousPath);
      }
    }
    res.json("imagePath" in value ? toPublicAnnouncementDto(value, true) : value);
  } catch (error) {
    next(error);
  } finally {
    if (uploadedPath && !committed) await deleteSiteMediaImage(uploadedPath);
  }
}
