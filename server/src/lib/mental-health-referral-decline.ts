import { AlertPriority, AlertStatus, AlertType, Role, type Prisma } from "@prisma/client";
import { activeRecipientWhere, findFollowUpStaff, recordFollowUp } from "./follow-up-notification";
import { studentUpdateEmail } from "./student-notification";

/** ผู้เชี่ยวชาญที่ยังใช้งานปฏิเสธครบทุกคนแล้ว หรือไม่มีผู้เชี่ยวชาญเหลืออยู่ */
export function everySpecialistDeclined(input: {
  activeExpertIds: readonly string[];
  declinedUserIds: readonly string[];
}): boolean {
  const active = [...new Set(input.activeExpertIds.filter(Boolean))];
  if (active.length === 0) {
    return true;
  }

  const declined = new Set(input.declinedUserIds.filter(Boolean));
  return active.every((id) => declined.has(id));
}

/** รวมรายการปฏิเสธเดิมกับผู้ใช้ที่เพิ่งปฏิเสธ (กันซ้ำ) — O(n) */
export function mergeDeclinedUserIds(
  existingDeclinedUserIds: readonly string[],
  nextUserId: string
): string[] {
  const merged = new Set(existingDeclinedUserIds.filter(Boolean));
  if (nextUserId) {
    merged.add(nextUserId);
  }
  return [...merged];
}

const askToCoordinate = "กรุณาโทรประสานทีมผู้เชี่ยวชาญ และติดต่อนักศึกษาระหว่างรอ";

/**
 * คืนเคสที่ไม่มีใครรับกลับเข้าคิวแทนการปิด ล้างการปฏิเสธเพื่อให้ผู้เชี่ยวชาญเปลี่ยนใจมารับได้
 * แล้วแจ้งผู้ส่ง เจ้าหน้าที่ และนักศึกษา ผู้เรียกต้องล็อกเคสไว้แล้ว และส่งอีเมลหลัง commit
 */
export async function returnDeclinedReferralToQueue(
  tx: Prisma.TransactionClient,
  referralId: string,
  actorUserId: string,
  now: Date,
): Promise<() => Promise<void>> {
  await tx.caseReferralDecline.deleteMany({ where: { referralId } });
  // คำขอที่ระบุผู้เชี่ยวชาญต้องเปิดให้ทั้งทีมเห็น
  await tx.caseReferral.updateMany({
    where: { id: referralId, requestedSpecialistId: { not: null }, openedToTeamAt: null },
    data: { openedToTeamAt: now },
  });
  const referral = await tx.caseReferral.findUniqueOrThrow({
    where: { id: referralId },
    select: { studentId: true, advisorId: true, isUrgent: true, student: { select: { name: true } } },
  });
  // รอบใหม่แทนที่รอบเดิม ไม่ให้แจ้งเตือนเรื่องเดียวกันสะสม
  await tx.alert.updateMany({
    where: {
      sourceType: "CaseReferral", sourceId: referralId, type: AlertType.ADVISOR_FOLLOW_UP, isEscalation: true,
      status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] },
    },
    data: { status: AlertStatus.CLOSED, closedAt: now },
  });

  const select = { id: true, email: true } as const;
  const [staff, sender, student] = await Promise.all([
    findFollowUpStaff(tx),
    referral.advisorId
      ? tx.user.findFirst({ where: { id: referral.advisorId, isActive: true }, select })
      : null,
    tx.user.findFirst({ where: { id: referral.studentId, ...activeRecipientWhere(Role.STUDENT) }, select }),
  ]);
  const coordinators = new Map([...staff, ...(sender ? [sender] : [])].map((user) => [user.id, user]));
  coordinators.delete(actorUserId);

  const alert = {
    actorUserId, studentId: referral.studentId, type: AlertType.ADVISOR_FOLLOW_UP,
    sourceType: "CaseReferral", sourceId: referralId,
  };
  const sends = [
    await recordFollowUp(tx, [...coordinators.values()], {
      ...alert,
      priority: referral.isUrgent ? AlertPriority.CRITICAL : AlertPriority.HIGH,
      title: `${referral.isUrgent ? "ด่วน: " : ""}ยังไม่มีผู้เชี่ยวชาญรับเคสของ ${referral.student.name}`,
      message: askToCoordinate,
      isEscalation: true,
    }, { subject: `[NUCare] ${referral.isUrgent ? "เคสด่วน" : "มีเคส"}ยังไม่มีผู้เชี่ยวชาญรับ`, text: askToCoordinate }),
    await recordFollowUp(tx, student ? [student] : [], {
      ...alert,
      title: "ยังไม่มีผู้เชี่ยวชาญรับคำขอของคุณ",
      message: "คำขอยังเปิดอยู่และทีมกำลังช่วยประสาน หากต้องการความช่วยเหลือทันที โทร 1323 หรือ 1669",
    }, studentUpdateEmail()),
  ];
  return async () => { await Promise.all(sends.map((send) => send())); };
}
