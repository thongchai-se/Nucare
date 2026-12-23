import { Role } from "@prisma/client";
import { activeRecipientWhere, emailRecipients } from "./follow-up-notification";
import { logger } from "./logger";
import { prisma } from "./prisma";

const WAIT_MS = 3 * 60 * 1000;
// ไม่ระบุว่าเป็นใครหรือเลือกโหมดใด เพราะห้องอาจเป็นแบบไม่ระบุตัวตน
const waitingEmail = {
  subject: "[NUCare] มีนักศึกษารออยู่ในห้องสนทนา",
  text: "ยังไม่มีผู้เชี่ยวชาญรับห้องนี้ กรุณาเข้าสู่ระบบ NUCare แล้วเปิดเมนู “ห้องสนทนา” เพื่อรับคิว",
};

/** ส่งอีเมลถึงทีมสุขภาพจิตเฉพาะเมื่อห้องยังรอผู้รับอยู่จริง */
export async function emailTeamIfStillWaiting(
  roomId: string,
  { db = prisma, now = new Date(), send = emailRecipients }: {
    db?: Pick<typeof prisma, "openConsultationRoom" | "user">;
    now?: Date;
    send?: typeof emailRecipients;
  } = {},
): Promise<void> {
  const room = await db.openConsultationRoom.findFirst({
    where: { id: roomId, specialistId: null, closingBy: null, expiresAt: { gt: now } },
    select: { id: true },
  });
  if (!room) return;
  const team = await db.user.findMany({
    where: activeRecipientWhere(Role.MENTAL_HEALTH),
    select: { id: true, email: true },
  });
  await send(team, waitingEmail);
}

/** ตั้งเวลาไว้ในหน่วยความจำ ถ้าเซิร์ฟเวอร์เริ่มใหม่ระหว่างรอ ทีมยังเห็นคิวบนหน้าจอตามเดิม */
export function scheduleWaitingRoomEmail(roomId: string): void {
  setTimeout(() => {
    void emailTeamIfStillWaiting(roomId).catch(() => logger.error("waiting_room.email_failed"));
  }, WAIT_MS).unref();
}
