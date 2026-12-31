import { ConsultationOfferStatus, ConsultationRequestStatus, MentalHealthAppointmentStatus, type Prisma } from "@prisma/client";
import { logger } from "./logger";
import { prisma } from "./prisma";

const DAY_MS = 86_400_000;
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

/** คืนจุดเริ่มต้นวันตามเวลา Asia/Bangkok สำหรับตัดรอบนัดหมาย */
export function getAsiaBangkokDayStart(now = new Date()): Date {
  // ไทยใช้ +07:00 ตลอดปี จึงคิดด้วยเลขได้ทันที ฟังก์ชันนี้ถูกเรียกทุกครั้งที่เปิดแดชบอร์ด
  const local = now.getTime() + BANGKOK_OFFSET_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS - BANGKOK_OFFSET_MS);
}

export const nextAppointmentDayStart = (now: Date) => new Date(getAsiaBangkokDayStart(now).getTime() + 86_400_000);

/** ย้ายนัดวันก่อนเข้าคิวรอบันทึกผล คงรายละเอียดและการแจ้งเตือนเดิม */
export async function markPastAppointmentsAwaitingOutcome(tx: Prisma.TransactionClient, now: Date) {
  const cutoff = getAsiaBangkokDayStart(now);
  const consultations = await tx.consultationRequest.updateManyAndReturn({
    where: { status: ConsultationRequestStatus.SCHEDULED, scheduledAt: { lt: cutoff } },
    data: { status: ConsultationRequestStatus.AWAITING_OUTCOME },
    select: { id: true },
  });
  if (consultations.length) {
    const ids = consultations.map(({ id }) => id);
    await tx.consultationScheduleOffer.updateMany({
      where: { requestId: { in: ids }, status: ConsultationOfferStatus.PENDING },
      data: { status: ConsultationOfferStatus.CANCELLED },
    });
  }
  const appointments = await tx.mentalHealthAppointment.updateManyAndReturn({
    where: { status: MentalHealthAppointmentStatus.SCHEDULED, scheduledAt: { lt: cutoff } },
    data: { status: MentalHealthAppointmentStatus.AWAITING_OUTCOME },
    select: { referralId: true },
  });
  const referralIds = appointments.flatMap(({ referralId }) => referralId ? [referralId] : []);
  if (referralIds.length) {
    await tx.mentalHealthScheduleOffer.updateMany({
      where: { referralId: { in: referralIds }, status: ConsultationOfferStatus.PENDING },
      data: { status: ConsultationOfferStatus.CANCELLED },
    });
  }
}

let completedDay = 0;
let running: Promise<void> | undefined;

/** รันงานวันละครั้งต่อ process และลองใหม่หากฐานข้อมูลยังบันทึกไม่สำเร็จ */
export async function ensureAppointmentDayCurrent() {
  const now = new Date();
  const day = getAsiaBangkokDayStart(now).getTime();
  if (completedDay >= day) return;
  if (running) {
    await running;
    if (completedDay >= day) return;
  }
  running = prisma.$transaction((tx) => markPastAppointmentsAwaitingOutcome(tx, now), { timeout: 20_000 })
    .then(() => { completedDay = day; })
    .finally(() => { running = undefined; });
  await running;
}

/** ตั้งงานเปลี่ยนสถานะนัดตามเที่ยงคืนไทย แม้ไม่มีผู้ใช้งานเปิดหน้า */
export function scheduleAppointmentRollover() {
  const tick = async () => {
    let retry = false;
    try {
      await ensureAppointmentDayCurrent();
    } catch {
      retry = true;
      logger.error("appointments.daily_rollover_failed");
    }
    const now = new Date();
    setTimeout(() => void tick(), retry ? 60_000 : nextAppointmentDayStart(now).getTime() - now.getTime()).unref();
  };
  void tick();
}
