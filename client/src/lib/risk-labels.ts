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
