import type { Prisma } from "@prisma/client";
import { writeAuditLog } from "./audit-log";

/** ให้ token ก่อน migration ใช้ได้เฉพาะบัญชีที่ยังไม่หมุน credential */
export function isCurrentCredentialVersion(version: unknown, current: number): boolean {
  return (version === undefined ? 0 : version) === current;
}

/** ตั้งรหัสใหม่ให้บัญชีตนเอง ยกเลิก refresh token และบันทึก audit ในธุรกรรมเดียวกัน */
export async function replaceAccountCredential(tx: Prisma.TransactionClient, input: {
  userId: string;
  expectedVersion: number;
  passwordHash: string;
  ipAddress: string | null;
}): Promise<boolean> {
  const result = await tx.user.updateMany({
    where: {
      id: input.userId,
      isActive: true,
      credentialVersion: input.expectedVersion,
    },
    data: {
      password: input.passwordHash,
      mustChangePassword: false,
      credentialVersion: { increment: 1 },
    },
  });
  if (result.count !== 1) {
    return false;
  }

  await tx.refreshToken.deleteMany({ where: { userId: input.userId } });
  await writeAuditLog({
    actorUserId: input.userId,
    action: "auth.password-change",
    entityType: "User",
    entityId: input.userId,
    description: "outcome=success",
    ipAddress: input.ipAddress,
  }, tx);
  return true;
}
