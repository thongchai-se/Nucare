/**
 * คำเรียกระดับความเสี่ยงจากผลคัดกรอง ใช้ชุดเดียวทั้งระบบ
 * เพื่อให้อาจารย์ ทีมสุขภาพจิต งานพัฒนานักศึกษา และผู้บริหารเห็นคำเดียวกันเมื่อพูดถึงนักศึกษาคนเดียวกัน
 */
export const RISK_LABELS = {
  normal: "ปกติ",
  medium: "เสี่ยงปานกลาง",
  high: "เสี่ยงสูง",
  none: "ยังไม่ประเมิน",
} as const;

/** สีป้ายระดับความเสี่ยง ใช้ชุดเดียวทั้งระบบ (สีทึบ ตัวอักษรขาว อ่านง่าย) */
export const RISK_BADGE_CLASS = {
  normal: "bg-emerald-600 text-white",
  medium: "bg-amber-600 text-white",
  high: "bg-red-600 text-white",
  none: "bg-slate-600 text-white",
} as const;

export type RiskLevelKey = keyof typeof RISK_LABELS;

const ASSESSED_DATE_FORMAT = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "2-digit" });

/**
 * ข้อความสรุปการประเมินล่าสุดในรายชื่อ แสดงแค่วันที่ ไม่แสดงรหัสแบบประเมินหรือคะแนน
 * (ชื่อแบบประเมินและคะแนนดูได้ในหน้ารายละเอียดนักศึกษา)
 */
export function formatLastAssessed(value: string | null | undefined): string {
  if (!value) return "ยังไม่เคยประเมิน";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "ยังไม่เคยประเมิน";
  return `ประเมินเมื่อ ${ASSESSED_DATE_FORMAT.format(date)}`;
}

/** ลำดับความเร่งด่วนของระดับความเสี่ยง: เสี่ยงสูง → ปานกลาง → ยังไม่ประเมิน → ปกติ */
const RISK_PRIORITY: Record<RiskLevelKey, number> = { high: 0, medium: 1, none: 2, normal: 3 };

/** เทียบระดับความเสี่ยงเพื่อเรียงคนที่ต้องดูก่อนไว้บนสุด ค่าที่ไม่รู้จักถือเป็นปกติ */
export function compareRiskPriority(left: string | null | undefined, right: string | null | undefined): number {
  const rank = (value: string | null | undefined) => RISK_PRIORITY[(value ?? "normal") as RiskLevelKey] ?? RISK_PRIORITY.normal;
  return rank(left) - rank(right);
}

/**
 * เรียงคิวเคส: ด่วนก่อน → ความเสี่ยงสูงก่อน → รอนานที่สุดก่อน
 * ใช้กับคิวรอรับเคสของทีมสุขภาพจิต
 */
export function compareCaseQueue(
  left: { isUrgent: boolean; riskLevel?: string | null; createdAt: string },
  right: { isUrgent: boolean; riskLevel?: string | null; createdAt: string },
): number {
  return (
    Number(right.isUrgent) - Number(left.isUrgent) ||
    compareRiskPriority(left.riskLevel, right.riskLevel) ||
    new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()
  );
}
