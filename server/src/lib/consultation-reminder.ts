import { AlertPriority, AlertStatus, AlertType, ConsultationOfferStatus, ConsultationRequestStatus, ReferralStatus, Role, type Prisma } from "@prisma/client";
import { ACTIVE_CONSULTATION_STATUSES } from "./active-consultation";
import { escalationHours, HOUR_MS, isReminderDue, MAX_REMINDERS, reminderDueWhere } from "./escalation-config";
import { activeRecipientWhere, emailRecipients, findFollowUpStaff, recordFollowUp } from "./follow-up-notification";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { buildUserHasRoleWhere } from "./roles";
import { studentUpdateEmail } from "./student-notification";

/** แจ้งเตือนถึงเจ้าหน้าที่เรื่องคำขอปรึกษาที่ไม่มีอาจารย์ตอบ แยกจากแจ้งเตือนของอาจารย์และนิสิต */
export const CONSULTATION_STAFF_SOURCE = "ConsultationFollowUp";
/** แจ้งงานพัฒนานักศึกษาว่ามีคำขอปรึกษาใหม่ ยังไม่ต้องดำเนินการเพราะอาจารย์เป็นผู้ตอบ */
export const CONSULTATION_NOTICE_SOURCE = "ConsultationNotice";
/** เตือนครั้งที่เท่าไรจึงแจ้งเจ้าหน้าที่และบอกนิสิตว่าเลือกคนอื่นได้ */
const STAFF_REMINDER_COUNT = 2;
const BATCH = 100;
const selectRecipient = { id: true, email: true } as const;
const unavailableTeacherNote = "อาจารย์ไม่อยู่ในระบบแล้ว";

const availableTeacherWhere = { isActive: true, ...buildUserHasRoleWhere(Role.ADVISOR) } satisfies Prisma.UserWhereInput;

const newRequestEmail = {
  subject: "[NUCare] มีนักศึกษาขอรับคำปรึกษา",
  text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูและตอบคำขอ",
};
const reminderEmail = {
  subject: "[NUCare] มีคำขอปรึกษาที่ยังไม่ได้ตอบ",
  text: "นักศึกษายังรอคำตอบจากคุณ กรุณาเข้าสู่ระบบ NUCare เพื่อรับคำขอหรือแจ้งว่าไม่สะดวก",
};

/** อีเมลถึงอาจารย์เมื่อมีคำขอใหม่ ไม่มีชื่อนิสิตหรือเรื่องที่ขอ และไม่กระทบคำขอที่บันทึกแล้ว */
export function sendConsultationRequestEmail(teacher: { id: string; email: string | null }): void {
  void emailRecipients([teacher], newRequestEmail).catch(() => logger.error("consultation.email_failed"));
}

