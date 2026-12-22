import type { Prisma } from "@prisma/client";

/** ยกเลิกนัดที่ยังไม่ถึงและข้อเสนอนัดของเคสที่กำลังปิด คืนจำนวนนัดที่ยกเลิก */
export async function cancelOpenAppointments(
  tx: Pick<Prisma.TransactionClient, "mentalHealthAppointment" | "mentalHealthScheduleOffer">,
  referralId: string,
  now: Date,
): Promise<number> {
  const { count } = await tx.mentalHealthAppointment.updateMany({
    where: { referralId, status: "SCHEDULED", scheduledAt: { gte: now } },
    data: { status: "CANCELLED", cancelledAt: now },
  });
  await tx.mentalHealthScheduleOffer.updateMany({
    where: { referralId, status: "PENDING" }, data: { status: "CANCELLED" },
  });
  return count;
}

const bangkokOffset = 7 * 60 * 60 * 1000;

/** รวมวันที่กับเวลานัดในเขตเวลาไทยและตรวจวันปฏิทิน */
export const buildScheduledAt = (date: string, time: string): Date | null => {
  const normalizedDate = date.trim();
  const normalizedTime = time.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)) {
    return null;
  }
  if (!/^\d{2}:\d{2}$/.test(normalizedTime)) {
    return null;
  }

  const scheduledAt = new Date(`${normalizedDate}T${normalizedTime}:00+07:00`);
  if (Number.isNaN(scheduledAt.getTime())) return null;
  const parts = splitScheduledAt(scheduledAt);
  return parts.date === normalizedDate && parts.time === normalizedTime ? scheduledAt : null;
};

/** แสดงวันและเวลาของนัดตามเวลาไทยทุกเครื่อง */
export const splitScheduledAt = (scheduledAt: Date): { date: string; time: string } => {
  const local = new Date(scheduledAt.getTime() + bangkokOffset).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
};

/** แปลงแถวนัดหมายในฐานข้อมูลเป็น DTO สำหรับพอร์ทัลสุขภาพจิต */
export const serializeMentalHealthAppointment = (appointment: {
  id: string;
  studentId: string;
  scheduledAt: Date;
  location: string;
  note: string | null;
  status: string;
  referralId: string | null;
  student: { name: string };
  mentalHealthUser: { name: string };
}) => {
  const { date, time } = splitScheduledAt(appointment.scheduledAt);

  return {
    id: appointment.id,
    studentId: appointment.studentId,
    studentName: appointment.student.name,
    date,
    time,
    location: appointment.location,
    note: appointment.note ?? "",
    status: appointment.status,
    referralId: appointment.referralId,
    scheduledAt: appointment.scheduledAt.toISOString(),
    providerName: appointment.mentalHealthUser.name,
  };
};
