import { ReferralTarget, type CareLevel, type Prisma, type ReferralStatus, type RiskLevel } from "@prisma/client";
import { writeAuditLog } from "./audit-log";
import { CASE_INTAKE_SOURCE } from "./case-intake";
import { STUDENT_DEVELOPMENT_REQUEST_SOURCE } from "./student-development-request";
import { formatAuditMetadata } from "./audit-metadata";
import { formatStudentIdForResponse, inferStudyYear, normalizeLatestRiskLevel } from "./user-format";

export const WELFARE_REFERRAL_LABEL = "ส่งต่อถึงงานพัฒนานักศึกษา";

/** จำกัดเหตุผลการส่งต่อของเคสสวัสดิการให้เจ้าของเคสปัจจุบัน */
export function visibleWelfareReferralReason(
  row: { target: ReferralTarget; reason: string; acceptedByUserId: string | null },
  actorUserId: string,
): string {
  return row.target === ReferralTarget.STUDENT_DEVELOPMENT && !canViewWelfareCaseDetail(row.acceptedByUserId, actorUserId)
    ? WELFARE_REFERRAL_LABEL
    : row.reason;
}

export type WelfareCaseOrigin = "SCREENING" | "INTAKE" | "CONSULTATION" | "STUDENT" | "DIRECT";

/** ที่มาของเคสแบบกว้าง ใช้ตัดสินใจก่อนรับเคสโดยไม่เผยเหตุผล */
export function welfareCaseOrigin(sourceType: string | null): WelfareCaseOrigin {
  if (sourceType === "SurveyResponse" || sourceType === "StudentAssessment") return "SCREENING";
  if (sourceType === CASE_INTAKE_SOURCE) return "INTAKE";
  if (sourceType === "ConsultationRequest") return "CONSULTATION";
  if (sourceType === STUDENT_DEVELOPMENT_REQUEST_SOURCE) return "STUDENT";
  return "DIRECT";
}

const STATUS_RANK: Record<ReferralStatus, number> = { PENDING: 0, ACCEPTED: 1, CLOSED: 2 };

/** เคสที่รอรับมาก่อน เรื่องด่วนนำในแต่ละสถานะ แล้วเคสที่รอนานสุดขึ้นก่อน สถานะอื่นเรียงตามที่อัปเดตล่าสุด */
export function compareWelfareCases(
  left: Pick<WelfareCaseRow, "status" | "isUrgent" | "createdAt" | "updatedAt">,
  right: Pick<WelfareCaseRow, "status" | "isUrgent" | "createdAt" | "updatedAt">,
): number {
  return STATUS_RANK[left.status] - STATUS_RANK[right.status]
    || Number(right.isUrgent) - Number(left.isUrgent)
    || (left.status === "PENDING"
      ? left.createdAt.getTime() - right.createdAt.getTime()
      : right.updatedAt.getTime() - left.updatedAt.getTime());
}

/** แถวเคสประสานการดูแลของงานพัฒนานิสิตที่โหลดมาจาก Prisma */
export type WelfareCaseRow = {
  id: string;
  status: ReferralStatus;
  isUrgent: boolean;
  reason: string;
  sourceType: string | null;
  createdAt: Date;
  updatedAt: Date;
  acceptedByUserId: string | null;
  staffNote: string | null;
  closedReason: string | null;
  careLevel: CareLevel | null;
  followUpDays: number | null;
  followUpDueAt: Date | null;
  acceptedBy: { name: string } | null;
  advisor: { name: string } | null;
  student: {
    id: string;
    studentId: string | null;
    studyYear: number | null;
    section: string | null;
    email: string | null;
    phone: string | null;
    guardianPhone: string | null;
    name: string;
    studentAssessments: Array<{
      riskLevel: RiskLevel;
      totalScore: number;
      instrument: string;
      assessedAt: Date;
    }>;
  };
};

/**
 * ดูรายละเอียดอ่อนไหวของเคสได้เฉพาะผู้รับประสาน (owner) เท่านั้น
 * เคสที่ยังไม่มีเจ้าของ หรือเจ้าของเป็นคนอื่น → ไม่ใช่ owner (deny by default)
 */
export function canViewWelfareCaseDetail(
  acceptedByUserId: string | null | undefined,
  actorUserId: string
): boolean {
  return Boolean(acceptedByUserId) && acceptedByUserId === actorUserId;
}

