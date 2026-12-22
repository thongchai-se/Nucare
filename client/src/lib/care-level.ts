export type CareLevel = "RED" | "ORANGE" | "YELLOW" | "GREEN";
export type StudentCareStatus = CareLevel | "BLUE" | "UNSET";

/** รอบที่เลือกได้ของแต่ละสี ต้องตรงกับ LEVEL_DAYS ใน server/src/lib/care-level.ts */
export const CARE_LEVELS: ReadonlyArray<{ level: CareLevel; hint: string; rounds: ReadonlyArray<{ days: number; label: string }> }> = [
  { level: "RED", hint: "ทุก 1-4 สัปดาห์", rounds: [7, 14, 21, 28].map((days) => ({ days, label: `${days / 7} สัปดาห์` })) },
  { level: "ORANGE", hint: "ทุก 1-2 เดือน", rounds: [30, 60].map((days) => ({ days, label: `${days / 30} เดือน` })) },
  { level: "YELLOW", hint: "ทุก 3 เดือน", rounds: [{ days: 90, label: "3 เดือน" }] },
  { level: "GREEN", hint: "ดูแลตามปกติ", rounds: [] },
];

export const CARE_STATUS: Record<StudentCareStatus, { label: string; dot: string }> = {
  RED: { label: "แดง", dot: "bg-red-600" },
  ORANGE: { label: "ส้ม", dot: "bg-orange-500" },
  YELLOW: { label: "เหลือง", dot: "bg-yellow-400" },
  GREEN: { label: "เขียว", dot: "bg-emerald-600" },
  BLUE: { label: "ฟ้า · ปิดเคสแล้ว", dot: "bg-sky-500" },
  UNSET: { label: "ยังไม่เลือกสี", dot: "border border-slate-500 bg-white" },
};

/** ความหมายของสี: ควรติดตามบ่อยแค่ไหน สีฟ้าและยังไม่เลือกสีมีความหมายในชื่ออยู่แล้ว */
export const careStatusHint = (status: StudentCareStatus): string | null =>
  CARE_LEVELS.find(({ level }) => level === status)?.hint ?? null;

/** สีของเคสเดียว เคสที่ปิดแล้วเป็นสีฟ้าเสมอ */
export function caseCareStatus(status: "PENDING" | "ACCEPTED" | "CLOSED", level?: CareLevel | null): StudentCareStatus {
  if (status === "CLOSED") return "BLUE";
  return (status === "ACCEPTED" && level) || "UNSET";
}

const bangkokDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" });
const dayNumber = (value: Date) => Date.parse(bangkokDay.format(value)) / 86_400_000;
const thaiDate = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeZone: "Asia/Bangkok" });

/** ข้อความกำหนดติดตาม นับเป็นวันตามเวลาไทย */
export function describeFollowUpDue(dueAt: string | null | undefined, now = new Date()): { text: string; due: boolean } | null {
  if (!dueAt) return null;
  const date = new Date(dueAt);
  const days = dayNumber(date) - dayNumber(now);
  if (days < 0) return { text: `เลยกำหนดติดตาม ${-days} วัน`, due: true };
  return days === 0 ? { text: "ครบกำหนดติดตามวันนี้", due: true } : { text: `ติดตามครั้งถัดไป ${thaiDate.format(date)}`, due: false };
}
