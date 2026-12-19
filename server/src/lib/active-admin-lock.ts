import { Role, type Prisma } from "@prisma/client";
import { buildActiveAdminCountWhere, hasAssignedRole } from "./roles";

/** จัดลำดับการแก้และลบบัญชีก่อนอ่านจำนวนผู้ดูแลที่ยังใช้งานได้ */
export async function lockActiveAdminChanges(tx: Prisma.TransactionClient): Promise<void> {
  // ใช้คู่คีย์คงที่ของ NUCare สำหรับกติกาผู้ดูแลคนสุดท้าย
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(1314210625, 1)`;
}

/** ตรวจบัญชีเป้าหมายหลังได้ lock เพื่อคงผู้ดูแลที่ยังใช้งานอย่างน้อยหนึ่งคน */
export async function isLastActiveAdmin(
  tx: Prisma.TransactionClient,
  account: { role: Role; additionalRoles: Role[]; isActive: boolean },
): Promise<boolean> {
  return account.isActive && hasAssignedRole(account, Role.ADMIN) &&
    await tx.user.count({ where: buildActiveAdminCountWhere() }) <= 1;
}
