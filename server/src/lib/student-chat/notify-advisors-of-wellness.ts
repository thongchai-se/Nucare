import { AlertPriority, AlertStatus, AlertType, ReferralTarget, Role, type Prisma } from "@prisma/client";
import { ACTIVE_REFERRAL_STATUSES } from "../active-referral";
import { escalationHours, HOUR_MS, isReminderDue, reminderDueWhere } from "../escalation-config";
import {
  activeRecipientWhere, emailRecipients, findFollowUpStaff, recordFollowUp, type Recipient,
} from "../follow-up-notification";
import { logger } from "../logger";
import { prisma } from "../prisma";
import { formatStudentIdForResponse, inferStudyYear } from "../user-format";
import type { WellnessTrendSignalCode } from "./wellness-signals";

/** ที่มาของแจ้งเตือนเมื่อแชท AI พบข้อความที่บอกถึงอันตรายต่อชีวิต */
export const CRISIS_SIGNAL_SOURCE = "StudentWellnessTrend";
const CRISIS_CODE: WellnessTrendSignalCode = "SELF_HARM_CRISIS";
const CRISIS_ALERT_COOLDOWN_MS = 24 * HOUR_MS;
const BATCH = 100;
const selectRecipient = { id: true, email: true } as const;
const crisisWhere = { sourceType: CRISIS_SIGNAL_SOURCE, type: AlertType.ADVISOR_FOLLOW_UP, priority: AlertPriority.CRITICAL };

const crisisEmail = {
  subject: "[NUCare] มีนักศึกษาที่ต้องติดต่อโดยเร็ว",
  text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูรายชื่อและติดต่อกลับ",
};
const reminderEmail = {
  subject: "[NUCare] นักศึกษาที่ต้องติดต่อโดยเร็ว ยังไม่มีผู้รับเรื่อง",
  text: crisisEmail.text,
};

/** มีสัญญาณวิกฤตในชุดรหัสหรือไม่ — แจ้งเฉพาะวิกฤต ไม่รบกวนทุกธีม */
export function shouldNotifyCrisisWellness(codes: readonly WellnessTrendSignalCode[]): boolean {
  return codes.includes(CRISIS_CODE);
}

/** ข้อความแจ้งเตือน ไม่มีข้อความแชท ผู้รับที่ดูแลหลายคนต้องเห็นชื่อในหัวข้อ */
const crisisAlert = (studentId: string, studentName?: string) => ({
  ...crisisWhere,
  studentId,
  sourceId: studentId,
  title: studentName ? `ติดต่อโดยเร็ว · ${studentName}` : "ติดต่อนักศึกษาโดยเร็ว",
  message: "แชทเพื่อน AI พบข้อความที่อาจหมายถึงการทำร้ายตนเอง ระบบไม่เก็บและไม่แสดงข้อความแชท",
});

/**
 * แจ้งที่ปรึกษาและผู้เชี่ยวชาญเมื่อแชทพบ SELF_HARM_CRISIS ถ้าไม่มีผู้เชี่ยวชาญจึงแจ้งเจ้าหน้าที่แทน
 * ผู้เรียกต้องล็อกบัญชีนักศึกษาไว้แล้ว เพื่อไม่ให้แจ้งซ้ำภายใน 24 ชม. คืนฟังก์ชันส่งอีเมลสำหรับเรียกหลัง commit
 */
