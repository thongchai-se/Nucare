import { Role } from "@prisma/client";
import { Request, Response } from "express";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { readBackupStatus } from "../lib/backup-status";
import { resolveEmailProviderKind } from "../lib/email";
import { checkDatabaseHealth } from "../lib/health";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";
import { hasAssignedRole } from "../lib/roles";
import {
  SITE_SETTINGS_ID,
  buildSiteSettingsUpdateData,
  getOrCreateSiteSettings,
  invalidateSiteSettingsCache,
  toAdminSiteSettingsDto,
  toPublicSiteSettingsDto,
} from "../lib/site-settings";
import { patchSiteSettingsSchema, validateMergedChatHours } from "../validators/site-settings";

/** คืนค่าตั้งค่าสาธารณะสำหรับ footer / โหมดปิดปรับปรุง */
export const getPublicSiteSettings = async (_req: Request, res: Response): Promise<void> => {
  try {
    const row = await getOrCreateSiteSettings();
    res.status(200).json(toPublicSiteSettingsDto(row));
  } catch (error) {
    logger.error("Get public site settings error", { err: error });
    res.status(500).json({ message: "โหลดการตั้งค่าไซต์ไม่สำเร็จ" });
  }
};

/** คืนค่าตั้งค่าเต็มสำหรับแอดมิน */
export const getAdminSiteSettings = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user || !hasAssignedRole(req.user, Role.ADMIN)) {
      res.status(403).json({ message: "Forbidden" });
      return;
    }
    const row = await getOrCreateSiteSettings();
    res.status(200).json(toAdminSiteSettingsDto(row));
  } catch (error) {
    logger.error("Get admin site settings error", { err: error });
    res.status(500).json({ message: "โหลดการตั้งค่าระบบไม่สำเร็จ" });
  }
};

/** อัปเดตโหมดปิดปรับปรุงและข้อมูลคณะ — บันทึก audit */
export const patchAdminSiteSettings = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user || !hasAssignedRole(req.user, Role.ADMIN)) {
      res.status(403).json({ message: "Forbidden" });
      return;
    }

    const parsed = patchSiteSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "ข้อมูลไม่ถูกต้อง", errors: parsed.error.flatten() });
      return;
    }

    const current = await getOrCreateSiteSettings();
    const mergedChatHours = validateMergedChatHours(current, parsed.data);
    if (!mergedChatHours.success) {
      const firstMessage =
        mergedChatHours.error.issues[0]?.message ?? "เวลาทำการแชทผู้เชี่ยวชาญไม่ถูกต้อง";
      res.status(400).json({ message: firstMessage, errors: mergedChatHours.error.flatten() });
      return;
    }
    const updateData = buildSiteSettingsUpdateData(current, parsed.data);
    if (Object.keys(updateData).length === 0) {
      res.status(200).json(toAdminSiteSettingsDto(current));
      return;
    }

    const updated = await prisma.siteSettings.update({
      where: { id: SITE_SETTINGS_ID },
      data: {
        ...updateData,
        updatedByUserId: req.user.userId,
      },
    });
    invalidateSiteSettingsCache();

    const toggledMaintenance =
      parsed.data.maintenanceEnabled !== undefined &&
      parsed.data.maintenanceEnabled !== current.maintenanceEnabled;

    const changedFields = Object.keys(updateData).join(", ");
    await writeAuditLog({
      action: toggledMaintenance ? "admin.maintenance.toggle" : "admin.site-settings.update",
      actorUserId: req.user.userId,
      entityType: "SiteSettings",
      entityId: SITE_SETTINGS_ID,
      description: toggledMaintenance
        ? parsed.data.maintenanceEnabled
          ? "เปิดโหมดปิดปรับปรุงระบบ"
          : "ปิดโหมดปิดปรับปรุงระบบ"
        : `อัปเดตการตั้งค่าระบบ/ข้อมูลคณะ (${changedFields})`,
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json(toAdminSiteSettingsDto(updated));
  } catch (error) {
    logger.error("Patch admin site settings error", { err: error });
    res.status(500).json({ message: "บันทึกการตั้งค่าระบบไม่สำเร็จ" });
  }
};

/** สร้าง handler ตรวจสุขภาพระบบสำหรับแอดมิน (รองรับ inject pingDb ในเทส) — คืน 503 เมื่อ DB ไม่พร้อม */
export const createAdminSystemHealthHandler =
  (pingDb: () => Promise<unknown> = () => prisma.$queryRaw`SELECT 1`) =>
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!req.user || !hasAssignedRole(req.user, Role.ADMIN)) {
        res.status(403).json({ message: "Forbidden" });
        return;
      }

      const [dbHealth, backup] = await Promise.all([checkDatabaseHealth(pingDb), readBackupStatus()]);

      res.status(dbHealth.ok ? 200 : 503).json({
        ok: dbHealth.ok,
        api: { ok: true },
        database: { ok: dbHealth.ok, latencyMs: dbHealth.latencyMs },
        backup,
        // โหมด console ไม่ได้ส่งถึงผู้รับจริง
        email: { enabled: ["smtp", "http"].includes(resolveEmailProviderKind()) },
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error("Get admin system health error", { err: error });
      res.status(500).json({ message: "ตรวจสอบสถานะระบบไม่สำเร็จ" });
    }
  };

/** สุขภาพระบบสำหรับแอดมิน — คืน 503 เมื่อฐานข้อมูลไม่พร้อม และไม่เปิดเผย secrets */
export const getAdminSystemHealth = createAdminSystemHealthHandler();
