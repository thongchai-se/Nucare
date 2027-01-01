import { CareLevel, ReferralStatus, type Prisma, type ReferralTarget } from "@prisma/client";
import { z } from "zod";
import { getAsiaBangkokDayStart } from "./appointment-lifecycle";
import { getLevelDays } from "./care-level";
import { DAY_MS } from "./escalation-config";
import { SCREENING_CONTACT_TYPES, UNREACHED_CONTACT } from "./screening-follow-up";

/** ประเภทของบันทึกการพบ สร้างได้จากบันทึกของผู้เชี่ยวชาญเท่านั้น */
export const VISIT_CONTACT = "พบหรือให้คำปรึกษา";
/** แบบบันทึกของผู้เชี่ยวชาญรวมการโทรและแชทไว้ในตัวเลือกเดียว */
export const CALL_CONTACT = "โทรหรือแชท";

const detail = z.string().trim().max(1000).optional();

const checkRound = ({ careLevel, followUpDays }: { careLevel: CareLevel; followUpDays: number | null }, context: z.RefinementCtx) => {
  const allowed = getLevelDays(careLevel);
  if (allowed.length ? followUpDays === null || !allowed.includes(followUpDays) : followUpDays !== null) {
    context.addIssue({ code: "custom", path: ["followUpDays"], message: "รอบติดตามไม่ตรงกับสีที่เลือก" });
  }
};

/**
 * ผลการติดตามหนึ่งรอบ รอบถัดไปต้องอยู่ในช่วงของสีที่เลือก
 * อาการ ประเด็น และผลลัพธ์แบ่งให้งานพัฒนานักศึกษาในหน้าติดตาม ส่วน note เห็นเฉพาะผู้ดูแลเคส
 */
export const caseFollowUpSchema = z.strictObject({
  careLevel: z.nativeEnum(CareLevel),
  followUpDays: z.number().int().nullable(),
  contactType: z.enum([...SCREENING_CONTACT_TYPES, CALL_CONTACT]),
  symptoms: detail,
  issue: detail,
  outcome: z.string().trim().min(1).max(1000),
  note: z.string().trim().max(2000).optional(),
}).superRefine(({ careLevel, followUpDays, contactType, symptoms, issue }, context) => {
  checkRound({ careLevel, followUpDays }, context);
  // ยังไม่ได้คุยกันจึงยังไม่รู้อาการและประเด็น
  if (contactType !== UNREACHED_CONTACT && (!symptoms || !issue)) {
    context.addIssue({ code: "custom", path: [symptoms ? "issue" : "symptoms"], message: "กรุณาบันทึกอาการและประเด็นที่ติดตาม" });
  }
  // สีเขียวหยุดเตือนตามรอบ จึงต้องได้พบหรือคุยกับนักศึกษาก่อน
  if (careLevel === CareLevel.GREEN && contactType === UNREACHED_CONTACT) {
    context.addIssue({ code: "custom", path: ["careLevel"], message: "เลือกสีเขียวได้เมื่อได้พบหรือติดต่อนักศึกษาแล้ว" });
  }
});

export type CaseFollowUpInput = z.infer<typeof caseFollowUpSchema>;

/** สี รอบถัดไป และสรุปที่แบ่งให้งานพัฒนานักศึกษา ส่งมาพร้อมบันทึกการพบ */
export const visitFollowUpSchema = z.strictObject({
  careLevel: z.nativeEnum(CareLevel),
  followUpDays: z.number().int().nullable(),
  outcome: z.string().trim().min(1).max(1000),
}).superRefine(checkRound);
export type VisitFollowUpInput = z.infer<typeof visitFollowUpSchema>;

/** วันติดตามครั้งถัดไป นับเป็นวันตามเวลาไทย */
export const followUpDueFrom = (from: Date, days: number) =>
  new Date(getAsiaBangkokDayStart(from).getTime() + days * DAY_MS);

