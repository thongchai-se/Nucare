import { ReferralStatus, ReferralTarget, type Prisma } from "@prisma/client";

export type WelfareClaimDecision =
  | { ok: true; alreadyOwner: boolean }
  | { ok: false; message: string };

/**
 * ตรวจว่าบุคลากรกองพัฒนารับช่วงเคสที่กำลังประสานได้หรือไม่
 * — อนุญาตเมื่อสถานะ ACCEPTED และยังไม่ใช่เจ้าของคนปัจจุบัน
 */
export function decideWelfareClaim(
  status: ReferralStatus,
  acceptedByUserId: string | null | undefined,
  actorUserId: string
): WelfareClaimDecision {
  if (status !== ReferralStatus.ACCEPTED) {
    return { ok: false, message: "รับช่วงได้เฉพาะเคสที่กำลังดูแล" };
  }
  if (acceptedByUserId === actorUserId) {
    return { ok: true, alreadyOwner: true };
  }
  return { ok: true, alreadyOwner: false };
}

export const HELD_BY_OTHER_MESSAGE = "นักศึกษาคนนี้มีผู้ดูแลอยู่แล้ว เรื่องเพิ่มรับได้เฉพาะผู้ดูแลเดิม";

/** เคสของนักศึกษาคนนี้ที่คนอื่นกำลังดูแล (ไม่ระบุเจ้าของถือว่าเป็นของคนอื่น) ถ้ามี ผู้เรียกรับเรื่องเพิ่มไม่ได้ */
export const heldByOtherWhere = (studentId: string, actorUserId: string) => ({
  studentId,
  target: ReferralTarget.STUDENT_DEVELOPMENT,
  status: ReferralStatus.ACCEPTED,
  OR: [{ acceptedByUserId: null }, { acceptedByUserId: { not: actorUserId } }],
}) satisfies Prisma.CaseReferralWhereInput;

type HeldRow = {
  status: ReferralStatus;
  acceptedByUserId: string | null;
  acceptedBy: { name: string } | null;
  student: { id: string };
};
export type CaseHolder = { name: string; mine: boolean };

/** ผู้ดูแลปัจจุบันของนักศึกษาแต่ละคน ใช้บอกบนเรื่องที่รอรับว่าใครรับได้ คนอื่นมาก่อนตัวเองให้ตรงกับการกันรับซ้อน */
export function holdersByStudent(rows: readonly HeldRow[], actorUserId: string): Map<string, CaseHolder> {
  const holders = new Map<string, CaseHolder>();
  for (const row of rows) {
    if (row.status !== ReferralStatus.ACCEPTED) continue;
    const mine = row.acceptedByUserId === actorUserId;
    if (!holders.has(row.student.id) || !mine) {
      holders.set(row.student.id, { name: row.acceptedBy?.name ?? "เจ้าหน้าที่คนอื่น", mine });
    }
  }
  return holders;
}
