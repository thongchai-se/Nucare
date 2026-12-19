export const HOUR_MS = 60 * 60 * 1000;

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
    referral: hours("REFERRAL_ESCALATION_HOURS", 24),
    urgentReferral: hours("URGENT_REFERRAL_ESCALATION_HOURS", 4),
  };
}