/** ยังติดต่อไม่ได้ต้องไม่เลื่อนกำหนดเดิมออกไป ส่วนที่ติดต่อได้เริ่มนับรอบใหม่ */
export function nextFollowUpDue(
  input: Pick<CaseFollowUpInput, "followUpDays" | "contactType">, currentDue: Date | null, now: Date,
): Date | null {
  if (input.followUpDays === null) return null;
  const due = followUpDueFrom(now, input.followUpDays);
  return input.contactType === UNREACHED_CONTACT && currentDue && currentDue < due ? currentDue : due;
}

type FollowUpScope = { referralId: string; target: ReferralTarget; actorUserId: string };

/** ล็อกเคสที่ยังเปิดและผู้ใช้เป็นผู้ดูแล */
async function lockOwnedCase(tx: Prisma.TransactionClient, { referralId, target, actorUserId }: FollowUpScope) {
  await tx.$queryRaw`SELECT id FROM "CaseReferral" WHERE id = ${referralId} FOR UPDATE`;
  return tx.caseReferral.findFirst({
    where: { id: referralId, target, status: ReferralStatus.ACCEPTED, acceptedByUserId: actorUserId },
    select: { id: true, careLevel: true, followUpDays: true, followUpDueAt: true },
  });
}

/** บันทึกผล สี และกำหนดรอบถัดไปพร้อมกัน */
async function saveFollowUp(
  tx: Prisma.TransactionClient,
  { referralId, actorUserId }: FollowUpScope,
  { followUpDays, followUpDueAt, ...entry }: Pick<CaseFollowUpInput, "careLevel" | "followUpDays" | "outcome" | "symptoms" | "issue" | "note">
    & { id?: string; contactType: string; followUpDueAt: Date | null },
  now: Date,
) {
  await tx.caseReferral.update({ where: { id: referralId }, data: { careLevel: entry.careLevel, followUpDays, followUpDueAt } });
  return tx.caseFollowUp.create({
    data: {
      ...entry, referralId, recordedByUserId: actorUserId,
      symptoms: entry.symptoms || null, issue: entry.issue || null, note: entry.note || null, nextDueAt: followUpDueAt, createdAt: now,
    },
    select: { id: true, careLevel: true, nextDueAt: true },
  });
}

/** บันทึกการติดตามหนึ่งครั้ง เฉพาะผู้ดูแลของเคสที่ยังเปิด คืน null เมื่อไม่มีสิทธิ์หรือเคสเปลี่ยนไปแล้ว */
export async function recordCaseFollowUp(
  tx: Prisma.TransactionClient, scope: FollowUpScope, input: CaseFollowUpInput, now = new Date(),
) {
  const referral = await lockOwnedCase(tx, scope);
  return referral ? saveFollowUp(tx, scope, { ...input, followUpDueAt: nextFollowUpDue(input, referral.followUpDueAt, now) }, now) : null;
}

/**
 * บันทึกการพบนับเป็นการติดตามรอบนี้ ใช้รหัสเดียวกับบันทึกของผู้เชี่ยวชาญ จึงรู้ว่าเป็นครั้งเดียวกัน
 * รอบถัดไปนับจากวันที่พบจริง และไม่ดึงกำหนดให้เร็วขึ้นเมื่อสีและรอบเหมือนเดิม คืน null เมื่อไม่มีสิทธิ์หรือเคสเปลี่ยนไปแล้ว
 */
export async function recordVisitFollowUp(
  tx: Prisma.TransactionClient,
  scope: FollowUpScope,
  input: VisitFollowUpInput & { careRecordId: string; sessionDate: Date },
  now = new Date(),
) {
  const referral = await lockOwnedCase(tx, scope);
  if (!referral) return null;
  const due = input.followUpDays === null ? null : followUpDueFrom(input.sessionDate < now ? input.sessionDate : now, input.followUpDays);
  const unchanged = referral.careLevel === input.careLevel && referral.followUpDays === input.followUpDays;
  const followUpDueAt = unchanged && due && referral.followUpDueAt && referral.followUpDueAt > due ? referral.followUpDueAt : due;
  return saveFollowUp(tx, scope, {
    id: input.careRecordId, careLevel: input.careLevel, followUpDays: input.followUpDays, followUpDueAt,
    contactType: VISIT_CONTACT, outcome: input.outcome,
  }, now);
}
