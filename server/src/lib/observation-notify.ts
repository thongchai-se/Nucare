import { AlertPriority, AlertStatus, AlertType, BehaviorSeverity, Role, type Prisma } from "@prisma/client";
import { escalationHours, HOUR_MS, isReminderDue, reminderDueWhere } from "./escalation-config";
import { emailRecipients, findFollowUpStaff, recordFollowUp } from "./follow-up-notification";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { buildUserHasRoleWhere } from "./roles";

export const OBSERVATION_SOURCE = "BehaviorRecord";
/** เตือนครั้งที่เท่าไรจึงเพิ่มเจ้าหน้าที่ กรณีที่ปรึกษายังไม่รับเรื่อง */
const STAFF_REMINDER_COUNT = 2;
const BATCH = 100;
const selectRecipient = { id: true, email: true } as const;

const observationEmail = {
  subject: "[NUCare] มีข้อสังเกตนักศึกษาที่ควรติดตามเร็ว",
  text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูและรับเรื่อง",
};
const reminderEmail = {
  subject: "[NUCare] ข้อสังเกตนักศึกษายังไม่มีผู้รับเรื่อง",
  text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูและรับเรื่อง",
};

const activeAdvisorWhere = {
  isActive: true,
  AND: [
    { OR: [buildUserHasRoleWhere(Role.ADVISOR), buildUserHasRoleWhere(Role.INSTRUCTOR)] },
    { NOT: buildUserHasRoleWhere(Role.EXECUTIVE) },
  ],
} satisfies Prisma.UserWhereInput;

/** ที่ปรึกษาที่ยังใช้งานได้ของนิสิต */
export function findActiveAdvisors(tx: Prisma.TransactionClient, studentId: string) {
  return tx.user.findMany({
    where: { ...activeAdvisorWhere, advisorAssignments: { some: { studentId, isActive: true } } },
    select: selectRecipient,
  });
}

/** ที่ปรึกษาปัจจุบันของนักศึกษาหลายคนในคำสั่งเดียว */
export function findActiveAdvisorsOf(tx: Prisma.TransactionClient, studentIds: string[]) {
  return tx.studentAdvisorAssignment.findMany({
    where: { studentId: { in: studentIds }, isActive: true, advisor: activeAdvisorWhere },
    select: { studentId: true, advisor: { select: selectRecipient } },
  });
}

type ObservationRow = { id: string; studentId: string; instructorId: string; category: string; details: string };

/** แจ้งเตือนสำหรับเจ้าหน้าที่ ระบุชื่อนิสิตเพราะเจ้าหน้าที่ดูแลหลายคน */
const staffAlert = (record: ObservationRow, studentName: string) => ({
  actorUserId: record.instructorId,
  studentId: record.studentId,
  type: AlertType.BEHAVIOR_REPORTED,
  sourceType: OBSERVATION_SOURCE,
  sourceId: record.id,
  title: `ข้อสังเกตจากอาจารย์ · ${studentName}`,
  message: `${record.category}: ${record.details}`,
});

/**
 * บันทึกข้อสังเกตและส่งถึงที่ปรึกษา ถ้าไม่มีที่ปรึกษาจึงส่งให้เจ้าหน้าที่
 * ระดับรุนแรงส่งอีเมลด้วย โดยไม่มีชื่อนิสิตหรือรายละเอียด
 */
export async function recordObservation(input: {
  reporterUserId: string;
  studentId: string;
  observedAt: Date;
  category: string;
  details: string;
  severity: BehaviorSeverity;
}) {
  const severe = input.severity === BehaviorSeverity.HIGH;
  const result = await prisma.$transaction(async (tx) => {
    const behaviorRecord = await tx.behaviorRecord.create({
      data: {
        studentId: input.studentId,
        instructorId: input.reporterUserId,
        observedAt: input.observedAt,
        category: input.category,
        details: input.details,
        severity: input.severity,
      },
      include: { student: { select: { name: true } } },
    });
    const { student, ...record } = behaviorRecord;
    const advisors = await findActiveAdvisors(tx, input.studentId);
    const staff = advisors.length ? [] : await findFollowUpStaff(tx);
    const priority = severe ? AlertPriority.HIGH : AlertPriority.MEDIUM;
    const alert = staffAlert(record, student.name);
    // หน้าที่ปรึกษาแสดงชื่อนิสิตแยกอยู่แล้ว
    const sendAdvisors = await recordFollowUp(tx, advisors, { ...alert, priority, title: "ข้อสังเกตจากอาจารย์" }, observationEmail);
    const sendStaff = await recordFollowUp(tx, staff, { ...alert, priority }, observationEmail);
    return {
      behaviorRecord: record,
      notifiedAdvisorCount: advisors.length,
      notifiedStaffCount: staff.length,
      send: () => Promise.all([sendAdvisors(), sendStaff()]),
    };
  });
  const { send, ...saved } = result;
  if (severe) void send().catch(() => logger.error("observation.email_failed"));
  if (!saved.notifiedAdvisorCount && !saved.notifiedStaffCount) logger.error("observation.no_eligible_recipient");
  return saved;
}

