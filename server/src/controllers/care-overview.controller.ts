import type { Request, Response } from "express";
import { getCareOverview } from "../lib/care-overview";
import { parseCareReportPeriod } from "../lib/care-report-period";
import { logger } from "../lib/logger";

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
