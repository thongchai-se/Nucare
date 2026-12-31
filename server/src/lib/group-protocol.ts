import { ReferralStatus, RiskLevel } from "@prisma/client";
import { z } from "zod";
import { followUpDueFrom } from "./case-follow-up";
import { DAY_MS } from "./escalation-config";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { SITE_SETTINGS_ID } from "./site-settings";
import { loadAllStudentEligibilityProfiles } from "./survey-eligibility-service";
import { assignDueGhq28 } from "./survey-follow-up";

/** รอบทำ GHQ-28 ซ้ำที่เลือกได้ของแต่ละกลุ่ม ต้องตรงกับ GROUPS ใน group-rounds-card.tsx */
export const GROUP_ROUND_DAYS = {
  NORMAL: [90, 180, 365], MEDIUM: [14, 30, 60], HIGH: [7, 14, 30],
} as const satisfies Record<RiskLevel, readonly number[]>;
/** TOR 6.4 กลุ่มป่วยติดตามรายสัปดาห์ */
export const HIGH_FOLLOW_UP_DAYS = 7;

const daysSchema = (allowed: readonly number[]) =>
  z.number().int().refine((value) => allowed.includes(value), "รอบที่เลือกไม่ถูกต้อง");
export const groupProtocolSchema = z.strictObject({
  enabled: z.boolean(),
  days: z.strictObject({
    NORMAL: daysSchema(GROUP_ROUND_DAYS.NORMAL), MEDIUM: daysSchema(GROUP_ROUND_DAYS.MEDIUM), HIGH: daysSchema(GROUP_ROUND_DAYS.HIGH),
  }),
});
export type GroupProtocol = z.infer<typeof groupProtocolSchema>;

const settingsSelect = {
  groupRoundsEnabled: true, groupRoundNormalDays: true, groupRoundMediumDays: true, groupRoundHighDays: true,
} as const;

/** ถึงรอบประเมินซ้ำเมื่อครบจำนวนวันของกลุ่ม คนที่ยังไม่มีกลุ่มรอรอบของคณะ */
export const isGroupRoundDue = (group: RiskLevel | null | undefined, lastSubmittedAt: Date, days: GroupProtocol["days"], now: Date) =>
  Boolean(group) && now.getTime() - lastSubmittedAt.getTime() >= days[group!] * DAY_MS;

/** แนวทางที่ตั้งไว้ พร้อมจำนวนนักศึกษาในแต่ละกลุ่ม ไม่ส่งรายชื่อ */
export async function readGroupProtocol() {
  const [row, profiles, learning] = await Promise.all([
    prisma.siteSettings.findUnique({ where: { id: SITE_SETTINGS_ID }, select: settingsSelect }),
    loadAllStudentEligibilityProfiles(prisma, { needWellness: false }),
    prisma.learningIssue.groupBy({ by: ["studentId"], where: { resolvedAt: null, student: { isActive: true } } }),
  ]);
  const counts = { NORMAL: 0, MEDIUM: 0, HIGH: 0, LEARNING: learning.length };
  for (const { priorRiskLevel } of profiles) if (priorRiskLevel) counts[priorRiskLevel] += 1;
  return {
    enabled: row?.groupRoundsEnabled ?? false,
    days: { NORMAL: row?.groupRoundNormalDays ?? 180, MEDIUM: row?.groupRoundMediumDays ?? 30, HIGH: row?.groupRoundHighDays ?? 30 },
    counts,
  };
}

/**
 * ทำตามแนวทางของแต่ละกลุ่มเมื่อเจ้าหน้าที่เปิดใช้
 * ส่ง GHQ-28 ให้คนที่ถึงรอบ และตั้งรอบติดตามรายสัปดาห์ให้เคสกลุ่มป่วยที่ผู้ดูแลยังไม่เลือกสี เรียกซ้ำได้โดยไม่ส่งซ้ำ
 */
export async function runGroupProtocol(now = new Date()): Promise<{ assigned: number; followUps: number }> {
  const none = { assigned: 0, followUps: 0 };
  try {
    const row = await prisma.siteSettings.findUnique({ where: { id: SITE_SETTINGS_ID }, select: settingsSelect });
    if (!row?.groupRoundsEnabled) return none;
    const days = { NORMAL: row.groupRoundNormalDays, MEDIUM: row.groupRoundMediumDays, HIGH: row.groupRoundHighDays };
    const profiles = await loadAllStudentEligibilityProfiles(prisma, { needWellness: false });
    const groups = new Map(profiles.map(({ id, priorRiskLevel }) => [id, priorRiskLevel]));
    const assigned = await prisma.$transaction((tx) => assignDueGhq28(tx, {
      now, isDue: (studentId, lastSubmittedAt) => isGroupRoundDue(groups.get(studentId), lastSubmittedAt, days, now),
    }));
    const { count: followUps } = await prisma.caseReferral.updateMany({
      where: {
        status: ReferralStatus.ACCEPTED, careLevel: null, followUpDueAt: null,
        studentId: { in: profiles.filter(({ priorRiskLevel }) => priorRiskLevel === RiskLevel.HIGH).map(({ id }) => id) },
      },
      data: { followUpDays: HIGH_FOLLOW_UP_DAYS, followUpDueAt: followUpDueFrom(now, HIGH_FOLLOW_UP_DAYS) },
    });
    if (assigned || followUps) logger.info("group-protocol.applied", { assigned, followUps });
    return { assigned, followUps };
  } catch (error) {
    logger.error("group-protocol.failed", { err: error });
    return none;
  }
}