export async function notifyAdvisorsOfWellnessSignals(
  tx: Prisma.TransactionClient,
  studentId: string,
  codes: readonly WellnessTrendSignalCode[],
  now = new Date(),
): Promise<(() => Promise<void>) | null> {
  if (!shouldNotifyCrisisWellness(codes)) return null;
  const recent = await tx.alert.findFirst({
    where: {
      ...crisisWhere, studentId,
      createdAt: { gte: new Date(now.getTime() - CRISIS_ALERT_COOLDOWN_MS) },
      status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] },
    },
    select: { id: true },
  });
  if (recent) return null;

  const [student, assignments, specialists] = await Promise.all([
    tx.user.findUniqueOrThrow({ where: { id: studentId }, select: { name: true } }),
    tx.studentAdvisorAssignment.findMany({
      where: { studentId, isActive: true, advisor: activeRecipientWhere(Role.ADVISOR) },
      select: { advisor: { select: selectRecipient } },
    }),
    tx.user.findMany({ where: activeRecipientWhere(Role.MENTAL_HEALTH), select: selectRecipient }),
  ]);
  const team = specialists.length ? specialists : await findFollowUpStaff(tx);
  const teamIds = new Set(team.map(({ id }) => id));
  const advisors = [...new Map(assignments.map(({ advisor }) => [advisor.id, advisor])).values()]
    .filter(({ id }) => !teamIds.has(id));
  if (!team.length && !advisors.length) logger.error("crisis_signal.no_eligible_recipient");

  // หน้าที่ปรึกษาแสดงชื่อนักศึกษาแยกอยู่แล้ว
  const sendAdvisors = await recordFollowUp(tx, advisors, crisisAlert(studentId), crisisEmail);
  const sendTeam = await recordFollowUp(tx, team, crisisAlert(studentId, student.name), crisisEmail);
  return async () => { await Promise.all([sendAdvisors(), sendTeam()]); };
}

