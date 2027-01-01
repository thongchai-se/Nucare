import { AlertType, ReferralTarget } from "@prisma/client";
import { prisma } from "./prisma";
import { WELFARE_REFERRAL_LABEL } from "./student-development-case-view";
import { formatStudentIdForResponse } from "./user-format";

export type ReferralAlertPortalFields = {
  type: AlertType;
  sourceType: string | null;
  sourceId: string | null;
};

/**
 * ตัดสินว่าแจ้งเตือนควรโชว์ในพอร์ทัลปลายทางนี้หรือไม่ —
 * REFERRAL_RECEIVED ต้องชี้ CaseReferral ที่ target ตรงพอร์ทัล (กันบัญชีหลายบทบาท)
 */
export function keepAlertForReferralPortal(
  alert: ReferralAlertPortalFields,
  targetByReferralId: ReadonlyMap<string, ReferralTarget>,
  allowedTarget: ReferralTarget
): boolean {
  if (alert.type !== AlertType.REFERRAL_RECEIVED) {
    return true;
  }
  if (alert.sourceType !== "CaseReferral" || !alert.sourceId) {
    return false;
  }
  return targetByReferralId.get(alert.sourceId) === allowedTarget;
}

/** โหลด target ของ CaseReferral ตาม sourceId แล้วกรองรายการแจ้งเตือนให้เหลือเฉพาะปลายทางที่พอร์ทัลรับ */
export async function filterReferralAlertsForPortalTarget<T extends ReferralAlertPortalFields>(
  alerts: T[],
  allowedTarget: ReferralTarget
): Promise<T[]> {
  const referralIds: string[] = [];
  const seen = new Set<string>();
  for (const alert of alerts) {
    if (
      alert.type === AlertType.REFERRAL_RECEIVED &&
      alert.sourceType === "CaseReferral" &&
      alert.sourceId &&
      !seen.has(alert.sourceId)
    ) {
      seen.add(alert.sourceId);
      referralIds.push(alert.sourceId);
    }
  }

  if (referralIds.length === 0) {
    return alerts.filter((alert) => alert.type !== AlertType.REFERRAL_RECEIVED);
  }

  const rows = await prisma.caseReferral.findMany({
    where: { id: { in: referralIds } },
    select: { id: true, target: true },
  });
  const targetByReferralId = new Map(rows.map((row) => [row.id, row.target]));

  return alerts.filter((alert) =>
    keepAlertForReferralPortal(alert, targetByReferralId, allowedTarget)
  );
}

/** ปิดข้อความเหตุผลเดิมจากแจ้งเตือนเคสสวัสดิการ เหลือชื่อนักศึกษาให้รู้ว่าเป็นเรื่องของใคร เคสที่ถูกลบแล้วไม่มีชื่อ */
export async function redactWelfareReferralAlerts<T extends ReferralAlertPortalFields & { message: string }>(
  alerts: T[],
  db: Pick<typeof prisma, "caseReferral"> = prisma,
): Promise<T[]> {
  const referralIds = [...new Set(alerts.flatMap((alert) =>
    alert.sourceType === "CaseReferral" && alert.sourceId ? [alert.sourceId] : [],
  ))];
  const referrals = referralIds.length ? await db.caseReferral.findMany({
    where: { id: { in: referralIds } },
    select: { id: true, target: true, student: { select: { name: true, studentId: true } } },
  }) : [];
  const referralById = new Map(referrals.map((referral) => [referral.id, referral]));
  return alerts.map((alert) => {
    if (alert.sourceType !== "CaseReferral") return alert;
    const referral = referralById.get(alert.sourceId ?? "");
    if (referral && referral.target !== ReferralTarget.STUDENT_DEVELOPMENT) return alert;
    if (!referral) return { ...alert, message: WELFARE_REFERRAL_LABEL };
    const code = formatStudentIdForResponse(referral.student.studentId);
    return { ...alert, message: `${referral.student.name}${code ? ` (${code})` : ""} · ${WELFARE_REFERRAL_LABEL}` };
  });
}
