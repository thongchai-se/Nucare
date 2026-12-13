import { AlertStatus, ConsultationOfferStatus, ConsultationRequestStatus, MentalHealthAppointmentStatus, type Prisma } from "@prisma/client";
import { logger } from "./logger";
import { prisma } from "./prisma";

/** คืนจุดเริ่มต้นวันตามเวลา Asia/Bangkok สำหรับตัดรอบนัดหมาย */
export function getAsiaBangkokDayStart(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) {
    const fallback = new Date(now);
    fallback.setHours(0, 0, 0, 0);
    return fallback;
  }
  return new Date(`${year}-${month}-${day}T00:00:00+07:00`);
}

export const nextAppointmentDayStart = (now: Date) => new Date(getAsiaBangkokDayStart(now).getTime() + 86_400_000);

/** ตัดนัดที่ยังค้างจากวันก่อน โดยคงรายละเอียดนัดและปิดเฉพาะคิวที่เปลี่ยนสถานะสำเร็จ */
export async function expireAppointments(tx: Prisma.TransactionClient, now: Date) {
  const cutoff = getAsiaBangkokDayStart(now);
  const consultations = await tx.consultationRequest.updateManyAndReturn({
    where: { status: ConsultationRequestStatus.SCHEDULED, scheduledAt: { lt: cutoff } },
    data: { status: ConsultationRequestStatus.CANCELLED, closedAt: cutoff },
    select: { id: true, alertId: true },
  });
  if (consultations.length) {
    const ids = consultations.map(({ id }) => id);
    const alertIds = consultations.flatMap(({ alertId }) => alertId ? [alertId] : []);
    await tx.consultationScheduleOffer.updateMany({
      where: { requestId: { in: ids }, status: ConsultationOfferStatus.PENDING },
      data: { status: ConsultationOfferStatus.CANCELLED },
    });
    if (alertIds.length) await tx.alert.updateMany({ where: { id: { in: alertIds } }, data: { status: AlertStatus.CLOSED } });
  }
  await tx.mentalHealthAppointment.updateMany({
    where: { status: MentalHealthAppointmentStatus.SCHEDULED, scheduledAt: { lt: cutoff } },
    data: { status: MentalHealthAppointmentStatus.CANCELLED, cancelledAt: cutoff },
  });
}

let completedDay = 0;
let running: Promise<void> | undefined;

/** รันงานวันละครั้งต่อ process และลองใหม่หากฐานข้อมูลยังบันทึกไม่สำเร็จ */
export async function ensureAppointmentsExpired() {
  const now = new Date();
  const day = getAsiaBangkokDayStart(now).getTime();
  if (completedDay >= day) return;
  if (running) {
    await running;
    if (completedDay >= day) return;
  }
  running = prisma.$transaction((tx) => expireAppointments(tx, now), { timeout: 20_000 })
    .then(() => { completedDay = day; })
    .finally(() => { running = undefined; });
  await running;
}

/** ตั้งงานปิดนัดตามเที่ยงคืนไทย แม้ไม่มีผู้ใช้งานเปิดหน้า */
export function scheduleAppointmentExpiry() {
  const tick = async () => {
    let retry = false;
    try {
      await ensureAppointmentsExpired();
    } catch {
      retry = true;
      logger.error("appointments.daily_expiry_failed");
    }
    const now = new Date();
    setTimeout(() => void tick(), retry ? 60_000 : nextAppointmentDayStart(now).getTime() - now.getTime()).unref();
  };
  void tick();
}
