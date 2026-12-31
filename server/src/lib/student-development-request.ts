import { AlertPriority, AlertStatus, AlertType, ReferralStatus, ReferralTarget, Role, type Prisma } from "@prisma/client";
import { z } from "zod";
import { ACTIVE_REFERRAL_STATUSES } from "./active-referral";
import { consultationChannelLabel, STUDENT_REQUEST_CHANNELS } from "./consultation-channels";
import { CONSULTATION_NOTICE_SOURCE } from "./consultation-reminder";
import { activeRecipientWhere, recordFollowUp } from "./follow-up-notification";
import { requireHealthDataConsentForWrite } from "./health-data-consent";
import { latestAdvisorAssignmentOrder } from "./student-care";
import { appendStaffNote } from "./student-development-welfare-note";

/** ต้นทางของเคสที่นักศึกษาขอนัดงานพัฒนานักศึกษาเอง */
export const STUDENT_DEVELOPMENT_REQUEST_SOURCE = "StudentDevelopmentRequest";
export const STUDENT_CANCELLED_REASON = "นักศึกษายกเลิกคำขอ";

export const developmentRequestSchema = z.strictObject({
  preferredChannel: z.enum(STUDENT_REQUEST_CHANNELS),
  note: z.string().trim().max(1200).optional(),
});
export type DevelopmentRequestInput = z.infer<typeof developmentRequestSchema>;

const ownOpenRequestWhere = (studentId: string) => ({
  studentId, target: ReferralTarget.STUDENT_DEVELOPMENT, sourceType: STUDENT_DEVELOPMENT_REQUEST_SOURCE,
  status: { in: ACTIVE_REFERRAL_STATUSES },
}) satisfies Prisma.CaseReferralWhereInput;

const requestSelect = {
  id: true, status: true, createdAt: true, studentRequestChannel: true, acceptedBy: { select: { name: true } },
} as const;

/** ส่งให้นักศึกษาเฉพาะสถานะและชื่อผู้รับเรื่อง ไม่รวมบันทึกของเจ้าหน้าที่ */
const toStudentView = (row: Prisma.CaseReferralGetPayload<{ select: typeof requestSelect }>) => ({
  id: row.id, status: row.status, createdAt: row.createdAt,
  preferredChannel: row.studentRequestChannel, staffName: row.acceptedBy?.name ?? null,
  canCancel: row.status === ReferralStatus.PENDING,
});
export type StudentDevelopmentRequest = ReturnType<typeof toStudentView>;

/** คำขอถึงงานพัฒนานักศึกษาที่ยังไม่จบของนักศึกษาคนนี้ */
export async function findOpenDevelopmentRequest(
  db: Pick<Prisma.TransactionClient, "caseReferral">, studentId: string,
): Promise<StudentDevelopmentRequest | null> {
  const row = await db.caseReferral.findFirst({
    where: ownOpenRequestWhere(studentId), orderBy: { createdAt: "desc" }, select: requestSelect,
  });
  return row && toStudentView(row);
}

