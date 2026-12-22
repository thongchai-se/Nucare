/**
 * สร้างคีย์นับการล็อกอินผิดจาก IP และบัญชี
 * — รวมรูปแบบรหัสนักศึกษาที่มีหรือไม่มีขีดให้เป็นคีย์เดียว เพื่อไม่ให้สลับรูปแบบเพื่อเลี่ยงโควตา
 */
export const loginAttemptKey = (ip: string | undefined, body: unknown): string => {
  const raw = (body as { identifier?: unknown } | null | undefined)?.identifier;
  const identifier = typeof raw === "string" ? raw.trim().toLowerCase().slice(0, 120) : "";
  const digits = identifier.replace(/\D/g, "");
  // การค้นบัญชีใช้เฉพาะตัวเลขเมื่อไม่ใช่อีเมล จึงต้องรวมคีย์ด้วยกติกาเดียวกัน
  const account = digits.length === 10 && !identifier.includes("@") ? digits : identifier;
  return `${ip ?? "unknown"}|${account}`;
};
