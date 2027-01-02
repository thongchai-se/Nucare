import { Prisma, PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { applyFileBackedEnvironmentVariables } from "../lib/env";

const MINIMUM_PASSWORD_LENGTH = 8;
const ADMIN = { email: "adminnucare@gmail.com", name: "ผู้ดูแลระบบ", employeeId: "ADM-EX-001" } as const;

type SeedResult = { email: string; created: boolean; passwordUpdated: boolean };

const parseBoolean = (value: string | undefined): boolean => ["1", "true", "yes"].includes(value?.trim().toLowerCase() ?? "");

/** อ่านรหัสผ่านผู้ดูแลจากสภาพแวดล้อมเท่านั้น ห้ามเขียนไว้ในซอร์ส */
const readAdminPassword = (): string => {
  const password = process.env.ADMIN_SEED_PASSWORD?.trim();
  if (!password || password.length < MINIMUM_PASSWORD_LENGTH) {
    throw new Error(`ADMIN_SEED_PASSWORD (หรือ ADMIN_SEED_PASSWORD_FILE) must be set and at least ${MINIMUM_PASSWORD_LENGTH} characters`);
  }
  return password;
};

const createAdmin = async (db: Prisma.TransactionClient) => db.user.create({
  data: { ...ADMIN, role: Role.ADMIN, password: await bcrypt.hash(readAdminPassword(), 12), isActive: true },
  select: { id: true },
});

/**
 * สร้างผู้ดูแลระบบคนแรกเมื่อเปิดเซิร์ฟเวอร์กับฐานข้อมูลที่ยังไม่มีผู้ดูแล
 * ระบบที่มีผู้ดูแลแล้วไม่ถูกแก้ แม้บัญชีนั้นจะใช้อีเมลอื่น
 */
export const ensureFirstAdmin = (prisma: PrismaClient): Promise<boolean> =>
  prisma.$transaction(async (tx) => {
    const where = { OR: [{ role: Role.ADMIN }, { additionalRoles: { has: Role.ADMIN } }, { email: ADMIN.email }] };
    if (await tx.user.findFirst({ where, select: { id: true } })) return false;
    // เซิร์ฟเวอร์หลายตัวอาจเริ่มพร้อมกันครั้งแรก
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('nucare:seed:admin'))::text`;
    if (await tx.user.findFirst({ where, select: { id: true } })) return false;
    await createAdmin(tx);
    return true;
  });

/** สร้างหรือซ่อมบัญชีผู้ดูแลจากบรรทัดคำสั่ง ไม่เปลี่ยนรหัสผ่านเดิมเว้นแต่ตั้ง FORCE_ADMIN_SEED_PASSWORD=true */
export const runAdminSeed = async (): Promise<SeedResult> => {
  applyFileBackedEnvironmentVariables(process.env);
  if (!process.env.DATABASE_URL?.trim()) throw new Error("DATABASE_URL (หรือ DATABASE_URL_FILE) must be set for admin seed");
  const { email } = ADMIN;
  const resetPassword = parseBoolean(process.env.FORCE_ADMIN_SEED_PASSWORD);
  const prisma = new PrismaClient();
  try {
    const existing = await prisma.user.findFirst({
      where: { OR: [{ email }, { employeeId: ADMIN.employeeId }] }, select: { id: true },
    });
    if (!existing) {
      await createAdmin(prisma);
      console.log(`[seed] Created ADMIN ${email}; password was read from ADMIN_SEED_PASSWORD and not printed`);
      return { email, created: true, passwordUpdated: true };
    }
    const data: Prisma.UserUpdateInput = {
      role: Role.ADMIN, employeeId: ADMIN.employeeId, email, isActive: true,
      ...(resetPassword ? { password: await bcrypt.hash(readAdminPassword(), 12), credentialVersion: { increment: 1 } } : {}),
    };
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: existing.id }, data });
      if (resetPassword) await tx.refreshToken.deleteMany({ where: { userId: existing.id } });
    });
    console.log(resetPassword
      ? "[seed] Admin password was reset because FORCE_ADMIN_SEED_PASSWORD=true"
      : "[seed] Admin account already exists; password left unchanged (set FORCE_ADMIN_SEED_PASSWORD=true to reset)");
    return { email, created: false, passwordUpdated: resetPassword };
  } finally {
    await prisma.$disconnect();
  }
};

const entry = process.argv[1]?.replace(/\\/g, "/");
if (entry?.endsWith("/seed/admin-seed.js") || entry?.endsWith("/seed/admin-seed.ts")) {
  runAdminSeed()
    .then(({ created, passwordUpdated }) => console.log(`[seed] Done created=${created} passwordUpdated=${passwordUpdated}`))
    .catch((error) => {
      console.error("[seed] Failed to seed admin", error);
      process.exitCode = 1;
    });
}
