import { isAxiosError } from "axios";

export const INVALID_LOGIN_CREDENTIALS = "ชื่อบัญชีหรือรหัสผ่านไม่ถูกต้อง";
const LOGIN_UNAVAILABLE = "ระบบเข้าสู่ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง";

/** แยกสถานะล็อกอินเพื่อให้ผู้ใช้แก้ปัญหาได้โดยไม่เผยรายละเอียดภายใน */
export function getLoginErrorMessage(error: unknown): string {
  if (!isAxiosError(error)) return LOGIN_UNAVAILABLE;
  switch (error.response?.status) {
    case 401:
      return INVALID_LOGIN_CREDENTIALS;
    case 403:
      return "ระบบไม่อนุญาตให้เข้าสู่ระบบจาก URL นี้ กรุณาตรวจสอบ URL ที่ใช้";
    case 429:
      return "ลองเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่";
    case undefined:
      return "เชื่อมต่อระบบเข้าสู่ระบบไม่ได้ กรุณาลองใหม่อีกครั้ง";
    default:
      return LOGIN_UNAVAILABLE;
  }
}
