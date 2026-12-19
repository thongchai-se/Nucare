import { AlertStatus, AlertType, Prisma, ReferralStatus } from "@prisma/client";
import { prisma } from "./prisma";

/** ช่องทางที่บันทึกได้ รายการสุดท้ายเป็นความพยายามที่ยังไม่ถึงตัว จึงไม่นับว่าติดตามแล้ว */
export const UNREACHED_CONTACT = "ยังติดต่อไม่ได้";
export const SCREENING_CONTACT_TYPES = ["พบตัว", "โทรศัพท์", "ออนไลน์", UNREACHED_CONTACT] as const;

export type ScreeningFollowUpState = "WAITING" | "ACKNOWLEDGED" | "FOLLOWED_UP";

/**
 * เงื่อนไข SQL ว่ามีการติดตามจริงหลังผลนั้น: ปิดเรื่องพร้อมบันทึก มีบันทึกดูแล หรือมีเคสส่งต่อ
 * การกดรับทราบหรือปิดแจ้งเตือนโดยไม่มีบันทึกไม่นับ
 */
export function followedUpSql(group: { studentId: Prisma.Sql; sourceType: Prisma.Sql; sourceId: Prisma.Sql; since: Prisma.Sql }) {
  return Prisma.sql`(
    EXISTS (SELECT 1 FROM "Alert" n WHERE n.type = 'HIGH_RISK_SCREENING' AND n."studentId" = ${group.studentId}
      AND n."sourceType" = ${group.sourceType} AND n."sourceId" = ${group.sourceId}
      AND n.status = 'CLOSED' AND n."resolutionNote" IS NOT NULL)
    OR EXISTS (SELECT 1 FROM "CareRecord" c WHERE c."studentId" = ${group.studentId} AND c."createdAt" >= ${group.since}
      AND c."careType" <> ${UNREACHED_CONTACT})
    OR EXISTS (SELECT 1 FROM "CaseReferral" r WHERE r."studentId" = ${group.studentId}
      AND (r.status IN ('PENDING', 'ACCEPTED') OR (r."advisorId" IS NOT NULL AND r."createdAt" >= ${group.since})))
  )`;
}

/** รวมสัญญาณของผลหนึ่งรายการเป็นสถานะเดียวสำหรับคิว */
export function screeningFollowUpState(input: {
  submittedAt: Date;
  lastCareAt?: Date | null;
  lastReferralAt?: Date | null;
  hasActiveReferral: boolean;
  closedWithNote: boolean;
  acknowledged: boolean;
}): ScreeningFollowUpState {
  const after = (value?: Date | null) => Boolean(value && value >= input.submittedAt);
  if (input.hasActiveReferral || input.closedWithNote || after(input.lastCareAt) || after(input.lastReferralAt)) return "FOLLOWED_UP";
  return input.acknowledged ? "ACKNOWLEDGED" : "WAITING";
}

/** โหลดหลักฐานการติดตามของหลายผลด้วยจำนวนคำสั่งคงที่ */
export async function loadScreeningFollowUps(
  reviews: readonly { id: string; studentId: string; submittedAt: Date }[],
  acknowledgeAction: string,
  sourceType: string,
): Promise<Map<string, ScreeningFollowUpState>> {
  const ids = reviews.map(({ id }) => id);
  const studentIds = [...new Set(reviews.map(({ studentId }) => studentId))];
  const [care, referrals, active, alerts, acknowledgements, assignments] = await Promise.all([
    prisma.careRecord.groupBy({ by: ["studentId"], where: { studentId: { in: studentIds }, careType: { not: UNREACHED_CONTACT } }, _max: { createdAt: true } }),
    prisma.caseReferral.groupBy({
      by: ["studentId"], where: { studentId: { in: studentIds }, advisorId: { not: null } }, _max: { createdAt: true },
    }),
    prisma.caseReferral.findMany({
      where: { studentId: { in: studentIds }, status: { in: [ReferralStatus.PENDING, ReferralStatus.ACCEPTED] } },
      select: { studentId: true },
    }),
    prisma.alert.findMany({
      where: {
        type: AlertType.HIGH_RISK_SCREENING, sourceType, sourceId: { in: ids },
        OR: [{ acknowledgedAt: { not: null } }, { status: AlertStatus.CLOSED, resolutionNote: { not: null } }],
      },
      select: { sourceId: true, status: true, resolutionNote: true, recipientUserId: true, acknowledgedAt: true },
    }),
    prisma.auditLog.findMany({
      where: { action: acknowledgeAction, entityType: sourceType, entityId: { in: ids } },
      select: { entityId: true, actorUserId: true },
    }),
    prisma.studentAdvisorAssignment.findMany({
      where: { studentId: { in: studentIds }, isActive: true }, select: { studentId: true, advisorId: true },
    }),
  ]);
  const careAt = new Map(care.map((row) => [row.studentId, row._max.createdAt]));
  const referralAt = new Map(referrals.map((row) => [row.studentId, row._max.createdAt]));
  const activeStudents = new Set(active.map(({ studentId }) => studentId));
  const noted = new Set(alerts.filter((row) => row.status === AlertStatus.CLOSED && row.resolutionNote).map(({ sourceId }) => sourceId));
  const acknowledgedBy = new Set([
    ...alerts.filter((row) => row.acknowledgedAt).map((row) => `${row.sourceId}:${row.recipientUserId}`),
    ...acknowledgements.map((row) => `${row.entityId}:${row.actorUserId}`),
  ]);
  const advisors = new Map<string, string[]>();
  for (const { studentId, advisorId } of assignments) {
    advisors.set(studentId, [...(advisors.get(studentId) ?? []), advisorId]);
  }
  return new Map(reviews.map((review) => [review.id, screeningFollowUpState({
    submittedAt: review.submittedAt,
    lastCareAt: careAt.get(review.studentId),
    lastReferralAt: referralAt.get(review.studentId),
    hasActiveReferral: activeStudents.has(review.studentId),
    closedWithNote: noted.has(review.id),
    acknowledged: (advisors.get(review.studentId) ?? []).some((advisorId) => acknowledgedBy.has(`${review.id}:${advisorId}`)),
  })]));
}
