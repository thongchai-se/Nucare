import { ReferralStatus, ReferralTarget, type Prisma } from "@prisma/client";
import { ACTIVE_REFERRAL_STATUSES } from "./active-referral";
import { DAY_MS } from "./escalation-config";
import { emailRecipients } from "./follow-up-notification";
import { findCurrentAdvisors } from "./high-risk-screening-notify";
import { loadHospitalCareIds } from "./hospital-outcome";
import { prisma } from "./prisma";
import { UNREACHED_CONTACT } from "./screening-follow-up";

/** จบการดูแลนานกว่านี้แล้ว ไม่ขึ้นเป็นงานใหม่ของที่ปรึกษา */
const HANDOVER_WINDOW_DAYS = 90;

export type CareHandover = { id: string; studentId: string; endedAt: Date; message: string | null };

/**
 * นักศึกษาที่ผู้เชี่ยวชาญจบการดูแลแล้ว และยังไม่มีใครรับช่วง หนึ่งรายการต่อคน
 * จบเมื่อมีคนคุยกับนักศึกษาหลังจากนั้น มีทีมอื่นดูแลอยู่ หรือมีนัดกับที่ปรึกษารออยู่แล้ว
 */
export async function listCareHandovers(student: Prisma.UserWhereInput, now = new Date()): Promise<CareHandover[]> {
  const closed = await prisma.caseReferral.findMany({
    where: {
      target: ReferralTarget.COUNSELING_CENTER, status: ReferralStatus.CLOSED, acceptedByUserId: { not: null },
      updatedAt: { gte: new Date(now.getTime() - HANDOVER_WINDOW_DAYS * DAY_MS) },
      student: {
        AND: [student],
        studentReferrals: { none: { status: { in: ACTIVE_REFERRAL_STATUSES } } },
        studentConsultationRequests: { none: { teacherKind: "ADVISOR", status: { in: ["SCHEDULED", "AWAITING_OUTCOME"] } } },
      },
    },
    orderBy: { updatedAt: "desc" }, distinct: ["studentId"],
    select: { id: true, studentId: true, updatedAt: true, advisorMessage: true },
  });
  if (!closed.length) return [];
  const studentIds = closed.map(({ studentId }) => studentId);
  const [hospitalCare, talks] = await Promise.all([
    loadHospitalCareIds({ studentId: { in: studentIds } }),
    prisma.careRecord.groupBy({
      by: ["studentId"], where: { studentId: { in: studentIds }, careType: { not: UNREACHED_CONTACT } }, _max: { createdAt: true },
    }),
  ]);
  const inHospital = hospitalCare.size
    ? new Set((await prisma.caseReferral.findMany({ where: { id: { in: [...hospitalCare] } }, select: { studentId: true } })).map(({ studentId }) => studentId))
    : new Set<string>();
  const talkedAt = new Map(talks.map(({ studentId, _max }) => [studentId, _max.createdAt]));
  return closed.flatMap(({ id, studentId, updatedAt, advisorMessage }) => {
    const talked = talkedAt.get(studentId);
    return inHospital.has(studentId) || (talked && talked >= updatedAt) ? [] : [{ id, studentId, endedAt: updatedAt, message: advisorMessage }];
  });
}

/** บอกที่ปรึกษาที่ไม่ใช่ผู้ส่งเคสว่าต้องรับช่วงต่อ งานอยู่ในหน้าแรกแล้วจึงส่งเฉพาะอีเมล และไม่บอกเรื่องที่รักษา */
export async function emailCareHandover(studentId: string, toldUserIds: readonly (string | null | undefined)[]): Promise<void> {
  const advisors = (await findCurrentAdvisors(prisma, studentId)).filter(({ id }) => !toldUserIds.includes(id));
  await emailRecipients(advisors, {
    subject: "[NUCare] ผู้เชี่ยวชาญจบการดูแลนักศึกษาในที่ปรึกษาของคุณแล้ว",
    text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูรายชื่อในงานวันนี้และติดตามต่อ",
  });
}

/** ผู้ที่จะเห็นข้อความฝากเมื่อจบการดูแล คือผู้ส่งเคสและที่ปรึกษาคนปัจจุบัน ไม่รวมผู้เชี่ยวชาญเอง */
export const handoverNames = (
  actorUserId: string, people: readonly ({ id: string; name: string } | null | undefined)[],
): string[] => [...new Map(people.flatMap((person) => person && person.id !== actorUserId ? [[person.id, person.name] as const] : [])).values()];