const teamEmail = { subject: "[NUCare] มีนักศึกษาขอนัดงานพัฒนานักศึกษา", text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูและรับเรื่อง" };

type CareTeamParty = "ADVISOR" | "STUDENT_DEVELOPMENT" | "SPECIALIST";
const teamRole = { STUDENT_DEVELOPMENT: Role.STUDENT_DEVELOPMENT, SPECIALIST: Role.MENTAL_HEALTH } as const;

/** บอกฝ่ายอื่นในทีมดูแลว่านักศึกษาขอนัดใคร แจ้งเพื่อทราบ ไม่ส่งข้อความที่นักศึกษาเขียน คนที่มีหลายบทบาทได้ครั้งเดียว */
export async function notifyCareTeamOfRequest(tx: Prisma.TransactionClient, input: {
  requestId: string; student: { id: string; name: string }; requested: string; exceptIds: readonly string[]; parties: readonly CareTeamParty[];
}) {
  const teams = input.parties.flatMap((party) => party === "ADVISOR" ? [] : [activeRecipientWhere(teamRole[party])]);
  const [assignment, staff] = await Promise.all([
    input.parties.includes("ADVISOR") ? tx.studentAdvisorAssignment.findFirst({
      where: { studentId: input.student.id, isActive: true, advisor: activeRecipientWhere(Role.ADVISOR) },
      orderBy: latestAdvisorAssignmentOrder, select: { advisor: { select: { id: true, email: true } } },
    }) : null,
    teams.length ? tx.user.findMany({ where: { OR: teams }, select: { id: true, email: true } }) : [],
  ]);
  const users = [...new Map([...(assignment ? [assignment.advisor] : []), ...staff].map((user) => [user.id, user])).values()]
    .filter(({ id }) => !input.exceptIds.includes(id));
  return recordFollowUp(tx, users, {
    actorUserId: input.student.id, studentId: input.student.id, type: AlertType.ADVISOR_FOLLOW_UP,
    priority: AlertPriority.MEDIUM, sourceType: CONSULTATION_NOTICE_SOURCE, sourceId: input.requestId,
    title: `${input.student.name} ขอนัด${input.requested}`, message: `ส่งคำขอถึง${input.requested}แล้ว แจ้งเพื่อทราบ`,
  }, { subject: "[NUCare] มีนักศึกษาขอนัดปรึกษา", text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูรายละเอียด" });
}

/**
 * บันทึกคำขอเป็นเคสของงานพัฒนานักศึกษาและแจ้งทั้งทีม
 * ถ้าทีมดูแลเคสอื่นของคนนี้อยู่แล้ว ส่งต่อถึงผู้ดูแลเดิมแทน เพราะเรื่องของนักศึกษาคนนี้รับได้เฉพาะผู้ดูแลเดิม
 */
export async function createDevelopmentRequest(tx: Prisma.TransactionClient, studentId: string, input: DevelopmentRequestInput) {
  await requireHealthDataConsentForWrite(tx, studentId);
  if (await findOpenDevelopmentRequest(tx, studentId)) return { kind: "conflict" } as const;
  const student = await tx.user.findUniqueOrThrow({ where: { id: studentId }, select: { id: true, name: true } });
  const reason = `นักศึกษาขอนัดเอง (${consultationChannelLabel(input.preferredChannel)})${input.note ? `: ${input.note}` : ""}`;

  const current = await tx.caseReferral.findFirst({
    where: { studentId, target: ReferralTarget.STUDENT_DEVELOPMENT, status: ReferralStatus.ACCEPTED, acceptedBy: { isActive: true } },
    select: { id: true, staffNote: true, acceptedBy: { select: { id: true, email: true } } },
  });
  if (current?.acceptedBy) {
    await tx.caseReferral.update({
      where: { id: current.id }, data: { staffNote: appendStaffNote(current.staffNote, reason) },
    });
    const send = await recordFollowUp(tx, [current.acceptedBy], {
      actorUserId: studentId, studentId, type: AlertType.ADVISOR_FOLLOW_UP, priority: AlertPriority.HIGH,
      title: `${student.name} ขอนัดงานพัฒนานักศึกษา`, message: "คุณดูแลเคสของนักศึกษาคนนี้อยู่ ดูข้อความได้ในบันทึกของเคส",
      sourceType: "CaseReferral", sourceId: current.id,
    }, teamEmail);
    return { kind: "forwarded", referralId: current.id, sends: [send] } as const;
  }

  const row = await tx.caseReferral.create({
    data: {
      studentId, target: ReferralTarget.STUDENT_DEVELOPMENT, sourceType: STUDENT_DEVELOPMENT_REQUEST_SOURCE, reason,
      studentRequestNote: input.note || null, studentRequestChannel: input.preferredChannel,
    },
    select: requestSelect,
  });
  const team = await tx.user.findMany({
    where: activeRecipientWhere(Role.STUDENT_DEVELOPMENT), select: { id: true, email: true },
  });
  const sendTeam = await recordFollowUp(tx, team, {
    actorUserId: studentId, studentId, type: AlertType.REFERRAL_RECEIVED, priority: AlertPriority.HIGH,
    title: `${student.name} ขอนัดงานพัฒนานักศึกษา`, message: "กรุณารับเรื่องและติดต่อนักศึกษา",
    sourceType: "CaseReferral", sourceId: row.id,
  }, teamEmail);
  const sendNotice = await notifyCareTeamOfRequest(tx, {
    requestId: row.id, student, requested: "งานพัฒนานักศึกษา", exceptIds: team.map(({ id }) => id), parties: ["ADVISOR", "SPECIALIST"],
  });
  return { kind: "created", referralId: row.id, request: toStudentView(row), sends: [sendTeam, sendNotice] } as const;
}

/** ยกเลิกได้เฉพาะคำขอของตนเองที่ยังไม่มีผู้รับ และปิดแจ้งเตือนที่ค้างของคำขอนั้น */
export async function cancelDevelopmentRequest(tx: Prisma.TransactionClient, studentId: string, id: string, now = new Date()): Promise<boolean> {
  const { count } = await tx.caseReferral.updateMany({
    where: { ...ownOpenRequestWhere(studentId), id, status: ReferralStatus.PENDING },
    data: { status: ReferralStatus.CLOSED, closedReason: STUDENT_CANCELLED_REASON },
  });
  if (!count) return false;
  await tx.alert.updateMany({
    where: { sourceId: id, sourceType: { in: ["CaseReferral", CONSULTATION_NOTICE_SOURCE] }, status: { not: AlertStatus.CLOSED } },
    data: { status: AlertStatus.CLOSED, closedAt: now },
  });
  return true;
}
