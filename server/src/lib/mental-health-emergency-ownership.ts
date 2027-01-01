import { EmergencyCaseStatus, type Prisma } from "@prisma/client";
import { writeAuditLog } from "./audit-log";
import { formatAuditMetadata } from "./audit-metadata";
import { canTransitionEmergencyCaseStatus } from "./emergency-case-status";

export type EmergencyCaseAccess = "owner" | "claimable" | "denied";

/** คิว OPEN และเคส IN_PROGRESS ที่ไม่มีผู้รับเปิดให้บุคลากรรับได้ */
export function decideEmergencyCaseAccess(
  status: EmergencyCaseStatus,
  ownerUserId: string | null,
  actorUserId: string,
): EmergencyCaseAccess {
  if (ownerUserId === actorUserId) return "owner";
  if (ownerUserId === null && status !== EmergencyCaseStatus.RESOLVED) return "claimable";
  return "denied";
}

/** ตรวจการเปลี่ยนสถานะรวมการรับช่วงเคสที่ยังดำเนินการและไม่มีเจ้าของ */
export function canUpdateEmergencyCase(
  status: EmergencyCaseStatus,
  nextStatus: EmergencyCaseStatus,
  access: EmergencyCaseAccess,
): boolean {
  if (access === "denied") return false;
  if (status === EmergencyCaseStatus.IN_PROGRESS && access === "claimable") {
    return nextStatus === EmergencyCaseStatus.IN_PROGRESS;
  }
  return canTransitionEmergencyCaseStatus(status, nextStatus);
}

/** เปิดเผยสรุปตามเจ้าของของ SOS แต่ละเคส */
export function visibleEmergencySummary(
  row: { ownerUserId: string | null; summary: string },
  actorUserId: string,
): string | null {
  return row.ownerUserId === actorUserId ? row.summary : null;
}

/** เขียนเจ้าของ สถานะ และ audit ในธุรกรรมเดียว โดยตรวจสิทธิ์ซ้ำในเงื่อนไขอัปเดต */
export async function updateOwnedEmergencyCase(
  tx: Pick<Prisma.TransactionClient, "emergencyCase" | "auditLog">,
  input: {
    id: string;
    status: EmergencyCaseStatus;
    nextStatus: EmergencyCaseStatus;
    actorUserId: string;
    ipAddress: string | null;
  },
) {
  const { id, status, nextStatus, actorUserId } = input;
  const now = new Date();
  const claiming = nextStatus === EmergencyCaseStatus.IN_PROGRESS;
  const result = await tx.emergencyCase.updateMany({
    where: {
      id,
      status,
      OR: [{ ownerUserId: null }, { ownerUserId: actorUserId }],
      // ห้ามปิดเคสที่กำลังดำเนินการหากเจ้าของถูกลบหลังอ่านสถานะ
      ...(!claiming && status === EmergencyCaseStatus.IN_PROGRESS ? { ownerUserId: actorUserId } : {}),
    },
    data: {
      status: nextStatus,
      ...(claiming ? { ownerUserId: actorUserId, ownerClaimedAt: now } : { resolvedAt: now }),
    },
  });
  if (!result.count) return null;

  await writeAuditLog({
    actorUserId,
    action: claiming ? "mental-health.emergency.update-status" : "mental-health.emergency.resolve",
    entityType: "EmergencyCase",
    entityId: id,
    description: formatAuditMetadata({
      status: nextStatus,
      op: claiming && status === EmergencyCaseStatus.IN_PROGRESS ? "takeover" : undefined,
    }),
    ipAddress: input.ipAddress,
  }, tx);

  const { ownerUserId, ...emergency } = await tx.emergencyCase.findUniqueOrThrow({
    where: { id },
    select: { id: true, status: true, summary: true, ownerUserId: true, openedAt: true, resolvedAt: true },
  });
  return { ...emergency, summary: visibleEmergencySummary({ ownerUserId, summary: emergency.summary }, actorUserId) };
}

type EmergencyFeedItem = {
  id: string;
  summary: string;
  status: EmergencyCaseStatus;
  openedAt: Date;
  student: {
    id: string;
    name: string;
    studentId: string | null;
    studyYear: number | null;
    phone: string | null;
    guardianPhone: string | null;
    email: string | null;
  };
};

/**
 * จัดรูปเคส SOS ตามสิทธิ์: owner เห็นสรุปและเบอร์ติดต่อ, คิวที่ยังไม่มีผู้รับเห็นเฉพาะข้อมูลขั้นต่ำ
 * (ไม่มี summary และเบอร์) ส่วนเคสของคนอื่นคืน null เพื่อให้ผู้เรียกตัดออกจากรายการ
 */
export function serializeEmergencyCaseForStaff(
  item: EmergencyFeedItem,
  access: EmergencyCaseAccess,
  formatStudent: (student: EmergencyFeedItem["student"]) => {
    id: string;
    name: string;
    studentId: string | null;
    year: string;
  }
) {
  if (access === "denied") {
    return null;
  }
  return {
    id: item.id,
    status: item.status,
    openedAt: item.openedAt,
    summary: access === "owner" ? item.summary : null,
    detailRestricted: access !== "owner",
    contact: access === "owner"
      ? { phone: item.student.phone, guardianPhone: item.student.guardianPhone, email: item.student.email }
      : null,
    student: formatStudent(item.student),
  };
}
