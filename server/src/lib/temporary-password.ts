import { randomBytes } from "crypto";

/** สร้างรหัสผ่านชั่วคราวแบบสุ่ม — ไม่คาดเดาจากรหัสนิสิต/อีเมล */
export function createTemporaryPassword(): string {
  let password: string;
  do {
    password = randomBytes(18).toString("base64url");
  } while (password.startsWith("-"));
  return password;
}
