import type { PrismaClient } from "@prisma/client";

const CHAT_MEMORY_TTL_DAYS = 90;

/** ลบข้อมูลย่อจากแชทรุ่นเดิมตามอายุที่กำหนด */
export async function purgeStaleStudentChatMemories(
  db: Pick<PrismaClient, "studentChatMemory">,
  options?: { now?: Date; ttlDays?: number }
): Promise<number> {
  const now = options?.now ?? new Date();
  const ttlDays = options?.ttlDays ?? CHAT_MEMORY_TTL_DAYS;
  const cutoff = new Date(now.getTime() - ttlDays * 86_400_000);
  const result = await db.studentChatMemory.deleteMany({
    where: { updatedAt: { lt: cutoff } },
  });
  return result.count;
}
