import "./env";
import { PrismaClient } from "@prisma/client";
import { normalizeDatabaseUrl } from "./database-url";
import { fieldEncryptionExtension } from "./prisma-field-encryption";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  neonKeepAlive: NodeJS.Timeout | undefined;
};

const rawDatabaseUrl = process.env.DATABASE_URL?.trim();
const databaseUrl = rawDatabaseUrl ? normalizeDatabaseUrl(rawDatabaseUrl) : undefined;

/** ใช้ URL ที่ normalize แล้ว โดย query extension คงรูปแบบ delegate ที่บริการเรียกใช้ */
export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["query", "warn", "error"] : ["error"],
    // รูปแบบเต็มต้องเก็บ stack ทุก query ซึ่งเปลือง CPU เมื่อคนใช้พร้อมกันมาก และใส่ค่าใน query ลง log
    errorFormat: process.env.NODE_ENV === "production" ? "minimal" : "pretty",
    ...(databaseUrl
      ? {
          datasources: {
            db: { url: databaseUrl },
          },
        }
      : {}),
  }).$extends(fieldEncryptionExtension) as unknown as PrismaClient;

/** ping เป็นระยะเพื่อลด Error Closed จาก Neon ที่ตัด idle TCP */
function startNeonKeepAlive(client: PrismaClient): void {
  if (globalForPrisma.neonKeepAlive || process.env.VERCEL) {
    return;
  }
  if (!databaseUrl || !/\.neon\.tech/i.test(databaseUrl)) {
    return;
  }

  const intervalMs = Number(process.env.DB_KEEPALIVE_INTERVAL_MS || 120_000);
  if (!Number.isFinite(intervalMs) || intervalMs < 30_000) {
    return;
  }

  globalForPrisma.neonKeepAlive = setInterval(() => {
    void client.$queryRaw`SELECT 1`.catch(() => {
      // ปล่อยให้ Prisma reconnect เองในคำขอถัดไป
    });
  }, intervalMs);

  globalForPrisma.neonKeepAlive.unref?.();
}

startNeonKeepAlive(prisma);

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
