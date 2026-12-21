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