/** เตือนซ้ำเมื่อยังไม่มีใครรับเรื่อง และเพิ่มเจ้าหน้าที่ตั้งแต่ครั้งแรกเพราะเป็นเรื่องเร่งด่วน */
export async function claimCrisisReminder(tx: Prisma.TransactionClient, studentId: string, now: Date) {
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${studentId} FOR UPDATE`;
  const student = await tx.user.findFirst({ where: { id: studentId, isActive: true }, select: { name: true } });
  if (!student) return;
  const newest = await tx.alert.findFirst({
    where: { ...crisisWhere, studentId, isEscalation: false }, orderBy: { createdAt: "desc" }, select: { createdAt: true },
  });
  if (!newest) return;
  // นับเฉพาะรอบล่าสุด รอบก่อนที่รับเรื่องแล้วต้องไม่ทำให้รอบใหม่เงียบ
  const copies = await tx.alert.findMany({
    where: { ...crisisWhere, studentId, createdAt: { gte: new Date(newest.createdAt.getTime() - 60_000) } },
    select: {
      id: true, status: true, escalationCount: true, lastEscalatedAt: true,
      recipient: { select: { ...selectRecipient, isActive: true } },
    },
  });
  if (!copies.length || copies.some(({ status }) => status !== AlertStatus.OPEN)) return;
  const last = copies.reduce((latest, copy) => copy.escalationCount > latest.escalationCount ? copy : latest);
  if (!isReminderDue({ ...last, createdAt: newest.createdAt }, escalationHours().urgentReferral * HOUR_MS, now)) return;

  const progress = { escalationCount: last.escalationCount + 1, lastEscalatedAt: now };
  await tx.alert.updateMany({ where: { id: { in: copies.map(({ id }) => id) } }, data: progress });
  const known = new Set(copies.map(({ recipient }) => recipient.id));
  const reachable: Recipient[] = copies.flatMap(({ recipient }) => recipient.isActive ? [recipient] : []);
  const staff = (await findFollowUpStaff(tx)).filter(({ id }) => !known.has(id));
  const sendStaff = await recordFollowUp(tx, staff, {
    ...crisisAlert(studentId, student.name), ...progress, isEscalation: true,
  }, reminderEmail);
  return async () => { await Promise.all([emailRecipients(reachable, reminderEmail), sendStaff()]); };
}

/** ตรวจเรื่องเร่งด่วนจากแชทที่ครบเวลาเตือน */
export async function remindUnansweredCrisisSignals(now = new Date()): Promise<void> {
  const intervalMs = escalationHours().urgentReferral * HOUR_MS;
  let after: string | undefined;
  while (true) {
    const groups = await prisma.alert.findMany({
      where: {
        ...crisisWhere, status: AlertStatus.OPEN, createdAt: { lte: new Date(now.getTime() - intervalMs) },
        ...reminderDueWhere(intervalMs, now), studentId: after ? { gt: after } : { not: null },
      },
      distinct: ["studentId"], orderBy: { studentId: "asc" }, select: { studentId: true }, take: BATCH,
    });
    for (const { studentId } of groups) {
      try {
        const send = await prisma.$transaction((tx) => claimCrisisReminder(tx, studentId!, now));
        await send?.();
      } catch {
        logger.error("crisis_signal.reminder_failed");
      }
    }
    if (groups.length < BATCH) break;
    after = groups.at(-1)?.studentId ?? undefined;
  }
}

/** ปิดเรื่องเร่งด่วนของทุกคนในทีมเมื่อมีผู้เปิดเคสรับดูแลแล้ว */
export async function closeCrisisSignals(tx: Prisma.TransactionClient, studentId: string, now: Date): Promise<void> {
  await tx.alert.updateMany({
    where: { ...crisisWhere, studentId, status: { not: AlertStatus.CLOSED }, recipient: { NOT: { advisorAssignments: { some: { studentId, isActive: true } } } } },
    data: { status: AlertStatus.CLOSED, acknowledgedAt: now, closedAt: now, resolutionNote: "เปิดเคสติดตามแล้ว" },
  });
}

/** รายชื่อที่ผู้เชี่ยวชาญต้องติดต่อโดยเร็ว พร้อมเบอร์โทรและสถานะว่ามีใครดูแลแล้วหรือยัง */
export async function listCrisisSignals(userId: string) {
  const alerts = await prisma.alert.findMany({
    where: { ...crisisWhere, recipientUserId: userId, status: AlertStatus.OPEN, studentId: { not: null } },
    orderBy: { createdAt: "desc" }, distinct: ["studentId"], take: 50,
    select: { id: true, createdAt: true, studentId: true },
  });
  const studentIds = alerts.flatMap(({ studentId }) => studentId ?? []);
  if (!studentIds.length) return [];
  const [students, cases, taken] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: studentIds }, isActive: true },
      select: { id: true, name: true, studentId: true, studyYear: true, phone: true, guardianPhone: true },
    }),
    prisma.caseReferral.findMany({
      where: { studentId: { in: studentIds }, target: ReferralTarget.COUNSELING_CENTER, status: { in: ACTIVE_REFERRAL_STATUSES } },
      select: { studentId: true, acceptedBy: { select: { name: true } } },
    }),
    prisma.alert.findMany({
      where: {
        ...crisisWhere, studentId: { in: studentIds }, recipientUserId: { not: userId }, acknowledgedAt: { not: null },
      },
      orderBy: { acknowledgedAt: "asc" },
      select: { studentId: true, createdAt: true, recipient: { select: { name: true } } },
    }),
  ]);
  const caseByStudent = new Map(cases.map((item) => [item.studentId, item.acceptedBy?.name ?? null]));
  const studentById = new Map(students.map((student) => [student.id, student]));
  return alerts.flatMap(({ id, createdAt, studentId }) => {
    const student = studentById.get(studentId ?? "");
    if (!student) return [];
    return [{
      id,
      createdAt,
      student: {
        id: student.id, name: student.name, studentId: formatStudentIdForResponse(student.studentId),
        year: inferStudyYear(student.studentId, student.studyYear), phone: student.phone, guardianPhone: student.guardianPhone,
      },
      hasOpenCase: caseByStudent.has(student.id),
      caseOwnerName: caseByStudent.get(student.id) ?? null,
      /** คนในทีมหรือที่ปรึกษาที่รับทราบรอบเดียวกันแล้ว */
      acknowledgedBy: [...new Set(taken
        .filter((row) => row.studentId === student.id && row.createdAt.getTime() >= createdAt.getTime() - 60_000)
        .map(({ recipient }) => recipient.name))],
    }];
  });
}
