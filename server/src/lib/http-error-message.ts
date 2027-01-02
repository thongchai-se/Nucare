/** ข้อความ error เริ่มต้นเมื่อระบบล้มเหลวแบบไม่ระบุสาเหตุ */
export const FRIENDLY_INTERNAL_ERROR = "ระบบมีปัญหาชั่วคราว กรุณาลองใหม่อีกครั้ง";

/** ข้อความเมื่อ body / ไฟล์ใหญ่เกินที่รับได้ */
export const FRIENDLY_PAYLOAD_TOO_LARGE =
  "ไฟล์หรือข้อมูลที่ส่งมีขนาดใหญ่เกินไป กรุณาเลือกรูปไม่เกิน 2 MB แล้วลองใหม่";

/** ข้อความเมื่อคำขอผิดรูปแบบ เช่น JSON ไม่สมบูรณ์ */
export const FRIENDLY_BAD_REQUEST = "ข้อมูลที่ส่งไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง";

/** ใช้คำแนะนำที่ฟอร์มกำหนดเอง ส่วนข้อผิดพลาดรูปแบบข้อมูลใช้ข้อความสำรองสำหรับผู้ใช้ */
export function resolveFormValidationMessage(issues: readonly { code: string; message: string }[], fallback: string): string {
  return issues.find((issue) => issue.code === "custom")?.message ?? fallback;
}

type BodyParserLikeError = {
  type?: string;
  status?: number;
  statusCode?: number;
  name?: string;
  message?: string;
  expose?: boolean;
};

/** ตรวจว่าเป็น error จาก body-parser เมื่อ payload ใหญ่เกิน limit */
export function isPayloadTooLargeError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as BodyParserLikeError;
  if (err.type === "entity.too.large") {
    return true;
  }
  if (err.name === "PayloadTooLargeError") {
    return true;
  }
  const status = err.status ?? err.statusCode;
  if (status === 413) {
    return true;
  }
  return typeof err.message === "string" && /request entity too large/i.test(err.message);
}

/**
 * สถานะ 4xx ของ error ที่ Express หรือ body-parser สร้างเพราะคำขอผิดรูปแบบ คืน null เมื่อเป็นความผิดของระบบเอง
 * ใช้เฉพาะ error ที่ระบุว่าเปิดเผยได้ เพื่อไม่ให้ error ภายในที่มี status ติดมาถูกนับเป็นความผิดของผู้ใช้
 */
function clientErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const err = error as BodyParserLikeError;
  const status = err.status ?? err.statusCode;
  const fromRequest = err.expose === true || error instanceof URIError;
  return fromRequest && status !== undefined && status >= 400 && status < 500 ? status : null;
}

/**
 * แปลง error ที่ไม่ถูกจับใน route ให้เป็น { status, message } ภาษาคนอ่าน
 * ไม่เปิดเผย stack หรือศัพท์เทคนิคต่อผู้ใช้
 */
export function resolveUnhandledHttpError(error: unknown): { status: number; message: string } {
  if (isPayloadTooLargeError(error)) {
    return { status: 413, message: FRIENDLY_PAYLOAD_TOO_LARGE };
  }
  const status = clientErrorStatus(error);
  return status === null
    ? { status: 500, message: FRIENDLY_INTERNAL_ERROR }
    : { status, message: FRIENDLY_BAD_REQUEST };
}
