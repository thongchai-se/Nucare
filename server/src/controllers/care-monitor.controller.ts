import type { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { careMonitorQuery, findMonitoredCase, listMonitoredCases } from "../lib/care-monitor";
import { logger } from "../lib/logger";

const params = z.strictObject({ referralId: z.string().trim().min(1).max(64) });

/** เคสที่ต้องติดตามของทุกทีม สำหรับงานพัฒนานักศึกษา */
export async function listCareMonitor(req: Request, res: Response): Promise<void> {
  res.setHeader("Cache-Control", "private, no-store");
  const userId = req.user?.userId;
  const query = careMonitorQuery.safeParse(req.query);
  if (!userId || !query.success) {
    res.status(userId ? 400 : 401).json({ message: "คำค้น สี หรือเลขหน้าไม่ถูกต้อง" });
    return;
  }
  try {
    res.json(await listMonitoredCases(query.data, userId));
  } catch {
    logger.error("care_monitor.list_failed");
    res.status(500).json({ message: "โหลดรายการติดตามไม่สำเร็จ กรุณาลองใหม่" });
  }
}

/** ประวัติการติดตามของเคสเดียว บันทึกการเปิดอ่านก่อนส่งข้อมูล */
export async function getCareMonitorCase(req: Request, res: Response): Promise<void> {
  res.setHeader("Cache-Control", "private, no-store");
  const actorUserId = req.user?.userId;
  const parsed = params.safeParse(req.params);
  if (!actorUserId || !parsed.success) {
    res.status(actorUserId ? 400 : 401).json({ message: "ข้อมูลเคสไม่ถูกต้อง" });
    return;
  }
  try {
    const detail = await findMonitoredCase(parsed.data.referralId);
    if (!detail) {
      res.status(404).json({ message: "ไม่พบเคสนี้" });
      return;
    }
    await writeAuditLog({
      actorUserId, action: "care-monitor.read", entityType: "CaseReferral", entityId: detail.case.id,
      description: formatAuditMetadata({ op: "read_follow_ups", count: detail.followUps.length }),
      ipAddress: getRequestIpAddress(req),
    });
    res.json(detail);
  } catch {
    logger.error("care_monitor.read_failed");
    res.status(500).json({ message: "โหลดประวัติการติดตามไม่สำเร็จ กรุณาลองใหม่" });
  }
}
