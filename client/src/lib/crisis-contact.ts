export type CrisisOutcome = "SAFE" | "FALSE_ALARM" | "UNREACHABLE";

/** ผลการติดต่อล่าสุดหลังแชท AI พบข้อความวิกฤต */
export type CrisisContactSummary = {
  outcome: CrisisOutcome | "CASE_OPENED";
  at: string;
  by: string | null;
  unreachableCount: number;
};

/** ข้อมูลที่ใช้ติดต่อนักศึกษาที่ต้องช่วยโดยเร็ว */
export type UrgentStudent = {
  id: string; name: string; studentId: string | null; year: string; phone: string | null; guardianPhone: string | null; email: string;
};

/** แชท AI พบข้อความวิกฤตและยังไม่มีใครบันทึกผล */
export type CrisisSignal = {
  id: string;
  createdAt: string;
  student: UrgentStudent;
  occurrenceCount: number;
  lastDetectedAt: string;
  contact: CrisisContactSummary | null;
  hasOpenCase: boolean;
  caseOwnerName: string | null;
  acknowledgedBy: string[];
};

type Signal = { code: string; occurrenceCount: number; lastDetectedAt: string; resolvedAt?: string | null };

export const CRISIS_OUTCOMES: { value: CrisisOutcome; label: string; hint: string }[] = [
  { value: "SAFE", label: "ติดต่อแล้ว ปลอดภัย", hint: "ปิดเรื่องนี้ให้ทุกคน และเอาป้ายเร่งด่วนลง" },
  { value: "FALSE_ALARM", label: "เตือนผิด", hint: "ไม่ได้หมายถึงการทำร้ายตนเอง ปิดเรื่องนี้ให้ทุกคน" },
  { value: "UNREACHABLE", label: "ติดต่อไม่ได้", hint: "เรื่องยังค้างอยู่ให้ลองติดต่อใหม่" },
];

/** สัญญาณวิกฤตที่ยังไม่มีใครบันทึกผล ต้องใช้เงื่อนไขเดียวกับ hasCrisisWellnessSignal ฝั่ง server */
export function openCrisisSignal<T extends Signal>(signals: readonly T[] | undefined): T | null {
  return signals?.find(({ code, resolvedAt }) => code === "SELF_HARM_CRISIS" && !resolvedAt) ?? null;
}

/** จำนวนครั้งที่พบและครั้งล่าสุด */
export const crisisCountText = (
  signal: Pick<Signal, "occurrenceCount" | "lastDetectedAt">, formatDateTime: (value: string) => string,
): string => `พบ ${signal.occurrenceCount.toLocaleString("th-TH")} ครั้ง ล่าสุด ${formatDateTime(signal.lastDetectedAt)}`;

/** สิ่งที่เกิดขึ้นแล้วกับเรื่องนี้ ให้คนในทีมไม่ติดต่อซ้ำกัน */
export const urgentProgress = (
  { hasOpenCase, caseOwnerName, acknowledgedBy = [] }: { hasOpenCase: boolean; caseOwnerName: string | null; acknowledgedBy?: readonly string[] },
  showName: (name: string) => string,
): string[] => [
  hasOpenCase ? caseOwnerName ? `มีเคสอยู่แล้ว ผู้ดูแลคือ ${showName(caseOwnerName)}` : "มีเคสอยู่ในคิวรอรับ" : "",
  acknowledgedBy.length ? `${acknowledgedBy.map(showName).join(", ")} รับทราบแล้ว` : "",
].filter(Boolean);

const OUTCOME_TEXT = {
  SAFE: "ติดต่อแล้ว ปลอดภัย", FALSE_ALARM: "เตือนผิด", CASE_OPENED: "เปิดเคสแล้ว",
} as const;

/** ผลการติดต่อล่าสุด ใครบันทึก และเมื่อไร */
export function crisisContactText(contact: CrisisContactSummary, formatDateTime: (value: string) => string, showName = (name: string): string => name): string {
  const result = contact.outcome === "UNREACHABLE"
    ? `ติดต่อไม่ได้ ${contact.unreachableCount.toLocaleString("th-TH")} ครั้ง ล่าสุด`
    : OUTCOME_TEXT[contact.outcome];
  return [result, contact.by ? `โดย ${showName(contact.by)}` : "", formatDateTime(contact.at)].filter(Boolean).join(" ");
}
