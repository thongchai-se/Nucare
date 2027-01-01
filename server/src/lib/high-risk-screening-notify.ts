import { AlertPriority, AlertType, Prisma, ReferralStatus, ReferralTarget, Role } from "@prisma/client";
import { helpRequestFollowUp, screeningFollowUp, urgentScreeningFollowUp } from "./email/messages";
import { escalationHours, HOUR_MS, MAX_REMINDERS, nextReminderInterval, WEEKLY_REMINDER_MS } from "./escalation-config";
import { activeRecipientWhere, findFollowUpStaff, findSpecialists, recordFollowUp, type Recipient } from "./follow-up-notification";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { followedUpSql, HELP_REQUEST_SOURCE_TYPE } from "./screening-follow-up";
import { resolveScreeningReviewCutoff } from "./screening-review";

const selectRecipient = { id: true, email: true } as const;
const screeningAlert = {
  type: AlertType.HIGH_RISK_SCREENING,
  priority: AlertPriority.CRITICAL,
  ...screeningFollowUp,
};
const urgentAlert = { ...screeningAlert, ...urgentScreeningFollowUp };
const mediumAlert = {
  type: AlertType.ADVISOR_FOLLOW_UP,
  priority: AlertPriority.MEDIUM,
  title: "ติดตามนักศึกษาหลังแบบประเมิน",
  message: "มีผลแบบประเมินที่ควรติดตาม กรุณานัดพูดคุยภายใน 1 สัปดาห์",
};
const screeningEmail = { subject: `[NUCare] ${screeningFollowUp.title}`, text: screeningFollowUp.message };
const urgentEmail = {
  subject: "[NUCare] มีนักศึกษาที่ต้องติดต่อโดยเร็ว",
  text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูรายชื่อและติดต่อกลับ",
};

/** การเตือนซ้ำและการส่งมอบต้องคงความเร่งด่วนของแจ้งเตือนเดิม */
function alertFor({ type, title }: Pick<GroupRow, "type" | "title">) {
  if (type === AlertType.ADVISOR_FOLLOW_UP) return { alert: mediumAlert, email: screeningEmail };
  return title === urgentAlert.title
    ? { alert: urgentAlert, email: urgentEmail }
    : { alert: screeningAlert, email: screeningEmail };
}

type ScreeningSource = {
  studentId: string;
  sourceType: "SurveyResponse" | "StudentAssessment";
  sourceId: string;
};
type Db = Prisma.TransactionClient;

const uniqueRecipients = (users: Recipient[]) => [...new Map(users.map((user) => [user.id, user])).values()];

/** อาจารย์ที่ปรึกษาคนปัจจุบันของนักศึกษา */
export async function findCurrentAdvisors(db: Pick<Db, "studentAdvisorAssignment">, studentId: string): Promise<Recipient[]> {
  const assignments = await db.studentAdvisorAssignment.findMany({
    where: { studentId, isActive: true, advisor: activeRecipientWhere(Role.ADVISOR) },
    select: { advisor: { select: selectRecipient } },
  });
  return uniqueRecipients(assignments.map(({ advisor }) => advisor));
}

/** ผู้เชี่ยวชาญที่กำลังดูแลนิสิตอยู่ ต้องรู้เมื่อมีผลเสี่ยงสูงใหม่ */
async function findCaseSpecialists(db: Db, studentId: string): Promise<Recipient[]> {
  const cases = await db.caseReferral.findMany({
    where: {
      studentId, target: ReferralTarget.COUNSELING_CENTER, status: ReferralStatus.ACCEPTED,
      acceptedBy: { is: activeRecipientWhere(Role.MENTAL_HEALTH) },
    },
    select: { acceptedBy: { select: selectRecipient } },
  });
  return uniqueRecipients(cases.flatMap(({ acceptedBy }) => acceptedBy ?? []));
}

/** ที่ปรึกษาก่อน ถ้าไม่มีจึงเป็นเจ้าหน้าที่ เพื่อให้ทุกผลมีผู้รับเสมอ */
async function findResponsible(db: Db, studentId: string) {
  const advisors = await findCurrentAdvisors(db, studentId);
  return advisors.length
    ? { users: advisors, mode: "notify_advisors" as const }
    : { users: await findFollowUpStaff(db), mode: "notify_staff_unassigned" as const };
}

