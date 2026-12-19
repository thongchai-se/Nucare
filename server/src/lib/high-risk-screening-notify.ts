import { AlertPriority, AlertType, Prisma, Role } from "@prisma/client";
import { screeningFollowUp } from "./email/messages";
import { escalationHours, HOUR_MS } from "./escalation-config";
import { activeRecipientWhere, recordFollowUp, type Recipient } from "./follow-up-notification";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { followedUpSql } from "./screening-follow-up";

const MAX_ESCALATIONS = 3;
const selectRecipient = { id: true, email: true } as const;
const screeningAlert = {
  type: AlertType.HIGH_RISK_SCREENING,
  priority: AlertPriority.CRITICAL,
  ...screeningFollowUp,
};

type ScreeningSource = {
  studentId: string;
  sourceType: "SurveyResponse" | "StudentAssessment";
  sourceId: string;
};

/** ใช้ผู้ดูแลระบบเฉพาะเมื่อไม่มีเจ้าหน้าที่พัฒนานิสิตที่รับแจ้งได้ */
async function followUpStaff(db: Prisma.TransactionClient) {
  const staff = await db.user.findMany({
    where: activeRecipientWhere(Role.STUDENT_DEVELOPMENT), select: selectRecipient,
  });
  if (staff.length) return staff;
  return db.user.findMany({ where: activeRecipientWhere(Role.ADMIN), select: selectRecipient });
}

/** บันทึกผลที่ต้องติดตามให้ที่ปรึกษาก่อน ถ้าไม่มีจึงส่งให้เจ้าหน้าที่ */
export async function recordHighRiskScreening(
  source: ScreeningSource,
  db: Prisma.TransactionClient,
  now = new Date(),
) {
  const assignments = await db.studentAdvisorAssignment.findMany({
    where: { studentId: source.studentId, isActive: true, advisor: activeRecipientWhere(Role.ADVISOR) },
    select: { advisor: { select: selectRecipient } },
  });
  const advisors = new Map(assignments.map(({ advisor }) => [advisor.id, advisor]));
  const users = advisors.size ? [...advisors.values()] : await followUpStaff(db);
  if (!users.length) logger.error("screening.no_eligible_recipient");
  const sendEmail = await recordFollowUp(db, users, {
    ...screeningAlert,
    ...source,
    dueAt: new Date(now.getTime() + escalationHours().highRisk * HOUR_MS),
  });
  return {
    notified: users.length,
    mode: advisors.size ? "notify_advisors" : "notify_staff_unassigned",
    sendEmail,
  };
}

type GroupRow = {
  recipientUserId: string;
  createdAt: Date;
  acknowledgedAt: Date | null;
  dueAt: Date | null;
  escalationCount: number;
  lastEscalatedAt: Date | null;
  isEscalation: boolean;
};

/**
 * ล็อกทุกสำเนาตามลำดับเดียวกัน เพื่อให้การรับเรื่องและการเตือนทำทีละงานต่อผล
 * การรับทราบเลื่อนรอบเตือนออกไปหนึ่งช่วงเท่านั้น หยุดเตือนเมื่อมีการติดตามจริง
 */