/** เรื่องของเคสที่ยังไม่มีคนรับ ทั้งทีมอ่านได้เพื่อเลือกคนรับให้ตรงเรื่อง หลังรับแล้วเหลือเฉพาะผู้รับเคส */
export function isWelfareReasonDisclosed(
  row: Pick<WelfareCaseRow, "status" | "acceptedByUserId">,
  actorUserId: string,
): boolean {
  return row.status === "PENDING" || canViewWelfareCaseDetail(row.acceptedByUserId, actorUserId);
}

/**
 * แปลงเคสเป็น payload ตามสิทธิ์ผู้เรียก
 * - owner: ได้รายละเอียดเต็ม (บันทึกเจ้าหน้าที่ เหตุผลปิด เบอร์โทร ผลคัดกรอง)
 * - เคสรอรับ: เพิ่มเรื่องที่ส่งมา ยังไม่มีเบอร์ติดต่อ
 * - คนอื่น: เฉพาะชื่อ รหัส ป้ายประเภทเคส ที่มาของเคส และวันที่สร้าง
 *   (ยังส่งสถานะและชื่อเจ้าของเคสเพื่อให้ UI แสดงปุ่มรับเคส/รับช่วงได้)
 */
export function serializeWelfareCaseForActor(row: WelfareCaseRow, actorUserId: string) {
  const base = {
    id: row.id,
    status: row.status,
    isUrgent: row.isUrgent,
    reason: isWelfareReasonDisclosed(row, actorUserId) ? row.reason : WELFARE_REFERRAL_LABEL,
    origin: welfareCaseOrigin(row.sourceType),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    careLevel: row.careLevel,
    followUpDays: row.followUpDays,
    followUpDueAt: row.followUpDueAt,
    acceptedByUserId: row.acceptedByUserId,
    acceptedByName: row.acceptedBy?.name ?? null,
    advisorName: row.advisor?.name ?? "นักศึกษาขอปรึกษาโดยตรง",
  };

  if (!canViewWelfareCaseDetail(row.acceptedByUserId, actorUserId)) {
    return {
      ...base,
      detailRedacted: true as const,
      student: {
        id: row.student.id,
        name: row.student.name,
        studentCode: formatStudentIdForResponse(row.student.studentId),
      },
    };
  }

  const latestAssessment = row.student.studentAssessments[0] ?? null;
  return {
    ...base,
    detailRedacted: false as const,
    staffNote: row.staffNote,
    closedReason: row.closedReason,
    student: {
      id: row.student.id,
      name: row.student.name,
      studentCode: formatStudentIdForResponse(row.student.studentId),
      year: inferStudyYear(row.student.studentId, row.student.studyYear),
      section: row.student.section || "-",
      email: row.student.email,
      phone: row.student.phone,
      guardianPhone: row.student.guardianPhone,
      riskLevel: normalizeLatestRiskLevel(latestAssessment?.riskLevel),
      latestAssessment,
    },
  };
}

export type WelfareCasePayload = ReturnType<typeof serializeWelfareCaseForActor>;

/**
 * บันทึก AuditLog เมื่อส่งรายละเอียดอ่อนไหวของเคสให้เจ้าของ (1 รายการต่อการโหลด)
 * ไม่เขียนถ้าไม่มีเคสรายละเอียดเต็ม — คืน true เมื่อเขียน log
 */
export async function auditWelfareDetailRead(
  input: { actorUserId: string; cases: WelfareCasePayload[]; ipAddress?: string | null },
  db?: Pick<Prisma.TransactionClient, "auditLog">
): Promise<boolean> {
  // นับเคสรอรับด้วย เพราะเรื่องที่ส่งมาถูกส่งออกไปแล้ว
  const referralIds = input.cases.filter((item) => !item.detailRedacted || item.status === "PENDING").map((item) => item.id);
  if (referralIds.length === 0) {
    return false;
  }
  await writeAuditLog(
    {
      actorUserId: input.actorUserId,
      action: "student-development.referral.detail-read",
      entityType: "CaseReferral",
      entityId: referralIds.length === 1 ? referralIds[0] : null,
      description: formatAuditMetadata({
        op: "read_sensitive_detail",
        count: referralIds.length,
        referralIds: referralIds.slice(0, 20).join(","),
      }),
      ipAddress: input.ipAddress ?? null,
    },
    db
  );
  return true;
}
