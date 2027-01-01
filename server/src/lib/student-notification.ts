import { AlertPriority, AlertStatus, AlertType, type Prisma } from "@prisma/client";
import { sendAppEmail } from "./email";
import { logger } from "./logger";
import { notifyUser } from "./notify-user";
import { prisma } from "./prisma";
import { getPrimaryClientOrigin } from "./request-origin";

/** แหล่งที่มาที่ถือเป็นความคืบหน้าของนิสิต ไม่รวมการเตือนทำแบบประเมินซึ่งมีป๊อปอัปของตัวเอง */
export const STUDENT_UPDATE_SOURCES = [
  "ConsultationRequest", "MentalHealthAppointment", "CaseReferral", "EmergencyCase", "LearningIssue", "PrivacyRequest", "StudentMeeting", "CarePlan",
] as const;

type StudentRecipient = { id: string; email?: string | null };
type StudentUpdate = {
  actorUserId: string;
  sourceType: (typeof STUDENT_UPDATE_SOURCES)[number];
  sourceId: string;
  title: string;
  message: string;
  priority?: AlertPriority;
};

/** อีเมลถึงนิสิตบอกเพียงว่ามีข้อมูลใหม่ ไม่ระบุเรื่อง บุคคล หรือข้อมูลสุขภาพ */
export function studentUpdateEmail() {
  return {
    subject: "[NUCare] มีข้อมูลใหม่สำหรับคุณ",
    text: `มีข้อมูลใหม่ใน NUCare กรุณาเข้าสู่ระบบเพื่ออ่านรายละเอียด\n\n${getPrimaryClientOrigin()}/student`,
  };
}

/** ส่งอีเมลกลาง ๆ ถึงนิสิตโดยไม่รอผล ความล้มเหลวไม่กระทบงานหลักและไม่ log ที่อยู่ */
export function sendStudentUpdateEmail(email: string | null | undefined): void {
  if (!email) return;
  void sendAppEmail({ to: email, ...studentUpdateEmail() })
    .then((result) => {
      if (!result.ok && !result.skipped) logger.error("student_notification.email_failed");
    })
    .catch(() => logger.error("student_notification.email_failed"));
}

/** แจ้งนิสิตหลังงานหลัก commit แล้ว: ในระบบหนึ่งรายการและอีเมลหนึ่งฉบับ โดยไม่ throw */
export async function notifyStudent(student: StudentRecipient, update: StudentUpdate): Promise<void> {
  try {
    await notifyUser({
      recipientUserId: student.id,
      channels: { inApp: true },
      alert: { type: AlertType.ADVISOR_FOLLOW_UP, studentId: student.id, ...update },
    });
  } catch {
    logger.error("student_notification.in_app_failed");
  }
  sendStudentUpdateEmail(student.email);
}

/** เฉพาะความคืบหน้าที่ยังไม่อ่านของนิสิตคนนี้ */
export function unreadStudentUpdateWhere(studentId: string): Prisma.AlertWhereInput {
  return {
    recipientUserId: studentId,
    status: AlertStatus.OPEN,
    type: { not: AlertType.CHAT_MESSAGE },
    sourceType: { in: [...STUDENT_UPDATE_SOURCES] },
  };
}

/** รายการล่าสุดและจำนวนที่ยังไม่อ่าน ใช้ร่วมกันทั้งหน้าแรกและป้ายบนเมนู */
export async function listUnreadStudentUpdates(studentId: string) {
  const where = unreadStudentUpdateWhere(studentId);
  const [updates, unreadCount] = await Promise.all([
    prisma.alert.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 3,
      select: { id: true, title: true, message: true, sourceType: true, createdAt: true },
    }),
    prisma.alert.count({ where }),
  ]);
  return { updates, unreadCount };
}

/** รับทราบทุกรายการที่สร้างไม่เกินเวลาที่นิสิตเห็น รายการที่เข้ามาใหม่ยังคงไม่อ่าน */
export async function acknowledgeStudentUpdates(studentId: string, seenUntil: Date, now = new Date()) {
  const { count } = await prisma.alert.updateMany({
    where: { ...unreadStudentUpdateWhere(studentId), createdAt: { lte: seenUntil } },
    data: { status: AlertStatus.ACKNOWLEDGED, acknowledgedAt: now },
  });
  return count;
}
