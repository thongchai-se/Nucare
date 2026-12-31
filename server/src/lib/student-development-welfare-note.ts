import { ReferralStatus, ReferralTarget, type Prisma } from "@prisma/client";

/** ปิดเคสสวัสดิการควรมีเหตุผลสั้น ๆ เพื่อติดตามผล */
export function shouldRequireClosedReason(
  nextStatus: ReferralStatus,
  closedReason: string | undefined
): boolean {
  if (nextStatus !== ReferralStatus.CLOSED) {
    return false;
  }
  return !closedReason || closedReason.trim().length === 0;
}

/** ต่อบันทึกใหม่ท้ายของเดิม บันทึกตอนรับเคสและของผู้ดูแลคนก่อนจึงไม่ถูกทับ */
export function appendStaffNote(existing: string | null, next: string): string {
  return existing?.trim() ? `${existing.trim()}\n${next}` : next;
}

/** ล็อกเงื่อนไขผู้รับปัจจุบันเมื่อปิดเคสที่มีเจ้าของแล้ว */
export function welfareStatusUpdateWhere(
  id: string, status: ReferralStatus, actorUserId: string,
): Prisma.CaseReferralWhereInput {
  return {
    id,
    target: ReferralTarget.STUDENT_DEVELOPMENT,
    status,
    acceptedByUserId: status === ReferralStatus.ACCEPTED ? actorUserId : null,
  };
}
