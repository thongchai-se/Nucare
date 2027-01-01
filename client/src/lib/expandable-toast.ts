import { localizeApiMessage } from "./api-error";

export type ExpandableToastTone = "success" | "info" | "error" | "warning";

const fallbackToastTitle: Record<ExpandableToastTone, string> = {
  success: "เรียบร้อยแล้ว",
  info: "แจ้งเตือน",
  error: "ทำรายการไม่สำเร็จ",
  warning: "โปรดตรวจสอบ",
};

/** ระยะแสดงตามสิ่งที่ผู้ใช้ต้องอ่าน ผลสำเร็จสั้น ๆ หายเร็ว ส่วนปัญหาต้องมีเวลาอ่านวิธีแก้ */
const TOAST_DURATION_MS: Record<ExpandableToastTone, number> = { success: 5_000, info: 8_000, warning: 15_000, error: 15_000 };
/** ใช้กับข้อมูลที่แสดงครั้งเดียว เช่น รหัสผ่านชั่วคราว ต้องให้ผู้ใช้ปิดเอง */
export const TOAST_STAY_OPEN = 0;

export const toastDurationMs = (tone: ExpandableToastTone, hasDetail: boolean): number =>
  hasDetail ? Math.max(TOAST_DURATION_MS[tone], TOAST_DURATION_MS.info) : TOAST_DURATION_MS[tone];

/** แปลงเวลาที่เหลือเป็นวินาทีสำหรับข้อความนับถอยหลัง */
export function formatToastCountdownSeconds(remainingMs: number): number {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return 0;
  }
  return Math.ceil(remainingMs / 1000);
}

/** สัดส่วนแถบเวลาที่เดินไปแล้ว (0–1) — เต็มแล้วถึงเวลาปิด */
export function computeToastElapsedProgress(remainingMs: number, totalMs: number): number {
  if (!Number.isFinite(totalMs) || totalMs <= 0) {
    return 1;
  }
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return 1;
  }
  const elapsed = totalMs - remainingMs;
  return Math.min(1, Math.max(0, elapsed / totalMs));
}

/** จุดจบประโยคแรก ใช้แยกผลที่เกิดขึ้นออกจากสิ่งที่ต้องรู้หรือทำต่อ */
const SENTENCE_BREAKS = [/^(.+?) [—–-] (.+)$/s, /^(.+?) · (.+)$/s, /^(.+?(?:แล้ว|ไม่สำเร็จ|ไม่ได้))\s+(.+)$/s, /^(.+?)\s+(กรุณา.+)$/s];

/** แยกผลลัพธ์กับรายละเอียด โดยไม่ตัดกลางประโยค */
function splitToastMessage(message: string): { title: string; description: string } {
  const [first] = SENTENCE_BREAKS.map((pattern) => pattern.exec(message)).filter((match) => match !== null)
    .sort((left, right) => left[1].length - right[1].length);
  return first ? { title: first[1].trim(), description: first[2].trim() } : { title: message, description: "" };
}

/** จัดหัวข้อกับรายละเอียดของทุก toast ให้เป็นแบบเดียวกัน ไม่แสดงรายละเอียดที่ซ้ำกับหัวข้อ */
export function resolveToastContent(input: { title: string; description?: string | null; tone?: ExpandableToastTone }): {
  title: string;
  description: string;
  tone: ExpandableToastTone;
} {
  const tone = input.tone || "info";
  const title = localizeApiMessage(input.title, fallbackToastTitle[tone]);
  const detail = tone === "error" || tone === "warning"
    ? localizeApiMessage(input.description ?? "", "")
    : input.description?.trim() ?? "";
  if (detail) return { title, description: detail === title ? "" : detail, tone };
  return { ...splitToastMessage(title), tone };
}

/** ข้อความ toast ตามสถานะคำขอปรึกษาที่เพิ่งเปลี่ยน */
export function consultationStatusToastMessage(status: string): string {
  switch (status) {
    case "ACCEPTED":
      return "รับเรื่องแล้ว";
    case "SCHEDULED":
      return "ยืนยันนัดหมายแล้ว";
    case "CLOSED":
      return "ปิดเรื่องแล้ว";
    case "CANCELLED":
      return "ยกเลิกคำขอปรึกษาแล้ว";
    case "CANCEL_REQUESTED":
      return "รับคำขอยกเลิกจากนักศึกษาแล้ว";
    case "PENDING":
      return "ส่งคำขอปรึกษาแล้ว";
    default:
      return "บันทึกคำขอปรึกษาแล้ว";
  }
}
