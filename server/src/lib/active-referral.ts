import { ReferralStatus, ReferralTarget } from "@prisma/client";
import { referralTargetLabel } from "./referral-labels";

export const ACTIVE_REFERRAL_STATUSES: ReferralStatus[] = [
  ReferralStatus.PENDING,
  ReferralStatus.ACCEPTED,
];

/** เคสส่งต่อที่ยังเปิดอยู่ (รอรับเคสหรือกำลังติดตาม) — ห้ามสร้างซ้ำใน target เดียวกัน */
export function isActiveReferralStatus(status: ReferralStatus): boolean {
  return status === ReferralStatus.PENDING || status === ReferralStatus.ACCEPTED;
}

/** สถานะของเคสเดิมที่กันการส่งเรื่องใหม่ งานพัฒนานักศึกษารับเรื่องเพิ่มได้เมื่อเรื่องก่อนมีผู้รับแล้ว โดยผู้ดูแลเดิมเป็นผู้รับต่อ */
export function blockingReferralStatuses(target: ReferralTarget): ReferralStatus[] {
  return target === ReferralTarget.STUDENT_DEVELOPMENT ? [ReferralStatus.PENDING] : ACTIVE_REFERRAL_STATUSES;
}

/** ข้อความปฏิเสธเมื่อมีเคสเปิดอยู่แล้วใน target เดียวกัน */
export function activeReferralConflictMessage(
  status: ReferralStatus,
  target?: ReferralTarget
): string {
  const targetLabel = target ? referralTargetLabel(target) : "ปลายทางนี้";
  // ใช้ชื่อสถานะเดียวกันทุกปลายทาง ให้ทีมที่รับเคสเห็นคำเดียวกัน
  const label = status === ReferralStatus.ACCEPTED ? "กำลังดูแล" : "รอรับเคส";
  return `นักศึกษาคนนี้มีเคส${targetLabel}ที่${label}อยู่แล้ว ไม่สามารถส่งต่อซ้ำได้`;
}

/** ข้อความเดียวกันในคำที่หน้าที่ปรึกษาใช้ */
export function advisorReferralConflictMessage(status: ReferralStatus, target: ReferralTarget): string {
  const label = status === ReferralStatus.ACCEPTED ? "กำลังดูแล" : "รอรับเรื่อง";
  return `นักศึกษาคนนี้มีเรื่องที่${referralTargetLabel(target)}${label}อยู่แล้ว จึงส่งต่อซ้ำไม่ได้`;
}

/** อนุญาตให้มี referral คนละ target พร้อมกันได้ — ชนเฉพาะ target เดียวกัน */
export function shouldBlockReferralForTarget(input: {
  existingTarget: ReferralTarget;
  requestedTarget: ReferralTarget;
}): boolean {
  return input.existingTarget === input.requestedTarget;
}
