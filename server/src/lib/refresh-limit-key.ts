import jwt from "jsonwebtoken";

/**
 * นับการต่ออายุเซสชันแยกตามบัญชี เพราะเครือข่ายมหาวิทยาลัยใช้ IP ขาออกร่วมกัน
 * — เชื่อเฉพาะ token ที่ลายเซ็นถูกต้อง คำขออื่นนับตาม IP จึงปลอมบัญชีเพื่อกินโควตาคนอื่นไม่ได้
 */
export const refreshLimitKey = (ip: string | undefined, token: unknown, secret: string | undefined): string => {
  if (typeof token === "string" && secret) {
    try {
      const payload = jwt.verify(token, secret);
      if (typeof payload !== "string" && typeof payload.userId === "string") return `user|${payload.userId}`;
    } catch {
      // token ไม่ถูกต้องหรือหมดอายุ ให้นับตาม IP
    }
  }
  return `ip|${ip ?? "unknown"}`;
};
