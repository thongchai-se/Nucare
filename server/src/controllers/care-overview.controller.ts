import type { Request, Response } from "express";
import { getCareOverview } from "../lib/care-overview";
import { parseCareReportPeriod } from "../lib/care-report-period";
import { logger } from "../lib/logger";
import { listOverdueWorkForStaff } from "../lib/overdue-work";

/** ส่งเฉพาะยอดรวมผ่านเราเตอร์ของฝ่ายพัฒนานิสิต */
export async function getStudentDevelopmentCareOverview(req: Request, res: Response): Promise<void> {
  res.setHeader("Cache-Control", "private, no-store");
  const period = parseCareReportPeriod(req.query);
  if (!period) {
    res.status(400).json({ message: "กรุณาระบุช่วงวันที่ให้ถูกต้อง" });
    return;
  }
  try {
    res.json(await getCareOverview(period));
  } catch {
    logger.error("[care-overview] report query failed");
    res.status(500).json({ message: "โหลดภาพรวมการดูแลไม่สำเร็จ" });
  }
}

/** เรื่องที่ค้างเกินกำหนดของทุกทีม สำหรับฝ่ายพัฒนานิสิตใช้ประสานผู้ดูแล */
export async function getOverdueWork(_req: Request, res: Response): Promise<void> {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    res.json({ items: await listOverdueWorkForStaff() });
  } catch {
    logger.error("overdue_work.list_failed");
    res.status(500).json({ message: "โหลดเรื่องที่ค้างไม่สำเร็จ" });
  }
}
