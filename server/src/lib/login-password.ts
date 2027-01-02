import { createHash, timingSafeEqual } from "node:crypto";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { getAssignedRoles } from "./roles";

type PasswordAccount = {
  role: Role;
  additionalRoles?: Role[] | null;
  studentId: string | null;
  email: string | null;
  password: string | null;
};

const PREFIX = "Nu";

/**
 * รหัสผ่านตามรูปแบบที่คณะกำหนดระหว่างรอ KKU SSO
 * นักศึกษาใช้ Nu ตามด้วยรหัสนักศึกษาไม่มีขีด บุคลากรใช้ Nu ตามด้วยอีเมล คืน null เมื่อบัญชีไม่มีข้อมูลนั้น
 */
export function standardPassword({ role, studentId, email }: Pick<PasswordAccount, "role" | "studentId" | "email">): string | null {
  const digits = role === Role.STUDENT ? studentId?.replace(/\D/g, "") : undefined;
  const suffix = digits || email?.trim().toLowerCase();
  return suffix ? `${PREFIX}${suffix}` : null;
}

const digest = (value: string) => createHash("sha256").update(value).digest();
/** ตัวพิมพ์ใหญ่เล็กในอีเมลไม่มีความหมาย แป้นมือถือมักขึ้นต้นด้วยตัวใหญ่ให้เอง */
const normalize = (value: string) => value.startsWith(PREFIX) ? `${PREFIX}${value.slice(PREFIX.length).toLowerCase()}` : value;

/** บัญชีที่มีสิทธิ์ผู้ดูแลระบบใช้รหัสผ่านที่ตั้งไว้เท่านั้น บัญชีอื่นใช้รหัสตามรูปแบบ */
export async function isLoginPasswordValid(account: PasswordAccount, input: string): Promise<boolean> {
  if (getAssignedRoles(account).includes(Role.ADMIN)) {
    return Boolean(account.password) && bcrypt.compare(input, account.password!);
  }
  const expected = standardPassword(account);
  return expected !== null && timingSafeEqual(digest(expected), digest(normalize(input)));
}
