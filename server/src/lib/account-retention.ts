import { ACTIVE_CONSULTATION_STATUSES } from "./active-consultation";
import type { Prisma } from "@prisma/client";
import { Role } from "@prisma/client";

export const ACCOUNT_RETENTION_YEARS = 2;
const UPCOMING_DELETION_DAYS = 30;

const addUtcYears = (date: Date, years: number): Date => {
  const result = new Date(date);
  result.setUTCFullYear(result.getUTCFullYear() + years);
  return result;
};

/** บันทึกวันปิดเฉพาะตอนเปลี่ยนจากเปิดเป็นปิด การแก้บัญชีที่ปิดอยู่จึงไม่เลื่อนกำหนดลบ */
export function accountStatusData(isActive: boolean, wasActive = true, now = new Date()) {
  if (isActive) return { isActive, deactivatedAt: null };
  return wasActive ? { isActive, deactivatedAt: now } : { isActive };
}

/** วันที่บัญชีนักศึกษาที่ปิดอยู่จะครบกำหนดลบ */
export function scheduledDeletionDate(account: { role: Role; isActive: boolean; deactivatedAt?: Date | null }): Date | null {
  if (account.role !== Role.STUDENT || account.isActive || !account.deactivatedAt) return null;
  return addUtcYears(account.deactivatedAt, ACCOUNT_RETENTION_YEARS);
}

/** เวลาปิดบัญชีล่าสุดที่ครบกำหนดแล้ว ณ เวลาที่ระบุ */
export const accountRetentionCutoff = (now = new Date()): Date => addUtcYears(now, -ACCOUNT_RETENTION_YEARS);

/** บัญชีที่จะครบกำหนดภายใน 30 วัน รวมบัญชีที่เลยกำหนดแต่ยังรอปิดเคส */
export function upcomingDeletionWhere(now = new Date()): Prisma.UserWhereInput {
  const horizon = new Date(now.getTime() + UPCOMING_DELETION_DAYS * 86_400_000);
  return { ...studentOnlyInactive, deactivatedAt: { lte: accountRetentionCutoff(horizon) } };
}

/** บัญชีที่เป็นนักศึกษาอย่างเดียว ไม่มีบทบาทบุคลากร */
export const studentOnlyWhere = {
  role: Role.STUDENT, additionalRoles: { isEmpty: true }, employeeId: null,
} satisfies Prisma.UserWhereInput;

const studentOnlyInactive = { ...studentOnlyWhere, isActive: false } satisfies Prisma.UserWhereInput;

/** ไม่มีคำขอปรึกษา นัดหมาย เคสส่งต่อ หรือเคสฉุกเฉินค้างอยู่ */
export const noOpenCareWhere = {
  studentConsultationRequests: { none: { status: { in: ACTIVE_CONSULTATION_STATUSES } } },
  mentalHealthAppointmentsAsStudent: { none: { status: "SCHEDULED" } },
  studentReferrals: { none: { status: { not: "CLOSED" } } },
  studentEmergencyCases: { none: { status: { not: "RESOLVED" } } },
} satisfies Prisma.UserWhereInput;

/** ลบได้เฉพาะบัญชีนักศึกษาที่ปิดครบกำหนดและไม่มีเคสหรือนัดค้าง บัญชีที่ไม่มีวันปิดจะไม่ถูกเลือก */
export function expiredStudentAccountWhere(cutoff: Date): Prisma.UserWhereInput {
  return {
    ...studentOnlyInactive,
    deactivatedAt: { lte: cutoff },
    ...noOpenCareWhere,
  };
}