/** ข้อความตอบผู้แจ้งตามผู้ที่ได้รับเรื่องจริง */
export function observationSavedMessage(saved: { notifiedAdvisorCount: number; notifiedStaffCount: number }): string {
  if (saved.notifiedAdvisorCount) return "บันทึกข้อสังเกตแล้ว — ส่งสัญญาณถึงที่ปรึกษาของนักศึกษาแล้ว";
  if (saved.notifiedStaffCount) return "บันทึกข้อสังเกตแล้ว นักศึกษาคนนี้ยังไม่มีที่ปรึกษา จึงส่งให้งานพัฒนานักศึกษาดูแล";
  return "บันทึกข้อสังเกตแล้ว แต่ยังไม่มีผู้รับเรื่อง กรุณาโทรแจ้งงานพัฒนานักศึกษา";
}

/** เตือนข้อสังเกตรุนแรงที่ยังไม่มีใครรับเรื่อง และเพิ่มเจ้าหน้าที่เมื่อที่ปรึกษาไม่ตอบหรือไม่อยู่แล้ว */
export async function claimObservationReminder(tx: Prisma.TransactionClient, id: string, now: Date) {
  await tx.$queryRaw`SELECT id FROM "BehaviorRecord" WHERE id = ${id} FOR UPDATE`;
  const record = await tx.behaviorRecord.findFirst({
    where: { id, severity: BehaviorSeverity.HIGH, student: { isActive: true } },
    include: { student: { select: { name: true } } },
  });
  if (!record) return;
  const copies = await tx.alert.findMany({
    where: { type: AlertType.BEHAVIOR_REPORTED, sourceType: OBSERVATION_SOURCE, sourceId: id },
    select: {
      id: true, status: true, escalationCount: true, lastEscalatedAt: true,
      recipient: { select: { ...selectRecipient, isActive: true } },
    },
  });
  // มีคนรับเรื่องหรือปิดเรื่องแล้วอย่างน้อยหนึ่งคน
  if (!copies.length || copies.some(({ status }) => status !== AlertStatus.OPEN)) return;
  const last = copies.reduce((latest, copy) => copy.escalationCount > latest.escalationCount ? copy : latest);
  const intervalMs = escalationHours().highRisk * HOUR_MS;
  if (!isReminderDue({ ...last, createdAt: record.createdAt }, intervalMs, now)) return;

  const count = last.escalationCount + 1;
  const progress = { escalationCount: count, lastEscalatedAt: now };
  await tx.alert.updateMany({ where: { id: { in: copies.map((copy) => copy.id) } }, data: progress });
  const reachable = copies.flatMap(({ recipient }) => recipient.isActive ? [recipient] : []);
  const known = new Set(copies.map(({ recipient }) => recipient.id));
  const staff = count >= STAFF_REMINDER_COUNT || !reachable.length
    ? (await findFollowUpStaff(tx)).filter((user) => !known.has(user.id))
    : [];
  const sendStaff = await recordFollowUp(tx, staff, {
    ...staffAlert(record, record.student.name), ...progress, priority: AlertPriority.HIGH, isEscalation: true,
  }, reminderEmail);
  return async () => { await Promise.all([emailRecipients(reachable, reminderEmail), sendStaff()]); };
}

/** ตรวจข้อสังเกตรุนแรงที่ครบเวลาเตือน รายการที่เตือนแล้วหลุดจากเงื่อนไขเองจึงไม่วนซ้ำ */
export async function remindUnansweredObservations(now = new Date()): Promise<void> {
  const intervalMs = escalationHours().highRisk * HOUR_MS;
  const cutoff = new Date(now.getTime() - intervalMs);
  let after: string | undefined;
  while (true) {
    const groups = await prisma.alert.findMany({
      where: {
        type: AlertType.BEHAVIOR_REPORTED, sourceType: OBSERVATION_SOURCE, priority: AlertPriority.HIGH,
        status: AlertStatus.OPEN, createdAt: { lte: cutoff }, ...reminderDueWhere(intervalMs, now),
        sourceId: after ? { gt: after } : { not: null },
      },
      distinct: ["sourceId"], orderBy: { sourceId: "asc" }, select: { sourceId: true }, take: BATCH,
    });
    for (const { sourceId } of groups) {
      try {
        const send = await prisma.$transaction((tx) => claimObservationReminder(tx, sourceId!, now));
        await send?.();
      } catch {
        logger.error("observation.reminder_failed");
      }
    }
    if (groups.length < BATCH) break;
    after = groups.at(-1)?.sourceId ?? undefined;
  }
}
