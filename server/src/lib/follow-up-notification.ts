import { type Prisma, type Role } from "@prisma/client";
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

/** เก็บแจ้งเตือนในธุรกรรม ส่งอีเมลข้อความเดียวกันเมื่อผู้เรียก commit แล้วเท่านั้น */
export async function recordFollowUp(
  tx: Prisma.TransactionClient,
  users: Recipient[],
  alert: NotifyUserAlertInput,
  email = { subject: `[NUCare] ${alert.title}`, text: alert.message },
) {
  const recipients = users.map(({ id, email }) => ({ userId: id, email }));
  await notifyManyUsers({ tx, recipients, channels: { inApp: true }, alert });
  return async () => {
    await notifyManyUsers({
      recipients,
      channels: { inApp: false, email: true },
      email,
    });
  };
}
