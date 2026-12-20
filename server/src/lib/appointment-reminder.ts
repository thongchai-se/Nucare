import { AlertType, ConsultationRequestStatus, MentalHealthAppointmentStatus, type Prisma } from "@prisma/client";
import { getAsiaBangkokDayStart, nextAppointmentDayStart } from "./appointment-lifecycle";
import { HOUR_MS } from "./escalation-config";
import { recordFollowUp, type Recipient } from "./follow-up-notification";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { studentUpdateEmail } from "./student-notification";

/** เริ่มเตือน 8 โมงเช้าตามเวลาไทย ไม่ส่งอีเมลกลางดึก */
const SEND_FROM_HOUR = 8;
const BATCH = 100;

type Upcoming = {
  sourceType: "ConsultationRequest" | "MentalHealthAppointment";
  id: string;
  scheduledAt: Date;
  location: string | null;
  providerId: string;
  providerName: string;
  student: Recipient;
};

/** ช่วงของวันพรุ่งนี้ตามเวลาไทย คืน null เมื่อยังไม่ถึงเวลาเริ่มเตือน */
export function reminderWindow(now: Date): { gte: Date; lt: Date } | null {
  if (now.getTime() < getAsiaBangkokDayStart(now).getTime() + SEND_FROM_HOUR * HOUR_MS) return null;
  const gte = nextAppointmentDayStart(now);
  return { gte, lt: nextAppointmentDayStart(gte) };
}

const formatWhen = (date: Date) =>
  date.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });

const person = { select: { id: true, name: true } } as const;
const recipient = { select: { id: true, email: true } } as const;

/** อ่านนัดอีกครั้งหลังล็อก นัดที่เพิ่งยกเลิกหรือเลื่อนออกจากช่วงจะได้ null */
async function lockUpcoming(
  tx: Prisma.TransactionClient, sourceType: Upcoming["sourceType"], id: string, scheduledAt: { gte: Date; lt: Date },
): Promise<Upcoming | null> {
  if (sourceType === "ConsultationRequest") {
    await tx.$queryRaw`SELECT id FROM "ConsultationRequest" WHERE id = ${id} FOR UPDATE`;
    const item = await tx.consultationRequest.findFirst({
      where: { id, status: ConsultationRequestStatus.SCHEDULED, scheduledAt, student: { isActive: true } },
      select: { scheduledAt: true, scheduleLocation: true, teacher: person, student: recipient },
    });
    return item?.scheduledAt ? {
      sourceType, id, scheduledAt: item.scheduledAt, location: item.scheduleLocation,
      providerId: item.teacher.id, providerName: item.teacher.name, student: item.student,
    } : null;
  }
  await tx.$queryRaw`SELECT id FROM "MentalHealthAppointment" WHERE id = ${id} FOR UPDATE`;
  const item = await tx.mentalHealthAppointment.findFirst({
    where: { id, status: MentalHealthAppointmentStatus.SCHEDULED, scheduledAt, student: { isActive: true } },
    select: { scheduledAt: true, location: true, mentalHealthUser: person, student: recipient },
  });
  return item ? {
    sourceType, id, scheduledAt: item.scheduledAt, location: item.location,
    providerId: item.mentalHealthUser.id, providerName: item.mentalHealthUser.name, student: item.student,
  } : null;
}

/** ข้ามนัดที่นิสิตได้รับแจ้งไปแล้ววันนี้ ทั้งจากตัวเตือนเองและจากการเพิ่งนัด จึงรันซ้ำได้ */
async function claimReminder(
  tx: Prisma.TransactionClient, sourceType: Upcoming["sourceType"], id: string, window: { gte: Date; lt: Date }, now: Date,
) {
  const item = await lockUpcoming(tx, sourceType, id, window);
  if (!item) return null;
  const informed = await tx.alert.findFirst({
    where: {
      recipientUserId: item.student.id, type: AlertType.ADVISOR_FOLLOW_UP, sourceType, sourceId: id,
      createdAt: { gte: getAsiaBangkokDayStart(now) },
    },
    select: { id: true },
  });
  if (informed) return null;
  const location = item.location?.trim();
  return recordFollowUp(tx, [item.student], {
    actorUserId: item.providerId, studentId: item.student.id, type: AlertType.ADVISOR_FOLLOW_UP,
    title: "ใกล้ถึงวันนัดหมาย",
    message: `${formatWhen(item.scheduledAt)} กับ ${item.providerName}${location ? ` · ${location}` : ""}`,
    sourceType, sourceId: id,
  }, studentUpdateEmail());
}

/** เตือนนิสิตล่วงหน้าหนึ่งวัน ทั้งนัดอาจารย์และนัดผู้เชี่ยวชาญ นัดละหนึ่งครั้ง */
export async function remindUpcomingAppointments(now = new Date()): Promise<void> {
  const scheduledAt = reminderWindow(now);
  if (!scheduledAt) return;
  const page = (after?: string) => ({
    select: { id: true }, orderBy: { id: "asc" }, take: BATCH, ...(after ? { cursor: { id: after }, skip: 1 } : {}),
  }) as const;
  const sources = {
    ConsultationRequest: (after?: string) => prisma.consultationRequest.findMany({
      where: { status: ConsultationRequestStatus.SCHEDULED, scheduledAt }, ...page(after),
    }),
    MentalHealthAppointment: (after?: string) => prisma.mentalHealthAppointment.findMany({
      where: { status: MentalHealthAppointmentStatus.SCHEDULED, scheduledAt }, ...page(after),
    }),
  };
  for (const sourceType of ["ConsultationRequest", "MentalHealthAppointment"] as const) {
    let items = await sources[sourceType]();
    while (items.length) {
      for (const { id } of items) {
        try {
          const send = await prisma.$transaction((tx) => claimReminder(tx, sourceType, id, scheduledAt, now));
          await send?.();
        } catch {
          logger.error("appointment.reminder_failed");
        }
      }
      if (items.length < BATCH) break;
      items = await sources[sourceType](items.at(-1)?.id);
    }
  }
}