/**
 * บันทึกผลเสี่ยงสูงให้ที่ปรึกษาหรือเจ้าหน้าที่ พร้อมผู้เชี่ยวชาญเจ้าของเคส
 * ผลที่ต้องติดต่อโดยเร็วแจ้งที่ปรึกษา เจ้าหน้าที่ และผู้เชี่ยวชาญพร้อมกันตั้งแต่แรก และเตือนครั้งแรกตามเวลาของเรื่องด่วน
 */
export async function recordHighRiskScreening(source: ScreeningSource, db: Db, now = new Date(), urgent = false) {
  const { users: responsible, mode } = await findResponsible(db, source.studentId);
  if (!responsible.length) logger.error("screening.no_eligible_recipient");
  const users = uniqueRecipients([
    ...responsible,
    ...(urgent ? [...await findFollowUpStaff(db), ...await findSpecialists(db)] : []),
    ...await findCaseSpecialists(db, source.studentId),
  ]);
  const hours = escalationHours();
  const sendEmail = await recordFollowUp(db, users, {
    ...(urgent ? urgentAlert : screeningAlert),
    ...source,
    dueAt: new Date(now.getTime() + (urgent ? hours.urgentReferral : hours.highRisk) * HOUR_MS),
  }, urgent ? urgentEmail : screeningEmail);
  return { notified: users.length, mode, sendEmail };
}

/** บันทึกผลระดับปานกลาง ให้เวลาติดตามหนึ่งสัปดาห์ */
export async function recordMediumRiskScreening(source: ScreeningSource, db: Db, now = new Date()) {
  const { users, mode } = await findResponsible(db, source.studentId);
  if (!users.length) logger.error("screening.no_eligible_recipient");
  const sendEmail = await recordFollowUp(db, users, {
    ...mediumAlert, ...source, dueAt: new Date(now.getTime() + WEEKLY_REMINDER_MS),
  }, screeningEmail);
  return { notified: users.length, mode, sendEmail };
}

/**
 * แจ้งงานพัฒนานิสิตเมื่อนิสิตเขียนขอความช่วยเหลือในแบบประเมิน ไม่ว่าคะแนนเท่าไร
 * แยก sourceType จากผลคัดกรอง เพื่อไม่ให้ปนกับรอบเตือนซ้ำของผลนั้น
 */
export async function recordHelpRequest({ studentId, responseId }: { studentId: string; responseId: string }, db: Db) {
  const users = await findFollowUpStaff(db);
  if (!users.length) logger.error("screening.no_eligible_recipient");
  return recordFollowUp(db, users, {
    type: AlertType.ADVISOR_FOLLOW_UP,
    priority: AlertPriority.HIGH,
    ...helpRequestFollowUp,
    studentId,
    sourceType: HELP_REQUEST_SOURCE_TYPE,
    sourceId: responseId,
  });
}

type GroupRow = {
  type: AlertType;
  title: string;
  recipientUserId: string;
  createdAt: Date;
  acknowledgedAt: Date | null;
  dueAt: Date | null;
  escalationCount: number;
  lastEscalatedAt: Date | null;
  isEscalation: boolean;
};

/**
 * ทำทีละงานต่อผล ล็อกด้วยรหัสผลก่อน เพราะการล็อกแถวอย่างเดียวไม่เห็นสำเนาที่อีกงานเพิ่งเพิ่ม
 * แล้วล็อกทุกสำเนาตามลำดับเดียวกันเพื่อไม่ให้ชนกับการรับเรื่อง
 */
