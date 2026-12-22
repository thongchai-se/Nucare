import type { Prisma } from "@prisma/client";

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
/** จำนวนครั้งที่เตือนถี่ตามเวลาของแต่ละเรื่อง หลังจากนั้นเตือนทุกสัปดาห์จนกว่าจะมีคนรับ */
export const MAX_REMINDERS = 3;
export const WEEKLY_REMINDER_MS = 7 * DAY_MS;

/** ช่วงรอก่อนเตือนครั้งถัดไป */
export function nextReminderInterval(escalationCount: number, intervalMs: number): number {
  return escalationCount < MAX_REMINDERS ? intervalMs : Math.max(intervalMs, WEEKLY_REMINDER_MS);
}

/** ครบเวลาเตือนเมื่อนับจากวันที่สร้างหรือการเตือนครั้งล่าสุด */
export function isReminderDue(
  item: { createdAt: Date; escalationCount: number; lastEscalatedAt: Date | null },
  intervalMs: number,
  now: Date,
): boolean {
  return (item.lastEscalatedAt ?? item.createdAt).getTime()
    + nextReminderInterval(item.escalationCount, intervalMs) <= now.getTime();
}

/** เงื่อนไขแจ้งเตือนที่ยังเตือนได้อีก ใช้คู่กับการตรวจอายุของเรื่อง */
export function reminderDueWhere(intervalMs: number, now: Date) {
  const before = (count: number) => ({ lte: new Date(now.getTime() - nextReminderInterval(count, intervalMs)) });
  return {
    OR: [
      { lastEscalatedAt: null },
      { escalationCount: { lt: MAX_REMINDERS }, lastEscalatedAt: before(0) },
      { escalationCount: { gte: MAX_REMINDERS }, lastEscalatedAt: before(MAX_REMINDERS) },
    ],
  } satisfies Prisma.AlertWhereInput;
}

/** ตรวจทุกค่าก่อนเริ่มระบบ ไม่ยอมรับเศษทศนิยมหรือข้อความต่อท้าย */
export function escalationHours(env: NodeJS.ProcessEnv = process.env) {
  function hours(key: string, fallback: number): number {
    const raw = env[key]?.trim() ?? String(fallback);
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || value < 1 || value > 168) {
      throw new Error(`${key} must be an integer between 1 and 168`);
    }
    return value;
  }
  return {
    highRisk: hours("HIGH_RISK_ESCALATION_HOURS", 24),
    specialist: hours("SPECIALIST_REQUEST_ESCALATION_HOURS", 24),
    consultation: hours("CONSULTATION_ESCALATION_HOURS", 24),
    referral: hours("REFERRAL_ESCALATION_HOURS", 24),
    urgentReferral: hours("URGENT_REFERRAL_ESCALATION_HOURS", 4),
  };
}
