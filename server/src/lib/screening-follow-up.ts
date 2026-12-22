import { AlertStatus, AlertType, MentalHealthAppointmentStatus, Prisma, ReferralStatus, ReferralTarget } from "@prisma/client";
import { prisma } from "./prisma";
import { STUDENT_COUNSELING_SOURCE } from "./student-counseling-request";

/** ช่องทางที่บันทึกได้ รายการสุดท้ายเป็นความพยายามที่ยังไม่ถึงตัว จึงไม่นับว่าติดตามแล้ว */
export const UNREACHED_CONTACT = "ยังติดต่อไม่ได้";
export const SCREENING_CONTACT_TYPES = ["พบตัว", "โทรศัพท์", "ออนไลน์", UNREACHED_CONTACT] as const;

/** ต้นทางของแจ้งเตือนคำขอความช่วยเหลือ sourceId เป็นรหัสผลแบบประเมินเดียวกัน */
export const HELP_REQUEST_SOURCE_TYPE = "SurveyHelpRequest";

export type ScreeningFollowUpState = "WAITING" | "ACKNOWLEDGED" | "FOLLOWED_UP";

export type FollowUpReferral = {
  id: string;
  studentId: string;
  target: ReferralTarget;
  status: ReferralStatus;
  advisorId: string | null;
  acceptedByUserId: string | null;
  sourceType: string | null;
  sourceId: string | null;
  createdAt: Date;
  specializedCareRecords: { createdAt: Date }[];
  mentalHealthAppointments: { scheduledAt: Date }[];
  followUps: { createdAt: Date }[];
};

/** แจ้งเตือนผลประเมินทั้งระดับสูงและปานกลาง */
export const SCREENING_ALERT_TYPES = [AlertType.HIGH_RISK_SCREENING, AlertType.ADVISOR_FOLLOW_UP];

/** นัดที่ยังมีผลหรือเกิดขึ้นแล้ว ไม่รวมนัดที่ยกเลิกหรือไม่มาพบ */
const keptAppointment = [
  MentalHealthAppointmentStatus.SCHEDULED, MentalHealthAppointmentStatus.AWAITING_OUTCOME, MentalHealthAppointmentStatus.COMPLETED,
];

export const followUpReferralSelect = {
  id: true, studentId: true, target: true, status: true, advisorId: true,
  acceptedByUserId: true, sourceType: true, sourceId: true, createdAt: true,
  specializedCareRecords: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
  mentalHealthAppointments: {
    where: { status: { in: keptAppointment } }, select: { scheduledAt: true }, orderBy: { scheduledAt: "desc" }, take: 1,
  },
  followUps: {
    where: { contactType: { not: UNREACHED_CONTACT } }, select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1,
  },
} satisfies Prisma.CaseReferralSelect;

/**
 * เคสส่งต่อนับเป็นการติดตามผลนี้เมื่อเป็นเคสผู้เชี่ยวชาญ หรือส่งต่อจากผลนี้โดยตรง และมีคนดูแลอยู่
 * เคสเดิมที่รับไว้ก่อนทราบผลนับเมื่อมีบันทึก นัด หรือผลติดตามตามรอบหลังจากนั้น
 * บุคลากรเพิ่งส่งหลังทราบผล หรือปิดหลังมีผู้รับแล้ว เคสสวัสดิการเรื่องอื่นและเคสที่ไม่มีใครรับไม่นับ
 * ต้องตรงกับเงื่อนไขใน followedUpSql
 */
export function isFollowUpReferral(
  referral: Omit<FollowUpReferral, "id" | "studentId">,
  result: { sourceType: string; sourceId: string; since: Date },
): boolean {
  const linked = referral.sourceType === result.sourceType && referral.sourceId === result.sourceId;
  if (referral.target !== ReferralTarget.COUNSELING_CENTER && !linked) return false;
  if (referral.createdAt < result.since) {
    return referral.status === ReferralStatus.ACCEPTED
      && (referral.specializedCareRecords.some(({ createdAt }) => createdAt >= result.since)
        || referral.mentalHealthAppointments.some(({ scheduledAt }) => scheduledAt >= result.since)
        || referral.followUps.some(({ createdAt }) => createdAt >= result.since));
  }
  if (referral.status === ReferralStatus.ACCEPTED) return true;
  return referral.status === ReferralStatus.PENDING
    ? referral.advisorId !== null && referral.sourceType !== STUDENT_COUNSELING_SOURCE
    : referral.acceptedByUserId !== null;
}

/**
 * เคสส่งต่อที่นับว่าจัดการคำขอความช่วยเหลือจากผลนี้แล้ว: ต้องเป็นเคสที่บุคลากรสร้างให้หลังนิสิตส่งแบบประเมิน
 * ไม่นับเคสเดิมก่อนส่งแบบประเมิน และไม่นับเคสที่นิสิตขอนัดผู้เชี่ยวชาญเอง
 */
export function isStaffReferralAfterSubmission(
  referral: Omit<FollowUpReferral, "id" | "studentId">,
  result: { sourceType: string; sourceId: string; since: Date },
): boolean {
  const linked = referral.sourceType === result.sourceType && referral.sourceId === result.sourceId;
  if (referral.target !== ReferralTarget.COUNSELING_CENTER && !linked) return false;
  if (referral.createdAt < result.since) return false;
  if (referral.advisorId === null || referral.sourceType === STUDENT_COUNSELING_SOURCE) return false;
  return referral.status === ReferralStatus.CLOSED ? referral.acceptedByUserId !== null : true;
}