async function lockGroup(tx: Db, source: ScreeningSource) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${source.sourceId}))::text`;
  return tx.$queryRaw<GroupRow[]>`
    SELECT type, title, "recipientUserId", "createdAt", "acknowledgedAt", "dueAt",
           "escalationCount", "lastEscalatedAt", "isEscalation"
    FROM "Alert" WHERE type IN ('HIGH_RISK_SCREENING', 'ADVISOR_FOLLOW_UP')
      AND "sourceType" = ${source.sourceType} AND "sourceId" = ${source.sourceId}
      AND "studentId" = ${source.studentId}
    ORDER BY id FOR UPDATE`;
}

/** นิสิตทำแบบเดียวกันรอบใหม่ หรือทำแบบต่อเนื่องแล้วได้ระดับสูงกว่า จึงให้ตามผลใหม่แทน */
const replacedSql = (sourceId: Prisma.Sql) => Prisma.sql`
    EXISTS (SELECT 1 FROM "SurveyResponse" o JOIN "SurveyResponse" n
      ON n."studentId" = o."studentId" AND n."submittedAt" > o."submittedAt"
      AND (n."surveyId" = o."surveyId" OR (n."riskLevel" > o."riskLevel"
        AND EXISTS (SELECT 1 FROM "Survey" s WHERE s.id = n."surveyId" AND s."instrumentCode"::text IN ('ST5', 'Q9', 'Q8'))))
      WHERE o.id = ${sourceId})`;

/** หยุดเมื่อมีการติดตามจริง ผลเก่าเกินคิวทบทวนหรือถูกแทนที่ หรือบัญชีนิสิตไม่ใช้งานแล้ว */
async function isSettled(tx: Db, source: ScreeningSource, rows: GroupRow[], now: Date): Promise<boolean> {
  const since = new Date(Math.min(...rows.map((row) => row.createdAt.getTime())));
  if (since < resolveScreeningReviewCutoff(now)) return true;
  const [state] = await tx.$queryRaw<{ stop: boolean }[]>`
    SELECT ${followedUpSql({
      studentId: Prisma.sql`${source.studentId}`, sourceType: Prisma.sql`${source.sourceType}`,
      sourceId: Prisma.sql`${source.sourceId}`, since: Prisma.sql`${since}`,
    })} OR ${replacedSql(Prisma.sql`${source.sourceId}`)}
      OR NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id = ${source.studentId} AND u."isActive") AS stop`;
  return state.stop;
}

/** เตือนผู้ดูแลปัจจุบันของนิสิต การรับทราบเลื่อนรอบเตือนออกไปหนึ่งช่วงเท่านั้น */
export async function claimScreeningReminder(
  tx: Db,
  source: ScreeningSource,
  now: Date,
  intervalMs: number,
) {
  const rows = await lockGroup(tx, source);
  if (!rows.length) return;
  const medium = rows[0].type === AlertType.ADVISOR_FOLLOW_UP;
  const count = rows[0].escalationCount;
  if (medium && count >= MAX_REMINDERS) return;
  const wait = nextReminderInterval(count, medium ? WEEKLY_REMINDER_MS : intervalMs);
  const cutoff = new Date(now.getTime() - wait);
  if (rows.some(row =>
    !row.dueAt || row.dueAt > now ||
    (row.acknowledgedAt && row.acknowledgedAt > cutoff) ||
    (row.lastEscalatedAt && row.lastEscalatedAt > cutoff)
  )) return;
  if (await isSettled(tx, source, rows, now)) return;

  // ระดับปานกลางมีจำนวนมาก เจ้าหน้าที่เห็นในคิวอยู่แล้ว จึงเตือนเจ้าหน้าที่เฉพาะเมื่อไม่มีที่ปรึกษา
  const users = medium ? (await findResponsible(tx, source.studentId)).users : uniqueRecipients([
    ...await findFollowUpStaff(tx),
    ...await findCurrentAdvisors(tx, source.studentId),
    ...await (rows[0].title === urgentAlert.title ? findSpecialists(tx) : findCaseSpecialists(tx, source.studentId)),
  ]);
  if (!users.length) return;

  const claimed = await tx.alert.updateMany({
    where: {
      ...source, type: rows[0].type,
      dueAt: { lte: now }, escalationCount: count,
      OR: [{ lastEscalatedAt: null }, { lastEscalatedAt: { lte: cutoff } }],
    },
    data: { escalationCount: { increment: 1 }, lastEscalatedAt: now },
  });
  if (!claimed.count) return;
  if (claimed.count !== rows.length) throw new Error("SCREENING_GROUP_CHANGED");

  const { alert, email } = alertFor(rows[0]);
  return recordFollowUp(tx, users, {
    ...alert,
    ...source,
    dueAt: new Date(now.getTime() + (medium ? WEEKLY_REMINDER_MS : intervalMs)),
    escalationCount: count + 1,
    lastEscalatedAt: now,
    isEscalation: true,
  }, email);
}

const openGroupSql = (now: Date) => Prisma.sql`
      min(a."createdAt") >= ${resolveScreeningReviewCutoff(now)}
      AND NOT ${followedUpSql({
        studentId: Prisma.sql`a."studentId"`, sourceType: Prisma.sql`a."sourceType"`,
        sourceId: Prisma.sql`a."sourceId"`, since: Prisma.sql`min(a."createdAt")`,
      })}
      AND NOT ${replacedSql(Prisma.sql`a."sourceId"`)}`;

/** เลือกทีละกลุ่มด้วยคีย์ต้นทาง ข้ามกลุ่มที่ติดตามแล้วหรือเพิ่งรับทราบ */
export async function dueScreenings(now: Date, intervalMs: number, after?: ScreeningSource) {
  const cursor = after ? Prisma.sql`
    AND (a."sourceType", a."sourceId", a."studentId") >
        (${after.sourceType}, ${after.sourceId}, ${after.studentId})` : Prisma.empty;
  const before = (count: number, interval: number) =>
    Prisma.sql`${new Date(now.getTime() - nextReminderInterval(count, interval))}::timestamp`;
  const cutoff = Prisma.sql`(CASE
    WHEN a.type = 'ADVISOR_FOLLOW_UP' THEN ${before(0, WEEKLY_REMINDER_MS)}
    WHEN a."escalationCount" < ${MAX_REMINDERS} THEN ${before(0, intervalMs)}
    ELSE ${before(MAX_REMINDERS, intervalMs)} END)`;
  return prisma.$queryRaw<ScreeningSource[]>`
    SELECT a."sourceType", a."sourceId", a."studentId"
    FROM "Alert" a
    JOIN "User" u ON u.id = a."studentId" AND u."isActive"
    WHERE a.type IN ('HIGH_RISK_SCREENING', 'ADVISOR_FOLLOW_UP')
      AND a."sourceType" IN ('StudentAssessment', 'SurveyResponse')
      AND a."sourceId" IS NOT NULL
      ${cursor}
    GROUP BY a."sourceType", a."sourceId", a."studentId"
    HAVING bool_and(a."dueAt" IS NOT NULL AND a."dueAt" <= ${now}
        AND (a.type <> 'ADVISOR_FOLLOW_UP' OR a."escalationCount" < ${MAX_REMINDERS})
        AND (a."lastEscalatedAt" IS NULL OR a."lastEscalatedAt" <= ${cutoff})
        AND (a."acknowledgedAt" IS NULL OR a."acknowledgedAt" <= ${cutoff}))
      AND ${openGroupSql(now)}
    ORDER BY a."sourceType", a."sourceId", a."studentId"
    LIMIT 100`;
}

/** ผลที่ยังไม่มีใครติดตามและที่ปรึกษาปัจจุบันยังไม่เคยได้รับแจ้ง เช่น เพิ่งเปลี่ยนที่ปรึกษา */
export async function screeningsMissingAdvisor(now: Date) {
  return prisma.$queryRaw<ScreeningSource[]>`
    SELECT a."sourceType", a."sourceId", a."studentId"
    FROM "Alert" a
    JOIN "User" u ON u.id = a."studentId" AND u."isActive"
    WHERE a.type IN ('HIGH_RISK_SCREENING', 'ADVISOR_FOLLOW_UP')
      AND a."sourceType" IN ('StudentAssessment', 'SurveyResponse')
      AND a."sourceId" IS NOT NULL
      AND EXISTS (SELECT 1 FROM "StudentAdvisorAssignment" s JOIN "User" v ON v.id = s."advisorId" AND v."isActive"
        WHERE s."studentId" = a."studentId" AND s."isActive"
          AND NOT EXISTS (SELECT 1 FROM "Alert" k WHERE k."recipientUserId" = s."advisorId" AND k."studentId" = a."studentId"
            AND k."sourceType" = a."sourceType" AND k."sourceId" = a."sourceId" AND k.type = a.type))
    GROUP BY a."sourceType", a."sourceId", a."studentId"
    HAVING ${openGroupSql(now)}`;
}

/** ส่งมอบผลที่ค้างให้ที่ปรึกษาปัจจุบันหนึ่งครั้ง คงรอบเตือนเดิมของผลนั้นไว้ */
export async function handOverScreening(tx: Db, source: ScreeningSource, now: Date) {
  const rows = await lockGroup(tx, source);
  if (!rows.length || await isSettled(tx, source, rows, now)) return;
  const told = new Set(rows.map(({ recipientUserId }) => recipientUserId));
  const advisors = (await findCurrentAdvisors(tx, source.studentId)).filter(({ id }) => !told.has(id));
  if (!advisors.length) return;
  const { dueAt, escalationCount, lastEscalatedAt } = rows[0];
  const { alert, email } = alertFor(rows[0]);
  return recordFollowUp(tx, advisors, {
    ...alert,
    ...source, dueAt, escalationCount, lastEscalatedAt,
  }, email);
}
