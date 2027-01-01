/**
 * ชื่อเจ้าหน้าที่ที่จะแสดง เป็น "คุณ" เมื่อคือผู้ที่กำลังใช้ระบบ ใช้กับการแสดงผลเท่านั้น
 * เทียบด้วยชื่อ จึงห้ามใช้ตัดสินสิทธิ์ ซึ่งต้องเทียบรหัสผู้ใช้เสมอ
 */
export function nameOrYou<T extends string | null | undefined>(name: T, viewerName: string | null | undefined): T | "คุณ" {
  const viewer = viewerName?.trim();
  return viewer && name?.trim() === viewer ? "คุณ" : name;
}
