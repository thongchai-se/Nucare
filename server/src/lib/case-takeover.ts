import { AlertPriority, AlertType, ReferralStatus, ReferralTarget, Role } from "@prisma/client";
import { activeRecipientWhere, recordFollowUp } from "./follow-up-notification";
import { HOSPITAL_PENDING_LABEL, hospitalDueAt, hospitalOutcomeOf, hospitalReferredWhere, needsHospitalFollowUp, withoutResumedCare } from "./hospital-outcome";
import { handoverNames } from "./care-handover";
import { prisma } from "./prisma";
import { hasAssignedRole } from "./roles";
import { allCareAdvisors } from "./student-care";
import { formatStudentIdForResponse, inferStudyYear } from "./user-format";

/** ที่มาของแจ้งเตือนถึงทั้งทีมเรื่องเคสที่ไม่มีผู้ดูแล */
export const COUNSELING_TEAM_SOURCE = "CounselingTeam";

type TakeoverRow = {
  status: ReferralStatus;
  acceptedByUserId: string | null;
  hospitalReferredAt: Date | null;
  closedReason: string | null;
};

export type TakeoverDecision = { ok: true } | { ok: false; message: string };

/** รับช่วงได้เฉพาะเคสที่ยังมีงานค้าง และผู้ดูแลต้องตรงกับที่ผู้รับช่วงเห็นตอนยืนยัน */
export function decideTakeover(row: TakeoverRow, expectedOwnerId: string | null, actorUserId: string): TakeoverDecision {
  const open = row.status === ReferralStatus.ACCEPTED ||
    (row.status === ReferralStatus.CLOSED && row.hospitalReferredAt !== null && needsHospitalFollowUp(row.closedReason));
  if (!open) return { ok: false, message: "เคสนี้ปิดแล้วหรือยังไม่มีผู้รับ กรุณารีเฟรชรายการ" };
  if (row.acceptedByUserId === actorUserId) return { ok: false, message: "คุณดูแลเคสนี้อยู่แล้ว" };
  if (row.acceptedByUserId !== expectedOwnerId) {
    return { ok: false, message: "ผู้ดูแลเคสเปลี่ยนไปแล้ว กรุณารีเฟรชรายการ" };
  }
  return { ok: true };
}

/** เคสที่เพื่อนร่วมทีมดูแล ส่งเฉพาะข้อมูลระบุตัวและผู้ดูแล ไม่มีเหตุผลหรือบันทึกการดูแล */
export async function listTeamCases(actorUserId: string) {
  const rows = await prisma.caseReferral.findMany({
    where: {
      target: ReferralTarget.COUNSELING_CENTER,
      AND: [
        { OR: [{ status: ReferralStatus.ACCEPTED }, hospitalReferredWhere] },
        { OR: [{ acceptedByUserId: null }, { acceptedByUserId: { not: actorUserId } }] },
      ],
    },
    // เคสที่กำลังดูแลมาก่อนเคสที่ติดตามหลังส่งโรงพยาบาล
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    take: 500,
    select: {
      id: true, studentId: true, status: true, closedReason: true, updatedAt: true, acceptedByUserId: true, careLevel: true, followUpDueAt: true,
      hospitalReferredAt: true,
      acceptedBy: { select: { name: true, isActive: true, role: true, additionalRoles: true } },
      student: { select: { name: true, studentId: true, studyYear: true } },
      specializedCareRecords: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
    },
  });
  return (await withoutResumedCare(rows.filter((row) => row.status === ReferralStatus.ACCEPTED || needsHospitalFollowUp(row.closedReason))))
    .map((row) => ({
      referralId: row.id,
      stage: row.status === ReferralStatus.ACCEPTED ? "CARE" as const : "HOSPITAL" as const,
      studentName: row.student.name,
      studentCode: formatStudentIdForResponse(row.student.studentId),
      year: inferStudyYear(row.student.studentId, row.student.studyYear),
      ownerId: row.acceptedByUserId,
      ownerName: row.acceptedBy?.name ?? null,
      ownerAvailable: Boolean(row.acceptedBy?.isActive && hasAssignedRole(row.acceptedBy, Role.MENTAL_HEALTH)),
      careLevel: row.careLevel,
      followUpDueAt: row.status === ReferralStatus.ACCEPTED ? row.followUpDueAt : hospitalDueAt(row),
      lastActivityAt: row.specializedCareRecords[0]?.createdAt ?? row.updatedAt,
    }))
    .sort((left, right) => Number(left.ownerAvailable) - Number(right.ownerAvailable));
}

/** แจ้งทีมเมื่อบัญชีผู้เชี่ยวชาญถูกปิดหรือหมดบทบาทแต่ยังมีเคสค้าง */
export async function notifyOrphanedCases(ownerId: string): Promise<void> {
  const owned = await prisma.caseReferral.findMany({
    where: { acceptedByUserId: ownerId, target: ReferralTarget.COUNSELING_CENTER, OR: [{ status: ReferralStatus.ACCEPTED }, hospitalReferredWhere] },
    select: { studentId: true, status: true, closedReason: true, hospitalReferredAt: true },
  });
  const count = (await withoutResumedCare(
    owned.filter((row) => row.status === ReferralStatus.ACCEPTED || needsHospitalFollowUp(row.closedReason)),
  )).length;
  if (!count) return;
  const team = await prisma.user.findMany({
    where: { ...activeRecipientWhere(Role.MENTAL_HEALTH), id: { not: ownerId } }, select: { id: true, email: true },
  });
  const send = await recordFollowUp(prisma, team, {
    type: AlertType.ADVISOR_FOLLOW_UP, priority: AlertPriority.HIGH, sourceType: COUNSELING_TEAM_SOURCE, sourceId: ownerId,
    title: "มีเคสที่ผู้ดูแลเดิมไม่อยู่แล้ว",
    message: `${count} เคสรอผู้รับช่วง เปิดดูได้ที่เมนูเคสที่ดูแล`,
  });
  await send();
}

/** เคสที่ผู้เรียกส่งโรงพยาบาลแล้วและยังต้องตามผล */
export async function listHospitalFollowUps(actorUserId: string) {
  const rows = await prisma.caseReferral.findMany({
    where: { ...hospitalReferredWhere, acceptedByUserId: actorUserId },
    orderBy: { hospitalReferredAt: "desc" },
    take: 500,
    select: {
      id: true, studentId: true, closedReason: true, staffNote: true, hospitalReferredAt: true, followUpDueAt: true, updatedAt: true,
      advisor: { select: { id: true, name: true } },
      student: { select: { name: true, studentId: true, studyYear: true, phone: true, guardianPhone: true, studentAssignments: allCareAdvisors } },
    },
  });
  return (await withoutResumedCare(rows.filter((row) => needsHospitalFollowUp(row.closedReason)))).map((row) => ({
    referralId: row.id,
    studentName: row.student.name,
    studentCode: formatStudentIdForResponse(row.student.studentId),
    year: inferStudyYear(row.student.studentId, row.student.studyYear),
    phone: row.student.phone,
    guardianPhone: row.student.guardianPhone,
    hospitalReferredAt: row.hospitalReferredAt,
    latest: row.closedReason !== HOSPITAL_PENDING_LABEL ? row.closedReason : null,
    arrived: hospitalOutcomeOf(row.closedReason) === "ARRIVED",
    dueAt: hospitalDueAt(row),
    note: row.staffNote,
    /** ผู้ที่จะเห็นข้อความฝากเมื่อยุติการติดตาม */
    handoverTo: handoverNames(actorUserId, [row.advisor, ...row.student.studentAssignments.map(({ advisor }) => advisor)]),
  }));
}
