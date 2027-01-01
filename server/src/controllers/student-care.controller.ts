import { AlertType, Prisma } from "@prisma/client";
import type { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { loadHospitalCareIds } from "../lib/hospital-outcome";
import { countStudentCare, STUDENT_CARE_STATUSES, summarizeStudentCare } from "../lib/care-level";
import { loadStudentScreeningProfiles } from "../lib/executive-analytics";
import { emailRecipients } from "../lib/follow-up-notification";
import { logger } from "../lib/logger";
import { notifyUser } from "../lib/notify-user";
import { prisma } from "../lib/prisma";
import {
  activeCareStudentWhere,
  careAdvisorAssignment,
  pendingCareReminder,
  STUDENT_CARE_ALERT_SOURCE,
  summarizeCareScreening,
} from "../lib/student-care";
import { formatStudentIdForResponse } from "../lib/user-format";

const PAGE_SIZE = 10;
const rosterQuery = z.object({
  search: z.string().trim().max(100).default(""),
  care: z.enum(STUDENT_CARE_STATUSES).optional(),
  risk: z.enum(["high", "medium", "normal", "none"]).optional(),
  page: z.string().regex(/^[1-9]\d{0,5}$/).default("1").transform(Number),
}).strict();
const studentParam = z.object({ studentId: z.string().trim().min(1).max(120) }).strict();
const reminderBody = z.object({
  advisorId: z.string().trim().min(1).max(120),
  message: z.string().trim().min(1).max(500),
}).strict();

/** แจ้งอาจารย์ทางอีเมลหลังบันทึกแล้ว ไม่มีชื่อนักศึกษาหรือข้อความที่ฝากถึง */
async function emailCareReminder(advisorId: string): Promise<void> {
  const advisor = await prisma.user.findUniqueOrThrow({ where: { id: advisorId }, select: { id: true, email: true } });
  await emailRecipients([advisor], {
    subject: "[NUCare] งานพัฒนานักศึกษาขอให้ติดตามนักศึกษา",
    text: "กรุณาเข้าสู่ระบบ NUCare เพื่ออ่านข้อความและรับเรื่อง",
  });
}

/** แสดงข้อมูลติดตามเท่าที่จำเป็นสำหรับงานพัฒนานิสิต */
export async function listCareStudents(req: Request, res: Response): Promise<void> {
  const parsed = rosterQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "คำค้น ตัวกรอง หรือเลขหน้าไม่ถูกต้อง" });
    return;
  }

  try {
    const { search, care: careFilter, risk: riskFilter, page } = parsed.data;
    const [careRows, hospitalCare, { profiles }] = await Promise.all([
      prisma.caseReferral.findMany({
        where: { student: activeCareStudentWhere },
        select: { id: true, studentId: true, status: true, careLevel: true, followUpDueAt: true },
      }),
      loadHospitalCareIds({ student: activeCareStudentWhere }),
      // แหล่งเดียวกับการ์ดสรุปกลุ่มเสี่ยง รายชื่อที่กรองแล้วจึงครบเท่ากับตัวเลขบนการ์ด
      loadStudentScreeningProfiles(),
    ]);
    const careByStudent = summarizeStudentCare(careRows.map((row) => ({ ...row, hospitalCare: hospitalCare.has(row.id) })));
    const screeningByStudent = summarizeCareScreening(profiles);
    const where: Prisma.UserWhereInput = {
      ...activeCareStudentWhere,
      AND: [
        ...(careFilter ? [{
          id: { in: [...careByStudent].flatMap(([id, { status }]) => status === careFilter ? [id] : []) },
        }] : []),
        ...(riskFilter ? [{
          id: { in: profiles.flatMap(({ id }) => (screeningByStudent.get(id)?.level ?? "none") === riskFilter ? [id] : []) },
        }] : []),
      ],
      ...(search ? {
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { studentId: { contains: search, mode: "insensitive" } },
        ],
      } : {}),
    };
    const total = await prisma.user.count({ where });
    const currentPage = Math.min(page, Math.max(1, Math.ceil(total / PAGE_SIZE)));
    const students = await prisma.user.findMany({
      where,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (currentPage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        name: true,
        studentId: true,
        studentAssignments: careAdvisorAssignment,
      },
    });
    const reminderPairs = students.flatMap((student) => {
      const advisor = student.studentAssignments[0]?.advisor;
      return advisor ? [{ studentId: student.id, recipientUserId: advisor.id }] : [];
    });
    const reminders = reminderPairs.length ? await prisma.alert.findMany({
      where: { sourceType: STUDENT_CARE_ALERT_SOURCE, OR: reminderPairs },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      distinct: ["studentId", "recipientUserId"],
      select: { studentId: true, status: true, createdAt: true, resolutionNote: true },
    }) : [];
    const remindersByStudent = new Map(reminders.map(({ studentId, ...reminder }) => [studentId, reminder]));

    res.json({
      total,
      page: currentPage,
      pageSize: PAGE_SIZE,
      careCounts: countStudentCare(careByStudent),
      students: students.map((student) => ({
        id: student.id,
        name: student.name,
        studentCode: formatStudentIdForResponse(student.studentId),
        advisor: student.studentAssignments[0]?.advisor ?? null,
        screening: screeningByStudent.get(student.id) ?? null,
        care: careByStudent.get(student.id) ?? null,
        reminder: remindersByStudent.get(student.id) ?? null,
      })),
    });
  } catch {
    res.status(500).json({ message: "โหลดรายชื่อนักศึกษาไม่สำเร็จ กรุณาลองใหม่" });
  }
}

