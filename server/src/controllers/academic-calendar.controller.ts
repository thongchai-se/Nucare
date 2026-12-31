import type { Request, Response } from "express";
import {
  academicYearOf, academicYearSchema, loadTermCalendar, saveTermStarts, termStartsOf, termStartsProblem, termStartsSchema, type TermCalendar,
} from "../lib/academic-calendar";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { logger } from "../lib/logger";

/** ปีที่ตั้งได้จากหน้าแอดมิน ปีหน้าลงไปถึงปีที่รายงานย้อนดูได้ */
const calendarView = (calendar: TermCalendar, now: Date) => {
  const currentAcademicYear = academicYearOf(calendar, now);
  return {
    currentAcademicYear,
    years: [1, 0, -1, -2, -3].map((offset) => {
      const academicYear = currentAcademicYear + offset;
      return { academicYear, ...termStartsOf(calendar, academicYear), isSet: calendar.has(academicYear) };
    }),
  };
};

/** คืนวันเริ่มภาคของแต่ละปีการศึกษา ปีที่ยังไม่ได้ตั้งได้ค่าเริ่มต้น */
export const getAcademicCalendar = async (_req: Request, res: Response): Promise<void> => {
  try {
    res.json(calendarView(await loadTermCalendar(), new Date()));
  } catch {
    logger.error("academic_calendar.load_failed");
    res.status(500).json({ message: "โหลดวันเริ่มภาคเรียนไม่สำเร็จ" });
  }
};

/** บันทึกวันเริ่มภาคของหนึ่งปีการศึกษา มีผลกับรายงานตามช่วงเวลาทันที */
export const putAcademicCalendar = async (req: Request, res: Response): Promise<void> => {
  const academicYear = academicYearSchema.safeParse(req.params.academicYear);
  const starts = termStartsSchema.safeParse(req.body);
  if (!academicYear.success || !starts.success) {
    res.status(400).json({ message: "กรุณากรอกวันเริ่มภาคเรียนให้ครบและถูกต้อง" });
    return;
  }
  try {
    const problem = termStartsProblem(await loadTermCalendar(), academicYear.data, starts.data);
    if (problem) {
      res.status(400).json({ message: problem });
      return;
    }
    await saveTermStarts(academicYear.data, starts.data);
    const { first, second, summer } = starts.data;
    await writeAuditLog({
      action: "admin.academic-calendar.update",
      actorUserId: req.user!.userId,
      entityType: "AcademicTermCalendar",
      entityId: String(academicYear.data),
      description: `วันเริ่มภาคเรียนปีการศึกษา ${academicYear.data}: ${first}, ${second}, ${summer}`,
      ipAddress: getRequestIpAddress(req),
    });
    res.json(calendarView(await loadTermCalendar(), new Date()));
  } catch {
    logger.error("academic_calendar.save_failed");
    res.status(500).json({ message: "บันทึกวันเริ่มภาคเรียนไม่สำเร็จ" });
  }
};
