export const HOUR_MS = 60 * 60 * 1000;

/** ตรวจค่าทั้งสองก่อนเริ่มระบบ ไม่ยอมรับเศษทศนิยมหรือข้อความต่อท้าย */
export function escalationHours(env: NodeJS.ProcessEnv = process.env) {
  function hours(key: string): number {
    const raw = env[key]?.trim() ?? "24";
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || value < 1 || value > 168) {
      throw new Error(`${key} must be an integer between 1 and 168`);
    }
    return value;
  }
  return {
    highRisk: hours("HIGH_RISK_ESCALATION_HOURS"),
    specialist: hours("SPECIALIST_REQUEST_ESCALATION_HOURS"),
  };
}
