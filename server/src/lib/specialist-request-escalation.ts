import { AlertType, type Prisma, Role } from "@prisma/client";
import { escalationHours, HOUR_MS } from "./escalation-config";
import { activeRecipientWhere, recordFollowUp } from "./follow-up-notification";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { SELECTED_SPECIALIST_REQUEST_LABELS, STUDENT_COUNSELING_SOURCE } from "./student-counseling-request";
import { studentUpdateEmail } from "./student-notification";

export const specialistRoleWhere = activeRecipientWhere(Role.MENTAL_HEALTH);

const pendingDirect = {
  target: "COUNSELING_CENTER",
  status: "PENDING",
  advisorId: null,
  acceptedByUserId: null,
  openedToTeamAt: null,
} satisfies Prisma.CaseReferralWhereInput;

/** คำขอตรงที่ครบกำหนด ผู้รับถูกลบ ถูกปิดบัญชี หรือไม่มีบทบาทแล้ว */
export function dueSpecialistRequests(now: Date): Prisma.CaseReferralWhereInput {
  const cutoff = new Date(now.getTime() - escalationHours().specialist * HOUR_MS);
  return {
    ...pendingDirect,
    OR: [
      { requestedSpecialistId: { not: null }, createdAt: { lte: cutoff } },
      { requestedSpecialist: { is: { NOT: specialistRoleWhere } } },
      {
        requestedSpecialistId: null,
        OR: [{ sourceType: STUDENT_COUNSELING_SOURCE }, { reason: { in: SELECTED_SPECIALIST_REQUEST_LABELS } }],
      },
    ],
  };
}

/** เปลี่ยนสถานะการมองเห็นเพียงครั้งเดียว พร้อมบันทึกแจ้งเตือนในธุรกรรมเดียวกัน */
export async function openSpecialistRequest(
  tx: Prisma.TransactionClient,
  id: string,
  now: Date,
  declinedBy?: string,
) {
  const [opened] = await tx.caseReferral.updateManyAndReturn({
    where: {
      id,
      ...(declinedBy ? { ...pendingDirect, requestedSpecialistId: declinedBy } : dueSpecialistRequests(now)),
    },
    data: { openedToTeamAt: now },
    select: { studentId: true },
  });
  if (!opened) return;

  const select = { id: true, email: true } as const;
  const [team, student] = await Promise.all([
    // ผู้ที่เพิ่งปฏิเสธไม่เห็นคิวนี้แล้ว จึงไม่ต้องแจ้งซ้ำ
    tx.user.findMany({ where: { ...specialistRoleWhere, ...(declinedBy ? { id: { not: declinedBy } } : {}) }, select }),
    tx.user.findFirst({ where: { id: opened.studentId, ...activeRecipientWhere(Role.STUDENT) }, select }),
  ]);
  const source = { sourceType: "CaseReferral", sourceId: id, studentId: opened.studentId };
  const sendTeam = await recordFollowUp(tx, team, {
    ...source,
    type: AlertType.REFERRAL_RECEIVED,
    title: "มีคำขอปรึกษาที่เปิดให้ทีมรับแล้ว",
    message: "กรุณาเข้าสู่ระบบ NUCare เพื่อตรวจสอบคิวคำขอปรึกษา",
  });
  const sendStudent = await recordFollowUp(tx, student ? [student] : [], {
    ...source,
    type: AlertType.ADVISOR_FOLLOW_UP,
    title: "เปิดคำขอให้ทีมรับแล้ว",
    message: "ผู้เชี่ยวชาญคนอื่นในทีมสามารถดูและรับคำขอของคุณได้แล้ว",
  }, studentUpdateEmail());
  return async () => { await Promise.all([sendTeam(), sendStudent()]); };
}

/** ตรวจทั้งจากงานตามเวลาและเมื่อนิสิตกลับมาใช้งาน แยกธุรกรรมต่อคำขอ */
export async function openDueSpecialistRequests(
  now = new Date(),
  scope: { studentId?: string; requestedSpecialistId?: string } = {},
) {
  let after: string | undefined;
  const where = { ...scope, ...dueSpecialistRequests(now) };
  while (true) {
    const requests = await prisma.caseReferral.findMany({
      where: { ...where, id: after ? { gt: after } : undefined },
      select: { id: true },
      orderBy: { id: "asc" },
      take: 100,
    });
    for (const request of requests) {
      try {
        const send = await prisma.$transaction(tx => openSpecialistRequest(tx, request.id, now));
        await send?.();
      } catch {
        logger.error("specialist_request.open_failed");
      }
    }
    if (requests.length < 100) break;
    after = requests.at(-1)?.id;
  }
}