/**
 * เงื่อนไข SQL ว่ามีการติดตามจริงหลังผลนั้น: ปิดเรื่องพร้อมบันทึก มีบันทึกดูแล หรือมีเคสส่งต่อตาม isFollowUpReferral
 * การกดรับทราบหรือปิดแจ้งเตือนโดยไม่มีบันทึกไม่นับ
 */
export function followedUpSql(group: { studentId: Prisma.Sql; sourceType: Prisma.Sql; sourceId: Prisma.Sql; since: Prisma.Sql }) {
  return Prisma.sql`(
    EXISTS (SELECT 1 FROM "Alert" n WHERE n.type IN ('HIGH_RISK_SCREENING', 'ADVISOR_FOLLOW_UP') AND n."studentId" = ${group.studentId}
      AND n."sourceType" = ${group.sourceType} AND n."sourceId" = ${group.sourceId}
      AND n.status = 'CLOSED' AND n."resolutionNote" IS NOT NULL)
    OR EXISTS (SELECT 1 FROM "CareRecord" c WHERE c."studentId" = ${group.studentId} AND c."createdAt" >= ${group.since}
      AND c."careType" <> ${UNREACHED_CONTACT})
    OR EXISTS (SELECT 1 FROM "CaseReferral" r WHERE r."studentId" = ${group.studentId}
      AND (r.target = 'COUNSELING_CENTER'
        OR (r."sourceType" = ${group.sourceType} AND r."sourceId" = ${group.sourceId}))
      AND ((r.status = 'ACCEPTED' AND (
        EXISTS (SELECT 1 FROM "SpecializedCareRecord" s WHERE s."referralId" = r.id AND s."createdAt" >= ${group.since})
        OR EXISTS (SELECT 1 FROM "MentalHealthAppointment" m WHERE m."referralId" = r.id AND m."scheduledAt" >= ${group.since}
          AND m.status IN ('SCHEDULED', 'AWAITING_OUTCOME', 'COMPLETED'))
        OR EXISTS (SELECT 1 FROM "CaseFollowUp" f WHERE f."referralId" = r.id AND f."createdAt" >= ${group.since}
          AND f."contactType" <> ${UNREACHED_CONTACT})))
      OR (r."createdAt" >= ${group.since} AND (
        r.status = 'ACCEPTED' OR (r.status = 'PENDING' AND r."advisorId" IS NOT NULL
          AND r."sourceType" IS DISTINCT FROM ${STUDENT_COUNSELING_SOURCE})
        OR (r.status = 'CLOSED' AND r."acceptedByUserId" IS NOT NULL)))))
  )`;
}

/** รวมสัญญาณของผลหนึ่งรายการเป็นสถานะเดียวสำหรับคิว */
export function screeningFollowUpState(input: {
  submittedAt: Date;
  lastCareAt?: Date | null;
  hasFollowUpReferral: boolean;
  closedWithNote: boolean;
  acknowledged: boolean;
}): ScreeningFollowUpState {
  const after = (value?: Date | null) => Boolean(value && value >= input.submittedAt);
  if (input.hasFollowUpReferral || input.closedWithNote || after(input.lastCareAt)) return "FOLLOWED_UP";
  return input.acknowledged ? "ACKNOWLEDGED" : "WAITING";
}

/** โหลดหลักฐานการติดตามของหลายผลด้วยจำนวนคำสั่งคงที่ */
export async function loadScreeningFollowUps(
  reviews: readonly { id: string; studentId: string; submittedAt: Date; hasHelpRequest?: boolean }[],
  acknowledgeAction: string,
  sourceType: string,
): Promise<Map<string, ScreeningFollowUpState>> {
  const ids = reviews.map(({ id }) => id);
  const studentIds = [...new Set(reviews.map(({ studentId }) => studentId))];
  const alertSourceTypes = reviews.some((review) => review.hasHelpRequest)
    ? [sourceType, HELP_REQUEST_SOURCE_TYPE]
    : [sourceType];
  const [care, referrals, alerts, acknowledgements, assignments] = await Promise.all([
    prisma.careRecord.groupBy({ by: ["studentId"], where: { studentId: { in: studentIds }, careType: { not: UNREACHED_CONTACT } }, _max: { createdAt: true } }),
    prisma.caseReferral.findMany({ where: { studentId: { in: studentIds } }, select: followUpReferralSelect }),
    prisma.alert.findMany({
      where: {
        type: { in: SCREENING_ALERT_TYPES }, sourceType: { in: alertSourceTypes }, sourceId: { in: ids },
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
  const referralsByStudent = new Map<string, FollowUpReferral[]>();
  for (const referral of referrals) {
    const list = referralsByStudent.get(referral.studentId) ?? [];
    list.push(referral);
    referralsByStudent.set(referral.studentId, list);
  }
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
    hasFollowUpReferral: (referralsByStudent.get(review.studentId) ?? [])
      .some((referral) => {
        const result = { sourceType, sourceId: review.id, since: review.submittedAt };
        return review.hasHelpRequest
          ? isStaffReferralAfterSubmission(referral, result)
          : isFollowUpReferral(referral, result);
      }),
    closedWithNote: noted.has(review.id),
    acknowledged: (advisors.get(review.studentId) ?? []).some((advisorId) => acknowledgedBy.has(`${review.id}:${advisorId}`)),
  })]));
}
