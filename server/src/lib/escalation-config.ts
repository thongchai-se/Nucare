import type { Prisma } from "@prisma/client";

export const HOUR_MS = 60 * 60 * 1000;
/** จำนวนครั้งสูงสุดที่เตือนเรื่องเดิม */
export const MAX_REMINDERS = 3;

/** ครบเวลาเตือนเมื่อนับจากวันที่สร้างหรือการเตือนครั้งล่าสุด และยังไม่ครบจำนวนครั้ง */
export function isReminderDue(
  item: { createdAt: Date; escalationCount: number; lastEscalatedAt: Date | null },
  intervalMs: number,
  now: Date,
): boolean {
  return item.escalationCount < MAX_REMINDERS
    && (item.lastEscalatedAt ?? item.createdAt).getTime() + intervalMs <= now.getTime();
}

/** เงื่อนไขแจ้งเตือนที่ยังเตือนได้อีก ใช้คู่กับการตรวจอายุของเรื่อง */
export function reminderDueWhere(cutoff: Date) {
  return {
    escalationCount: { lt: MAX_REMINDERS },
    OR: [{ lastEscalatedAt: null }, { lastEscalatedAt: { lte: cutoff } }],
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
