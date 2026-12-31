import { CareLevel, ReferralStatus, type Prisma, type ReferralTarget } from "@prisma/client";
import { z } from "zod";
import { getAsiaBangkokDayStart } from "./appointment-lifecycle";
import { getLevelDays } from "./care-level";
import { DAY_MS } from "./escalation-config";
import { SCREENING_CONTACT_TYPES, UNREACHED_CONTACT } from "./screening-follow-up";

const detail = z.string().trim().max(1000).optional();

/**
 * ผลการติดตามหนึ่งรอบ รอบถัดไปต้องอยู่ในช่วงของสีที่เลือก
 * อาการ ประเด็น และผลลัพธ์แบ่งให้งานพัฒนานักศึกษาในหน้าติดตาม ส่วน note เห็นเฉพาะผู้ดูแลเคส
 */
export const caseFollowUpSchema = z.strictObject({
  careLevel: z.nativeEnum(CareLevel),
  followUpDays: z.number().int().nullable(),
  contactType: z.enum(SCREENING_CONTACT_TYPES),
  symptoms: detail,
  issue: detail,
  outcome: z.string().trim().min(1).max(1000),
  note: z.string().trim().max(2000).optional(),
}).superRefine(({ careLevel, followUpDays, contactType, symptoms, issue }, context) => {
  const allowed = getLevelDays(careLevel);
  if (allowed.length ? followUpDays === null || !allowed.includes(followUpDays) : followUpDays !== null) {
    context.addIssue({ code: "custom", path: ["followUpDays"], message: "รอบติดตามไม่ตรงกับสีที่เลือก" });
  }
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

/** บันทึกผล สี และกำหนดรอบถัดไปพร้อมกัน เฉพาะผู้ดูแลของเคสที่ยังเปิด คืน null เมื่อไม่มีสิทธิ์หรือเคสเปลี่ยนไปแล้ว */
export async function recordCaseFollowUp(
  tx: Prisma.TransactionClient,
  scope: { referralId: string; target: ReferralTarget; actorUserId: string },
  input: CaseFollowUpInput,
  now = new Date(),
) {
  await tx.$queryRaw`SELECT id FROM "CaseReferral" WHERE id = ${scope.referralId} FOR UPDATE`;
  const referral = await tx.caseReferral.findFirst({
    where: {
      id: scope.referralId, target: scope.target, status: ReferralStatus.ACCEPTED, acceptedByUserId: scope.actorUserId,
    },
    select: { id: true, followUpDueAt: true },
  });
  if (!referral) return null;
  const followUpDueAt = nextFollowUpDue(input, referral.followUpDueAt, now);
  await tx.caseReferral.update({
    where: { id: referral.id }, data: { careLevel: input.careLevel, followUpDays: input.followUpDays, followUpDueAt },
  });
  return tx.caseFollowUp.create({
    data: {
      referralId: referral.id, recordedByUserId: scope.actorUserId, careLevel: input.careLevel,
      contactType: input.contactType, symptoms: input.symptoms || null, issue: input.issue || null, outcome: input.outcome,
      note: input.note || null, nextDueAt: followUpDueAt, createdAt: now,
    },
    select: { id: true, careLevel: true, nextDueAt: true },
  });
}

/** บันทึกหลังพบนับเป็นการติดตามรอบนี้ เลื่อนกำหนดถัดไปจากวันที่พบจริง และไม่ดึงกำหนดให้เร็วขึ้น */
export async function advanceFollowUpAfterSession(
  tx: Prisma.TransactionClient, referralId: string, sessionDate: Date, now = new Date(),
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "CaseReferral" WHERE id = ${referralId} FOR UPDATE`;
  const referral = await tx.caseReferral.findUnique({
    where: { id: referralId }, select: { followUpDays: true, followUpDueAt: true },
  });
  if (!referral?.followUpDays) return;
  const due = followUpDueFrom(sessionDate < now ? sessionDate : now, referral.followUpDays);
  if (referral.followUpDueAt && due <= referral.followUpDueAt) return;
  await tx.caseReferral.update({ where: { id: referralId }, data: { followUpDueAt: due } });
}
