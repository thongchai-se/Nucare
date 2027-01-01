import { Role, type Prisma } from "@prisma/client";
import { notifyManyUsers } from "./notify-batch";
import type { NotifyUserAlertInput } from "./notify-user";
import { buildUserHasRoleWhere } from "./roles";

export type Recipient = { id: string; email: string | null };

/** อีเมลถึงบุคลากรเรื่องเคสส่งต่อ ไม่มีชื่อนิสิตหรือรายละเอียดของเคส */
export const referralProgressEmail = {
  subject: "[NUCare] มีความคืบหน้าของเคสส่งต่อ",
  text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูรายละเอียด",
};

/** ตัดผู้บริหารทั้งบทบาทหลักและบทบาทเสริมออกจากผู้รับ */
export function activeRecipientWhere(role: Role): Prisma.UserWhereInput {
  return {
    isActive: true,
    ...buildUserHasRoleWhere(role),
    NOT: buildUserHasRoleWhere("EXECUTIVE"),
  };
}

/** ผู้รับแทนเมื่อไม่มีอาจารย์ดูแล: งานพัฒนานิสิตก่อน ถ้าไม่มีจึงเป็นผู้ดูแลระบบ */
export async function findFollowUpStaff(db: Pick<Prisma.TransactionClient, "user">): Promise<Recipient[]> {
  const select = { id: true, email: true } as const;
  const staff = await db.user.findMany({ where: activeRecipientWhere(Role.STUDENT_DEVELOPMENT), select });
  return staff.length ? staff : db.user.findMany({ where: activeRecipientWhere(Role.ADMIN), select });
}

/** ผู้เชี่ยวชาญทุกคนที่ใช้งานอยู่ ใช้กับเรื่องที่เสี่ยงต่อชีวิตซึ่งต้องรู้ทั้งทีม */
export const findSpecialists = (db: Pick<Prisma.TransactionClient, "user">): Promise<Recipient[]> =>
  db.user.findMany({ where: activeRecipientWhere(Role.MENTAL_HEALTH), select: { id: true, email: true } });

/** ส่งอีเมลอย่างเดียว ใช้หลัง commit เมื่อแจ้งเตือนในระบบมีอยู่แล้ว */
export async function emailRecipients(users: Recipient[], email: { subject: string; text: string }): Promise<void> {
  await notifyManyUsers({
    recipients: users.map(({ id, email }) => ({ userId: id, email })), channels: { inApp: false, email: true }, email,
  });
}

/** เก็บแจ้งเตือนในธุรกรรม ส่งอีเมลข้อความเดียวกันเมื่อผู้เรียก commit แล้วเท่านั้น */
export async function recordFollowUp(
  tx: Prisma.TransactionClient,
  users: Recipient[],
  alert: NotifyUserAlertInput,
  email = { subject: `[NUCare] ${alert.title}`, text: alert.message },
) {
  await notifyManyUsers({ tx, recipients: users.map(({ id }) => ({ userId: id })), channels: { inApp: true }, alert });
  return () => emailRecipients(users, email);
}