export async function claimScreeningReminder(
  tx: Prisma.TransactionClient,
  source: ScreeningSource,
  now: Date,
  intervalMs: number,
) {
  const rows = await tx.$queryRaw<GroupRow[]>`
    SELECT "recipientUserId", "createdAt", "acknowledgedAt", "dueAt",
           "escalationCount", "lastEscalatedAt", "isEscalation"
    FROM "Alert" WHERE type = 'HIGH_RISK_SCREENING'
      AND "sourceType" = ${source.sourceType} AND "sourceId" = ${source.sourceId}
      AND "studentId" = ${source.studentId}
    ORDER BY id FOR UPDATE`;
  const cutoff = new Date(now.getTime() - intervalMs);
  if (!rows.length || rows.some(row =>
    !row.dueAt || row.dueAt > now || row.escalationCount >= MAX_ESCALATIONS ||
    (row.acknowledgedAt && row.acknowledgedAt > cutoff) ||
    (row.lastEscalatedAt && row.lastEscalatedAt > cutoff)
  )) return;
  const since = new Date(Math.min(...rows.map(row => row.createdAt.getTime())));
  const [state] = await tx.$queryRaw<{ stop: boolean }[]>`
    SELECT ${followedUpSql({
      studentId: Prisma.sql`${source.studentId}`, sourceType: Prisma.sql`${source.sourceType}`,
      sourceId: Prisma.sql`${source.sourceId}`, since: Prisma.sql`${since}`,
    })} OR NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id = ${source.studentId} AND u."isActive") AS stop`;
  if (state.stop) return;

  const originalIds = rows.filter(row => !row.isEscalation).map(row => row.recipientUserId);
  const staff = await followUpStaff(tx);
  const users = new Map<string, Recipient>(staff.map(user => [user.id, user]));
  const advisors = await tx.user.findMany({
    where: { id: { in: originalIds }, ...activeRecipientWhere(Role.ADVISOR) },
    select: selectRecipient,
  });
  for (const user of advisors) users.set(user.id, user);
  if (!users.size) return;

  const count = rows[0].escalationCount;
  const claimed = await tx.alert.updateMany({
    where: {
      ...source, type: screeningAlert.type,
      dueAt: { lte: now }, escalationCount: count,
      OR: [{ lastEscalatedAt: null }, { lastEscalatedAt: { lte: cutoff } }],
    },
    data: { escalationCount: { increment: 1 }, lastEscalatedAt: now },
  });
  if (!claimed.count) return;
  if (claimed.count !== rows.length) throw new Error("SCREENING_GROUP_CHANGED");

  return recordFollowUp(tx, [...users.values()], {
    ...screeningAlert,
    ...source,
    dueAt: new Date(now.getTime() + intervalMs),
    escalationCount: count + 1,
    lastEscalatedAt: now,
    isEscalation: true,
  });
}

/** เลือกทีละกลุ่มด้วยคีย์ต้นทาง ข้ามกลุ่มที่ติดตามแล้วหรือเพิ่งรับทราบ */
export async function dueScreenings(now: Date, intervalMs: number, after?: ScreeningSource) {
  const cursor = after ? Prisma.sql`
    AND (a."sourceType", a."sourceId", a."studentId") >
        (${after.sourceType}, ${after.sourceId}, ${after.studentId})` : Prisma.empty;
  const cutoff = new Date(now.getTime() - intervalMs);
  return prisma.$queryRaw<ScreeningSource[]>`
    SELECT a."sourceType", a."sourceId", a."studentId"
    FROM "Alert" a
    JOIN "User" u ON u.id = a."studentId" AND u."isActive"
    WHERE a.type = 'HIGH_RISK_SCREENING'
      AND a."sourceType" IN ('StudentAssessment', 'SurveyResponse')
      AND a."sourceId" IS NOT NULL
      ${cursor}
    GROUP BY a."sourceType", a."sourceId", a."studentId"
    HAVING bool_and(a."dueAt" IS NOT NULL AND a."dueAt" <= ${now} AND a."escalationCount" < ${MAX_ESCALATIONS}
        AND (a."lastEscalatedAt" IS NULL OR a."lastEscalatedAt" <= ${cutoff})
        AND (a."acknowledgedAt" IS NULL OR a."acknowledgedAt" <= ${cutoff}))
      AND NOT ${followedUpSql({
        studentId: Prisma.sql`a."studentId"`, sourceType: Prisma.sql`a."sourceType"`,
        sourceId: Prisma.sql`a."sourceId"`, since: Prisma.sql`min(a."createdAt")`,
      })}
    ORDER BY a."sourceType", a."sourceId", a."studentId"
    LIMIT 100`;
}
