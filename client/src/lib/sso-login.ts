import { getSafeNextPath } from "./auth-routes";

const NEXT_PATH_KEY = "nucare:sso-next";
export const SSO_START_PATH = "/api/auth/sso/start";

export type LoginOptions = { password: boolean; sso: boolean };

const messages = new Map([
  ["failed", "เข้าสู่ระบบด้วย KKU SSO ไม่ได้ กรุณาลองใหม่ หากยังไม่ได้ให้ติดต่อผู้ดูแลระบบของคณะ"],
  ["unavailable", "เชื่อมต่อ KKU SSO ไม่ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง"],
  ["requested", "บัญชีนี้ยังไม่มีใน NU CARE เราส่งคำขอให้ผู้ดูแลระบบแล้ว เข้าสู่ระบบได้หลังได้รับอนุมัติ"],
  ["declined", "คำขอเข้าใช้ไม่ได้รับอนุมัติ หากคิดว่าเป็นความผิดพลาด กรุณาติดต่อผู้ดูแลระบบของคณะ"],
  ["cancelled", "ยกเลิกการเข้าสู่ระบบแล้ว"],
  ["limited", "ลองเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่"],
]);

/** แปลงรหัสผลลัพธ์จาก URL เป็นข้อความที่กำหนดไว้ รหัสอื่นไม่แสดงอะไร */
export const getSsoErrorMessage = (status: string | null): string => (status && messages.get(status)) || "";

/** จำปลายทางไว้ในแท็บนี้ระหว่างไปหน้าผู้ให้บริการ เพราะเซิร์ฟเวอร์ไม่รับปลายทางจากคำขอ */
export function rememberSsoNextPath(nextPath: string | null, storage: Storage): void {
  const next = getSafeNextPath(nextPath);
  if (next) storage.setItem(NEXT_PATH_KEY, next);
  else storage.removeItem(NEXT_PATH_KEY);
}

/** อ่านปลายทางครั้งเดียวและตรวจซ้ำก่อนใช้ */
export function takeSsoNextPath(storage: Storage): string | null {
  const next = getSafeNextPath(storage.getItem(NEXT_PATH_KEY));
  storage.removeItem(NEXT_PATH_KEY);
  return next;
}
