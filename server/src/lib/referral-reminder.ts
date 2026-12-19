import { AlertPriority, AlertStatus, AlertType, ReferralStatus, ReferralTarget, Role, type Prisma } from "@prisma/client";
import { escalationHours, HOUR_MS } from "./escalation-config";
import { activeRecipientWhere, recordFollowUp } from "./follow-up-notification";
import { buildCloseReferralAlertWhere } from "./close-referral-alerts";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { buildUserHasRoleWhere } from "./roles";
import { WELFARE_REFERRAL_LABEL } from "./student-development-case-view";

export const MAX_REFERRAL_REMINDERS = 3;
const BATCH = 100;
const selectRecipient = { id: true, email: true } as const;
const loginToAccept = "กรุณาเข้าสู่ระบบ NUCare เพื่อตรวจสอบและรับเคส";

const recipientRole = {
  [ReferralTarget.COUNSELING_CENTER]: Role.MENTAL_HEALTH,
  [ReferralTarget.STUDENT_DEVELOPMENT]: Role.STUDENT_DEVELOPMENT,
} as const;

type NewReferral = {
  id: string;
  studentId: string;
  target: ReferralTarget;
  reason: string;
  isUrgent: boolean;
};

/** ช่วงรอก่อนเตือน เคสด่วนสั้นกว่าเคสทั่วไป */
export function referralReminderInterval(isUrgent: boolean): number {
  const hours = escalationHours();
  return (isUrgent ? hours.urgentReferral : hours.referral) * HOUR_MS;
}

/** ครบเวลาเตือนเมื่อนับจากวันที่ส่งหรือการเตือนครั้งล่าสุด และยังไม่ครบจำนวนครั้ง */
export function isReferralReminderDue(
  referral: { isUrgent: boolean; createdAt: Date },
  last: { escalationCount: number; lastEscalatedAt: Date | null } | null,
  now: Date,
): boolean {
  if ((last?.escalationCount ?? 0) >= MAX_REFERRAL_REMINDERS) return false;
  const since = last?.lastEscalatedAt ?? referral.createdAt;
  return since.getTime() + referralReminderInterval(referral.isUrgent) <= now.getTime();
}

/** แจ้งทีมปลายทางทั้งในระบบและอีเมล อีเมลไม่มีชื่อนิสิตหรือเหตุผลส่งต่อ ความล้มเหลวไม่ย้อนเคสที่บันทึกแล้ว */
export async function notifyReferralReceived(referral: NewReferral, actorUserId: string): Promise<void> {
  try {
    const team = await prisma.user.findMany({
      where: activeRecipientWhere(recipientRole[referral.target]), select: selectRecipient,
    });
    if (!team.length) logger.error("referral.no_eligible_recipient");
    const welfare = referral.target === ReferralTarget.STUDENT_DEVELOPMENT;
    const send = await prisma.$transaction((tx) => recordFollowUp(tx, team, {
      actorUserId,
      studentId: referral.studentId,
      type: AlertType.REFERRAL_RECEIVED,
      priority: referral.isUrgent ? AlertPriority.HIGH : AlertPriority.MEDIUM,
      title: welfare ? "เคสประสานการดูแลใหม่" : "มีเคสส่งต่อใหม่",
      message: welfare ? WELFARE_REFERRAL_LABEL : referral.reason,
      sourceType: "CaseReferral",
      sourceId: referral.id,
    }, {
      subject: `[NUCare] ${referral.isUrgent ? "มีเคสส่งต่อด่วน" : "มีเคสส่งต่อใหม่"}`,
      text: loginToAccept,
    }));
    void send().catch(() => logger.error("referral.email_failed"));
  } catch {
    logger.error("referral.notify_failed");
  }
}

const askSender = "กรุณาโทรประสานทีมปลายทาง และติดตามนักศึกษาระหว่างรอ";

