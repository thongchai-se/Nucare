import { AlertStatus, CrisisContactOutcome, ReferralTarget, Role, type Prisma } from "@prisma/client";
import { ACTIVE_REFERRAL_STATUSES } from "../active-referral";
import { escalationHours, HOUR_MS, isReminderDue, reminderDueWhere } from "../escalation-config";
import {
  activeRecipientWhere, emailRecipients, findFollowUpStaff, findSpecialists, recordFollowUp, type Recipient,
} from "../follow-up-notification";
import { logger } from "../logger";
import { prisma } from "../prisma";
import { formatStudentIdForResponse, inferStudyYear } from "../user-format";
import { CRISIS_CODE, crisisWhere, loadCrisisContacts } from "./crisis-contact";
import type { WellnessTrendSignalCode } from "./wellness-signals";

const CRISIS_ALERT_COOLDOWN_MS = 24 * HOUR_MS;
const BATCH = 100;
const selectRecipient = { id: true, email: true } as const;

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
 * แจ้งที่ปรึกษา ผู้เชี่ยวชาญ และงานพัฒนานักศึกษาพร้อมกันเมื่อแชทพบ SELF_HARM_CRISIS
 * ผู้เรียกต้องล็อกบัญชีนักศึกษาไว้แล้ว เพื่อไม่ให้แจ้งซ้ำภายใน 24 ชม. คืนฟังก์ชันส่งอีเมลสำหรับเรียกหลัง commit
 */
export async function notifyAdvisorsOfWellnessSignals(
  tx: Prisma.TransactionClient,
  studentId: string,
  codes: readonly WellnessTrendSignalCode[],
  now = new Date(),
): Promise<(() => Promise<void>) | null> {
  if (!shouldNotifyCrisisWellness(codes)) return null;
  const finished = await tx.crisisContact.findFirst({
    where: { studentId, outcome: { not: CrisisContactOutcome.UNREACHABLE } }, orderBy: { createdAt: "desc" }, select: { createdAt: true },
  });
  // รอบที่บันทึกผลหรือเปิดเคสแล้วจบไป ข้อความใหม่หลังจากนั้นต้องแจ้งทันทีแม้ยังไม่ครบ 24 ชม.
  const since = Math.max(now.getTime() - CRISIS_ALERT_COOLDOWN_MS, finished?.createdAt.getTime() ?? 0);
  const recent = await tx.alert.findFirst({
    where: {
      ...crisisWhere, studentId,
      createdAt: { gte: new Date(since) },
      status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] },
    },
    select: { id: true },
  });
  if (recent) return null;

  const [student, assignments, specialists, staff] = await Promise.all([
    tx.user.findUniqueOrThrow({ where: { id: studentId }, select: { name: true } }),
    tx.studentAdvisorAssignment.findMany({
      where: { studentId, isActive: true, advisor: activeRecipientWhere(Role.ADVISOR) },
      select: { advisor: { select: selectRecipient } },
    }),
    findSpecialists(tx),
    findFollowUpStaff(tx),
  ]);
  const teamById = new Map([...specialists, ...staff].map((user) => [user.id, user]));
  const team = [...teamById.values()];
  const advisors = [...new Map(assignments.map(({ advisor }) => [advisor.id, advisor])).values()]
    .filter(({ id }) => !teamById.has(id));
  if (!team.length && !advisors.length) logger.error("crisis_signal.no_eligible_recipient");

  // หน้าที่ปรึกษาแสดงชื่อนักศึกษาแยกอยู่แล้ว
  const sendAdvisors = await recordFollowUp(tx, advisors, crisisAlert(studentId), crisisEmail);
  const sendTeam = await recordFollowUp(tx, team, crisisAlert(studentId, student.name), crisisEmail);
  return async () => { await Promise.all([sendAdvisors(), sendTeam()]); };
}

/** เตือนซ้ำเมื่อยังไม่มีใครรับเรื่อง และเพิ่มเจ้าหน้าที่ที่เพิ่งเข้าทีมหลังแจ้งครั้งแรก */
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

/** ข้อมูลที่ใช้ติดต่อนักศึกษาที่ต้องช่วยโดยเร็ว */
export const contactStudentSelect = {
  id: true, name: true, studentId: true, studyYear: true, phone: true, guardianPhone: true, email: true,
} satisfies Prisma.UserSelect;

/** จัดรูปแบบรหัสและชั้นปีให้ตรงกับหน้าอื่น */
export const toContactStudent = (student: Prisma.UserGetPayload<{ select: typeof contactStudentSelect }>) => ({
  id: student.id, name: student.name, studentId: formatStudentIdForResponse(student.studentId),
  year: inferStudyYear(student.studentId, student.studyYear), phone: student.phone, guardianPhone: student.guardianPhone,
  email: student.email,
});

/** รายชื่อที่ยังไม่มีใครบันทึกว่าปลอดภัย เตือนผิด หรือเปิดเคส พร้อมเบอร์โทร จำนวนครั้ง และผลการติดต่อที่ผ่านมา */
export async function listCrisisSignals(userId: string) {
  const alerts = await prisma.alert.findMany({
    where: { ...crisisWhere, recipientUserId: userId, status: { not: AlertStatus.CLOSED }, studentId: { not: null } },
    orderBy: { createdAt: "desc" }, distinct: ["studentId"], take: 50,
    select: { id: true, createdAt: true, studentId: true },
  });
  const studentIds = alerts.flatMap(({ studentId }) => studentId ?? []);
  if (!studentIds.length) return [];
  const [students, contacts, cases, taken] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: studentIds }, isActive: true },
      select: {
        ...contactStudentSelect,
        wellnessTrendSummaries: {
          where: { signalCode: CRISIS_CODE, resolvedAt: null }, select: { occurrenceCount: true, lastDetectedAt: true },
        },
      },
    }),
    loadCrisisContacts(prisma, studentIds),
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
    const signal = student?.wellnessTrendSummaries[0];
    if (!student || !signal) return [];
    return [{
      id,
      createdAt,
      occurrenceCount: signal.occurrenceCount,
      lastDetectedAt: signal.lastDetectedAt,
      contact: contacts.get(student.id) ?? null,
      student: toContactStudent(student),
      hasOpenCase: caseByStudent.has(student.id),
      caseOwnerName: caseByStudent.get(student.id) ?? null,
      /** คนในทีมหรือที่ปรึกษาที่รับทราบรอบเดียวกันแล้ว */
      acknowledgedBy: [...new Set(taken
        .filter((row) => row.studentId === student.id && row.createdAt.getTime() >= createdAt.getTime() - 60_000)
        .map(({ recipient }) => recipient.name))],
    }];
  });
}
