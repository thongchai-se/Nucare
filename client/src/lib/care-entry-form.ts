import type { CareLevel } from "./care-level";
import type { CareActivityType, CareProgress } from "./care-record";

export type CareEntryKind = "VISIT" | "CALL" | "UNREACHED";
export type CareEntryForm = {
  kind: CareEntryKind | null;
  sessionDate: string;
  activityType: CareActivityType;
  progress: CareProgress | "";
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
  confidentialNotes: string;
  symptoms: string;
  issue: string;
  /** สรุปหรือผลลัพธ์ที่แบ่งให้งานพัฒนานักศึกษา */
  outcome: string;
  note: string;
};

const REQUIRED: Record<CareEntryKind, [keyof CareEntryForm, string][]> = {
  VISIT: [
    ["subjective", "กรุณาบันทึกว่านักศึกษาเล่าอะไร"], ["objective", "กรุณาบันทึกสิ่งที่คุณสังเกต"], ["assessment", "กรุณาบันทึกสรุปของคุณ"],
    ["plan", "กรุณาบันทึกแผนต่อไป"], ["outcome", "กรุณาเขียนสรุปสั้นให้งานพัฒนานักศึกษา"],
  ],
  CALL: [["symptoms", "กรุณาบันทึกอาการ"], ["issue", "กรุณาบันทึกประเด็นติดตาม"], ["outcome", "กรุณาบันทึกผลลัพธ์"]],
  UNREACHED: [["outcome", "กรุณาบันทึกผลลัพธ์"]],
};

/** บอกช่องแรกที่ยังขาดของแบบที่เลือก คืนข้อความว่างเมื่อครบ */
export function missingCareField(form: CareEntryForm, level: CareLevel | null, today: string): string {
  if (!form.kind) return "กรุณาเลือกว่าครั้งนี้ทำอะไร";
  if (form.kind === "VISIT" && (!form.sessionDate || form.sessionDate > today)) return "กรุณาเลือกวันที่พบ ไม่เกินวันนี้";
  const missing = REQUIRED[form.kind].find(([field]) => !String(form[field]).trim());
  return missing?.[1] ?? (level ? "" : "กรุณาเลือกสีการติดตาม");
}