/** เตือนทีมปลายทางและผู้ส่งเมื่อเคสยังไม่มีผู้รับ ล็อกเคสเพื่อไม่ให้เตือนซ้ำหรือชนกับการกดรับ */
export async function claimReferralReminder(tx: Prisma.TransactionClient, id: string, now: Date) {
  await tx.$queryRaw`SELECT id FROM "CaseReferral" WHERE id = ${id} FOR UPDATE`;
  const referral = await tx.caseReferral.findFirst({
    where: { id, status: ReferralStatus.PENDING, advisorId: { not: null }, student: { isActive: true } },
    select: {
      studentId: true, advisorId: true, target: true, isUrgent: true, createdAt: true,
      declines: { select: { userId: true } }, student: { select: { name: true } },
    },
  });
  if (!referral) return;
  const group = { sourceType: "CaseReferral", sourceId: id, type: AlertType.REFERRAL_RECEIVED };
  const last = await tx.alert.findFirst({
    where: { ...group, isEscalation: true },
    orderBy: { escalationCount: "desc" },
    select: { escalationCount: true, lastEscalatedAt: true },
  });
  if (!isReferralReminderDue(referral, last, now)) return;

  const declined = referral.declines.map(({ userId }) => userId);
  const [team, sender] = await Promise.all([
    tx.user.findMany({
      where: { ...activeRecipientWhere(recipientRole[referral.target]), id: { notIn: declined } }, select: selectRecipient,
    }),
    tx.user.findFirst({
      where: { id: referral.advisorId!, isActive: true, NOT: buildUserHasRoleWhere(Role.EXECUTIVE) }, select: selectRecipient,
    }),
  ]);
  // ไม่มีคนในทีมรับได้เลย ต้องให้ผู้ดูแลระบบรู้
  const receivers = team.length
    ? team
    : await tx.user.findMany({ where: activeRecipientWhere(Role.ADMIN), select: selectRecipient });

  await tx.alert.updateMany({
    where: buildCloseReferralAlertWhere(id),
    data: { status: AlertStatus.CLOSED, closedAt: now },
  });
  const source = { studentId: referral.studentId, sourceType: "CaseReferral", sourceId: id };
  const priority = referral.isUrgent ? AlertPriority.CRITICAL : AlertPriority.HIGH;
  const sendTeam = await recordFollowUp(tx, receivers, {
    ...source,
    type: AlertType.REFERRAL_RECEIVED,
    priority,
    title: referral.isUrgent ? "เคสด่วนยังไม่มีผู้รับ" : "เคสส่งต่อยังไม่มีผู้รับ",
    message: loginToAccept,
    dueAt: new Date(now.getTime() + referralReminderInterval(referral.isUrgent)),
    escalationCount: (last?.escalationCount ?? 0) + 1,
    lastEscalatedAt: now,
    isEscalation: true,
  });
  const sendSender = await recordFollowUp(tx, sender ? [sender] : [], {
    ...source,
    type: AlertType.ADVISOR_FOLLOW_UP,
    priority,
    title: `${referral.student.name} ยังไม่มีผู้รับเคส`,
    message: askSender,
    isEscalation: true,
  }, { subject: "[NUCare] เคสที่คุณส่งต่อยังไม่มีผู้รับ", text: askSender });
  return async () => { await Promise.all([sendTeam(), sendSender()]); };
}

/** ตรวจเคสที่บุคลากรส่งต่อและยังรอรับ แยกธุรกรรมต่อเคส คำขอตรงของนิสิตใช้คิวเปิดให้ทีมอยู่แล้ว */
export async function remindUnacceptedReferrals(now = new Date()): Promise<void> {
  let after: string | undefined;
  while (true) {
    const referrals = await prisma.caseReferral.findMany({
      where: {
        id: after ? { gt: after } : undefined,
        status: ReferralStatus.PENDING,
        advisorId: { not: null },
        OR: [true, false].map((isUrgent) => ({
          isUrgent, createdAt: { lte: new Date(now.getTime() - referralReminderInterval(isUrgent)) },
        })),
      },
      select: { id: true, isUrgent: true, createdAt: true },
      orderBy: { id: "asc" },
      take: BATCH,
    });
    const reminders = await prisma.alert.groupBy({
      by: ["sourceId"],
      where: {
        sourceType: "CaseReferral", type: AlertType.REFERRAL_RECEIVED, isEscalation: true,
        sourceId: { in: referrals.map(({ id }) => id) },
      },
      _max: { escalationCount: true, lastEscalatedAt: true },
    });
    const lastById = new Map(reminders.map(({ sourceId, _max }) => [sourceId, _max]));
    for (const referral of referrals) {
      const last = lastById.get(referral.id);
      if (!isReferralReminderDue(referral, last
        ? { escalationCount: last.escalationCount ?? 0, lastEscalatedAt: last.lastEscalatedAt }
        : null, now)) continue;
      try {
        const send = await prisma.$transaction((tx) => claimReferralReminder(tx, referral.id, now));
        await send?.();
      } catch {
        logger.error("referral.reminder_failed");
      }
    }
    if (referrals.length < BATCH) break;
    after = referrals.at(-1)?.id;
  }
}
