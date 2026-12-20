import { getLoginOptions } from "./sso";

type IssuedCredential = { temporaryPassword?: string; onboardingHint: string };

/** ส่งรหัสผ่านชั่วคราวให้ผู้ดูแลเฉพาะเมื่อผู้ใช้ล็อกอินด้วยรหัสผ่านได้ โหมด SSO อย่างเดียวไม่ส่งรหัสที่ใช้ไม่ได้ */
export const issuedCredential = (temporaryPassword: string): IssuedCredential =>
  getLoginOptions().password
    ? { temporaryPassword, onboardingHint: "ส่งรหัสผ่านชั่วคราวให้ผู้ใช้ครั้งเดียว ระบบจะให้เปลี่ยนเมื่อเข้าสู่ระบบครั้งแรก" }
    : { onboardingHint: ssoOnboardingHint };

const ssoOnboardingHint = "ผู้ใช้เข้าสู่ระบบด้วย KKU SSO";

/** คำแนะนำหลังนำเข้าหลายบัญชี */
export const importOnboardingHint = (): string =>
  getLoginOptions().password
    ? "บัญชีใหม่ได้รหัสผ่านชั่วคราวแบบสุ่ม ระบบจะให้เปลี่ยนเมื่อเข้าสู่ระบบครั้งแรก"
    : ssoOnboardingHint;
