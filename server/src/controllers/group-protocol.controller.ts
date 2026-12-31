import type { NextFunction, Request, Response } from "express";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { groupProtocolSchema, readGroupProtocol, runGroupProtocol } from "../lib/group-protocol";
import { prisma } from "../lib/prisma";
import { getOrCreateSiteSettings, SITE_SETTINGS_ID } from "../lib/site-settings";

/** แนวทางของแต่ละกลุ่มและจำนวนคน สำหรับงานพัฒนานักศึกษา */
export const getGroupProtocol = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.set("Cache-Control", "private, no-store").json(await readGroupProtocol());
  } catch (error) {
    next(error);
  }
};

/** บันทึกแนวทางและทำทันที เจ้าหน้าที่จึงเห็นจำนวนที่ส่งโดยไม่ต้องรองานตามเวลา */
export const updateGroupProtocol = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const parsed = groupProtocolSchema.safeParse(req.body);
  if (!parsed.success || !req.user) {
    res.status(400).json({ message: "ข้อมูลรอบประเมินไม่ถูกต้อง" });
    return;
  }
  const { enabled, days } = parsed.data;
  const actorUserId = req.user.userId;
  try {
    await getOrCreateSiteSettings();
    await prisma.$transaction(async (tx) => {
      await tx.siteSettings.update({
        where: { id: SITE_SETTINGS_ID },
        data: {
          groupRoundsEnabled: enabled, groupRoundNormalDays: days.NORMAL, groupRoundMediumDays: days.MEDIUM, groupRoundHighDays: days.HIGH,
          updatedByUserId: actorUserId,
        },
      });
      await writeAuditLog({
        action: "admin.site-settings.update", actorUserId, entityType: "SiteSettings", entityId: SITE_SETTINGS_ID,
        description: `${enabled ? "เปิด" : "ปิด"}รอบประเมินตามกลุ่ม (ปกติ ${days.NORMAL} เสี่ยง ${days.MEDIUM} ป่วย ${days.HIGH} วัน)`,
        ipAddress: getRequestIpAddress(req),
      }, tx);
    });
    const { assigned } = await runGroupProtocol();
    res.json({ ...(await readGroupProtocol()), assigned });
  } catch (error) {
    next(error);
  }
};
