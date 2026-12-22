import { ConsultationRequestStatus } from "@prisma/client";

export type ConsultationRescheduleExisting = {
  status: ConsultationRequestStatus;
  scheduledAt: Date | null;
  scheduleLocation: string | null;
  advisorNote: string | null;
};

export type ConsultationRescheduleNext = {
  scheduledAt: Date;
  scheduleLocation: string;
  advisorNote?: string | null;
};

export type ConsultationRescheduleError = {
  httpStatus: 400 | 409;
  message: string;
};

export type ConsultationRescheduleNotice = {
  label: string;
  title: string;
  detail: string;
  message: string;
};

const normalizeOptionalText = (value: string | null | undefined): string =>
  value?.trim() ?? "";

/** จัดรูปแบบวันเวลาตามเขตเวลา Asia/Bangkok สำหรับข้อความแจ้งเตือนนัดปรึกษา */
export function formatConsultationDateTime(date: Date): string {
  return date.toLocaleString("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Bangkok",
  });
}

/**
 * ตรวจสิทธิ์และเงื่อนไขการเลื่อนนัดคำขอปรึกษาของอาจารย์
 * คืน null เมื่อผ่าน หรือ { httpStatus, message } เมื่อไม่ผ่านเงื่อนไข
 */
export function validateConsultationReschedule(
  existing: ConsultationRescheduleExisting,
  next: ConsultationRescheduleNext,
  now: Date
): ConsultationRescheduleError | null {
  if (
    existing.status !== ConsultationRequestStatus.SCHEDULED ||
    !existing.scheduledAt ||
    existing.scheduledAt.getTime() <= now.getTime()
  ) {
    return {
      httpStatus: 409,
      message: "เลื่อนนัดได้ก่อนถึงเวลานัดเท่านั้น",
    };
  }

  const sameTime = existing.scheduledAt.getTime() === next.scheduledAt.getTime();
  const sameLocation =
    normalizeOptionalText(existing.scheduleLocation) ===
    normalizeOptionalText(next.scheduleLocation);
  const sameNote =
    normalizeOptionalText(existing.advisorNote) ===
    normalizeOptionalText(next.advisorNote);

  if (sameTime && sameLocation && sameNote) {
    return {
      httpStatus: 400,
      message: "ยังไม่ได้เปลี่ยนวันเวลา สถานที่ หรือหมายเหตุ",
    };
  }

  return null;
}

/** สร้างป้าย หัวข้อ และรายละเอียดแจ้งเตือนนิสิตหลังเลื่อนนัดหรือแก้รายละเอียดนัด */
export function buildConsultationRescheduleNotice(input: {
  topic: string;
  previousScheduledAt: Date;
  nextScheduledAt: Date;
  scheduleLocation: string;
}): ConsultationRescheduleNotice {
  const timeChanged =
    input.previousScheduledAt.getTime() !== input.nextScheduledAt.getTime();
  const location = input.scheduleLocation.trim();
  const newWhen = formatConsultationDateTime(input.nextScheduledAt);

  if (timeChanged) {
    const oldWhen = formatConsultationDateTime(input.previousScheduledAt);
    const label = "เลื่อนนัดแล้ว";
    const detail = `ย้ายจาก ${oldWhen} เป็น ${newWhen} · ${location}`;
    return {
      label,
      title: `อัปเดตคำขอปรึกษา: ${label}`,
      detail,
      message: `${input.topic} — ${detail}`,
    };
  }

  const label = "แก้ไขรายละเอียดนัด";
  const detail = `${newWhen} · ${location}`;
  return {
    label,
    title: `อัปเดตคำขอปรึกษา: ${label}`,
    detail,
    message: `${input.topic} — ${detail}`,
  };
}
