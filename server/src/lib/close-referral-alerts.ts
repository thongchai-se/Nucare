import { AlertStatus, AlertType } from "@prisma/client";
import { prisma } from "./prisma";

/** ปิดแจ้งเตือนรอรับเคสของทั้งทีมและของผู้ส่งเมื่อเคสถูกรับหรือปิดแล้ว */
export async function closeReferralReceivedAlerts(referralId: string): Promise<number> {
  const result = await prisma.alert.updateMany({
    where: buildCloseReferralAlertWhere(referralId),
    data: {
      status: AlertStatus.CLOSED,
      closedAt: new Date(),
    },
  });
  return result.count;
}

/** เงื่อนไขแจ้งเตือนรอรับเคส ฝั่งผู้ส่งมีเฉพาะการเตือนซ้ำ ความคืบหน้าอื่นต้องไม่ถูกปิด */
export function buildCloseReferralAlertWhere(referralId: string) {
  return {
    sourceType: "CaseReferral" as const,
    sourceId: referralId,
    OR: [
      { type: AlertType.REFERRAL_RECEIVED },
      { type: AlertType.ADVISOR_FOLLOW_UP, isEscalation: true },
    ],
    status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] },
  };
}