/** แจ้งงานพัฒนานักศึกษาพร้อมกับอาจารย์ บอกเพียงใครขอถึงใคร ไม่ส่งหัวข้อหรือรายละเอียดที่นักศึกษาเขียน */
export async function notifyStaffOfConsultation(tx: Prisma.TransactionClient, request: {
  id: string; student: { id: string; name: string }; teacher: { id: string; name: string };
}) {
  const staff = await tx.user.findMany({
    where: { ...activeRecipientWhere(Role.STUDENT_DEVELOPMENT), id: { not: request.teacher.id } }, select: selectRecipient,
  });
  return { staffIds: staff.map(({ id }) => id), send: await recordFollowUp(tx, staff, {
    actorUserId: request.student.id, studentId: request.student.id, type: AlertType.ADVISOR_FOLLOW_UP,
    priority: AlertPriority.MEDIUM, sourceType: CONSULTATION_NOTICE_SOURCE, sourceId: request.id,
    title: `${request.student.name} ขอปรึกษาอาจารย์`,
    message: `ส่งคำขอถึง ${request.teacher.name} แล้ว ระบบจะแจ้งอีกครั้งหากอาจารย์ยังไม่ตอบ`,
  }, { subject: "[NUCare] มีนักศึกษาขอปรึกษาอาจารย์", text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูรายละเอียด" }) };
}

/** เตือนอาจารย์ซ้ำ ตั้งแต่ครั้งที่สองแจ้งเจ้าหน้าที่และนิสิตด้วย ล็อกคำขอเพื่อไม่ให้ชนกับการกดรับ */
export async function claimConsultationReminder(tx: Prisma.TransactionClient, id: string, now: Date) {
  await tx.$queryRaw`SELECT id FROM "ConsultationRequest" WHERE id = ${id} FOR UPDATE`;
  const request = await tx.consultationRequest.findFirst({
    where: { id, status: ConsultationRequestStatus.PENDING, student: { isActive: true }, teacher: availableTeacherWhere },
    select: {
      studentId: true, createdAt: true,
      alert: { select: { id: true, escalationCount: true, lastEscalatedAt: true } },
      teacher: { select: { id: true, name: true, email: true } },
      student: { select: { id: true, name: true, email: true } },
    },
  });
  const intervalMs = escalationHours().consultation * HOUR_MS;
  if (!request?.alert || !isReminderDue({ ...request.alert, createdAt: request.createdAt }, intervalMs, now)) return;

  const count = request.alert.escalationCount + 1;
  await tx.alert.update({
    where: { id: request.alert.id },
    data: {
      status: AlertStatus.OPEN, acknowledgedAt: null, priority: AlertPriority.HIGH,
      escalationCount: count, lastEscalatedAt: now,
    },
  });
  const sends = [() => emailRecipients([request.teacher], reminderEmail)];
  // ช่วงเตือนรายสัปดาห์ให้เจ้าหน้าที่เห็นอีกครั้งด้วย โดยไม่ทิ้งสำเนาเก่าซ้อนกัน
  if (count > MAX_REMINDERS) {
    await tx.alert.updateMany({
      where: { sourceType: CONSULTATION_STAFF_SOURCE, sourceId: id, status: { not: AlertStatus.CLOSED } },
      data: { status: AlertStatus.CLOSED, closedAt: now },
    });
  }
  if (count === STAFF_REMINDER_COUNT || count > MAX_REMINDERS) {
    // เรื่องเดียวกันเปลี่ยนเป็นงานที่ต้องประสานแล้ว จึงปิดแจ้งเตือนตอนส่งคำขอ
    await tx.alert.updateMany({
      where: { sourceType: CONSULTATION_NOTICE_SOURCE, sourceId: id, status: { not: AlertStatus.CLOSED } },
      data: { status: AlertStatus.CLOSED, closedAt: now },
    });
    sends.push(await recordFollowUp(tx, await findFollowUpStaff(tx), {
      studentId: request.studentId, type: AlertType.ADVISOR_FOLLOW_UP, priority: AlertPriority.HIGH,
      sourceType: CONSULTATION_STAFF_SOURCE, sourceId: id, isEscalation: true,
      title: `${request.student.name} ยังไม่ได้รับคำตอบจากอาจารย์`,
      message: `ส่งคำขอปรึกษาถึง ${request.teacher.name} กรุณาช่วยประสานอาจารย์หรือติดต่อนักศึกษา`,
    }, { subject: "[NUCare] มีคำขอปรึกษาที่อาจารย์ยังไม่ตอบ", text: "กรุณาเข้าสู่ระบบ NUCare เพื่อช่วยประสาน" }));
  }
  if (count === STAFF_REMINDER_COUNT) {
    sends.push(await recordFollowUp(tx, [request.student], {
      studentId: request.studentId, type: AlertType.ADVISOR_FOLLOW_UP,
      sourceType: "ConsultationRequest", sourceId: id,
      title: "อาจารย์ยังไม่ตอบคำขอของคุณ",
      message: "รอต่อได้ หรือยกเลิกคำขอแล้วเลือกอาจารย์ท่านอื่น",
    }, studentUpdateEmail()));
  }
  return async () => { await Promise.all(sends.map((send) => send())); };
}

/** ยกเลิกคำขอและนัดของอาจารย์ที่ปิดบัญชีหรือไม่ใช่อาจารย์แล้ว เพื่อให้นิสิตเลือกคนใหม่ได้ */
export async function releaseUnavailableTeacherRequest(tx: Prisma.TransactionClient, id: string, now: Date) {
  const [request] = await tx.consultationRequest.updateManyAndReturn({
    where: { id, status: { in: ACTIVE_CONSULTATION_STATUSES }, teacher: { is: { NOT: availableTeacherWhere } } },
    data: { status: ConsultationRequestStatus.CANCELLED, closedAt: now, advisorNote: unavailableTeacherNote },
    select: { studentId: true, alertId: true, student: { select: { name: true } } },
  });
  if (!request) return;
  await tx.consultationScheduleOffer.updateMany({
    where: { requestId: id, status: ConsultationOfferStatus.PENDING }, data: { status: ConsultationOfferStatus.CANCELLED },
  });
  if (request.alertId) {
    await tx.alert.updateMany({ where: { id: request.alertId }, data: { status: AlertStatus.CLOSED, closedAt: now } });
  }
  const [staff, student] = await Promise.all([
    findFollowUpStaff(tx),
    tx.user.findFirst({ where: { id: request.studentId, ...activeRecipientWhere(Role.STUDENT) }, select: selectRecipient }),
  ]);
  const alert = { studentId: request.studentId, type: AlertType.ADVISOR_FOLLOW_UP, priority: AlertPriority.HIGH, sourceId: id };
  const sends = [
    await recordFollowUp(tx, staff, {
      ...alert, sourceType: CONSULTATION_STAFF_SOURCE,
      title: `คำขอปรึกษาของ ${request.student.name} ถูกยกเลิก`,
      message: "อาจารย์ที่รับคำขอไม่อยู่ในระบบแล้ว กรุณาติดต่อนักศึกษาเพื่อหาผู้ดูแลต่อ",
    }, { subject: "[NUCare] มีคำขอปรึกษาที่ไม่มีอาจารย์ดูแล", text: "กรุณาเข้าสู่ระบบ NUCare เพื่อช่วยประสาน" }),
    await recordFollowUp(tx, student ? [student] : [], {
      ...alert, sourceType: "ConsultationRequest",
      title: "คำขอปรึกษาของคุณถูกยกเลิก",
      message: "อาจารย์ท่านนี้ไม่อยู่ในระบบแล้ว กรุณาเลือกอาจารย์ท่านอื่น",
    }, studentUpdateEmail()),
  ];
  return async () => { await Promise.all(sends.map((send) => send())); };
}

/** ปิดแจ้งเตือนของเจ้าหน้าที่เมื่อคำขอได้รับคำตอบหรือถูกยกเลิกแล้ว */
async function closeAnsweredStaffAlerts(now: Date) {
  const where = {
    status: AlertStatus.OPEN,
    OR: [{ sourceType: CONSULTATION_STAFF_SOURCE, isEscalation: true }, { sourceType: CONSULTATION_NOTICE_SOURCE }],
  };
  const alerts = await prisma.alert.findMany({ where, distinct: ["sourceId"], select: { sourceId: true } });
  if (!alerts.length) return;
  const ids = alerts.flatMap(({ sourceId }) => sourceId ?? []);
  // แจ้งเพื่อทราบมีทั้งคำขอถึงอาจารย์ และคำขอนัดผู้เชี่ยวชาญหรืองานพัฒนานักศึกษาซึ่งเก็บเป็นเคส
  const [waiting, waitingReferrals] = await Promise.all([
    prisma.consultationRequest.findMany({
      where: { id: { in: ids }, status: ConsultationRequestStatus.PENDING }, select: { id: true },
    }),
    prisma.caseReferral.findMany({ where: { id: { in: ids }, status: ReferralStatus.PENDING }, select: { id: true } }),
  ]);
  const stillWaiting = new Set([...waiting, ...waitingReferrals].map(({ id }) => id));
  const answered = ids.filter((id) => !stillWaiting.has(id));
  if (answered.length) {
    await prisma.alert.updateMany({
      where: { ...where, sourceId: { in: answered } }, data: { status: AlertStatus.CLOSED, closedAt: now },
    });
  }
}

type Claim = (tx: Prisma.TransactionClient, id: string, now: Date) => Promise<(() => Promise<void>) | undefined>;

/** ไล่ทุกคำขอที่เข้าเงื่อนไข แยกธุรกรรมต่อรายการ */
async function eachRequest(where: Prisma.ConsultationRequestWhereInput, claim: Claim, now: Date) {
  let after: string | undefined;
  while (true) {
    const requests = await prisma.consultationRequest.findMany({
      where: { ...where, id: after ? { gt: after } : undefined }, select: { id: true }, orderBy: { id: "asc" }, take: BATCH,
    });
    for (const { id } of requests) {
      try {
        const send = await prisma.$transaction((tx) => claim(tx, id, now));
        await send?.();
      } catch {
        logger.error("consultation.follow_up_failed");
      }
    }
    if (requests.length < BATCH) break;
    after = requests.at(-1)?.id;
  }
}

/** งานตามเวลาของคำขอปรึกษาอาจารย์: คืนคำขอที่ไม่มีอาจารย์ เตือนคำขอที่ยังไม่ตอบ และเก็บแจ้งเตือนที่จบแล้ว */
export async function followUpConsultations(now = new Date()): Promise<void> {
  await eachRequest({
    status: { in: ACTIVE_CONSULTATION_STATUSES }, teacher: { is: { NOT: availableTeacherWhere } },
  }, releaseUnavailableTeacherRequest, now);
  const intervalMs = escalationHours().consultation * HOUR_MS;
  await eachRequest({
    status: ConsultationRequestStatus.PENDING,
    createdAt: { lte: new Date(now.getTime() - intervalMs) },
    alert: { is: reminderDueWhere(intervalMs, now) },
  }, claimConsultationReminder, now);
  await closeAnsweredStaffAlerts(now);
}