/** ตรวจการมอบหมายและสร้างแจ้งเตือนพร้อม audit ในธุรกรรมเดียว */
export async function sendCareAdvisorReminder(req: Request, res: Response): Promise<void> {
  const actorUserId = req.user?.userId;
  if (!actorUserId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const params = studentParam.safeParse(req.params);
  const payload = reminderBody.safeParse(req.body);
  if (!params.success || !payload.success) {
    res.status(400).json({ message: "กรุณาระบุอาจารย์ที่ปรึกษาและข้อความ 1–500 ตัวอักษร" });
    return;
  }

  const { studentId } = params.data;
  const { advisorId, message } = payload.data;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const student = await tx.user.findFirst({
          where: { id: studentId, ...activeCareStudentWhere },
          select: { studentAssignments: careAdvisorAssignment },
        });
        if (!student) return "missing";
        if (student.studentAssignments[0]?.advisor.id !== advisorId) return "reassigned";

        const existing = await tx.alert.findFirst({
          where: {
            studentId, recipientUserId: advisorId, sourceType: STUDENT_CARE_ALERT_SOURCE,
            status: pendingCareReminder,
          },
          select: { id: true },
        });
        if (existing) return "pending";

        const { alertId } = await notifyUser({
          recipientUserId: advisorId,
          channels: { inApp: true },
          alert: {
            actorUserId, studentId, type: AlertType.ADVISOR_FOLLOW_UP,
            title: "ขอให้ติดตามนักศึกษา",
            message, sourceType: STUDENT_CARE_ALERT_SOURCE, sourceId: studentId,
          },
          tx,
        });
        await writeAuditLog({
          actorUserId,
          action: "student-care.reminder.send",
          entityType: "Alert",
          entityId: alertId,
          description: "ส่งแจ้งเตือนติดตามนักศึกษาถึงอาจารย์ที่ปรึกษา",
          ipAddress: getRequestIpAddress(req),
        }, tx);
        return "sent";
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      switch (result) {
        case "missing":
          res.status(404).json({ message: "ไม่พบนักศึกษาที่เปิดใช้งาน" });
          return;
        case "reassigned":
          res.status(409).json({ message: "ข้อมูลอาจารย์ที่ปรึกษาเปลี่ยนแล้ว กรุณาเปิดรายการใหม่" });
          return;
        case "pending":
          res.status(409).json({ message: "อาจารย์ยังมีรายการติดตามนักศึกษาคนนี้อยู่" });
          return;
        case "sent":
          void emailCareReminder(advisorId).catch(() => logger.error("student_care.reminder_email_failed"));
          res.status(201).json({ message: "ส่งแจ้งเตือนถึงอาจารย์ที่ปรึกษาแล้ว" });
          return;
      }
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") continue;
      res.status(500).json({ message: "ส่งแจ้งเตือนไม่สำเร็จ กรุณาลองใหม่" });
      return;
    }
  }

  res.status(409).json({ message: "รายการติดตามเพิ่งเปลี่ยน กรุณาเปิดรายการใหม่" });
}
