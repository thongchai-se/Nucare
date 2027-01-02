/** รหัสที่บัญชีจำลองใช้เข้าสู่ระบบ ผู้ดูแลระบบใช้รหัสที่เทสต์ตั้ง บัญชีอื่นใช้รหัสตามรูปแบบของระบบ */
export async function fixturePassword(email: string, adminPassword: string): Promise<string> {
  const [{ prisma }, { standardPassword }, { getAssignedRoles }] = await Promise.all([
    import("../src/lib/prisma"), import("../src/lib/login-password"), import("../src/lib/roles"),
  ]);
  const user = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } } });
  if (!user || getAssignedRoles(user).includes("ADMIN")) return adminPassword;
  return standardPassword(user) ?? adminPassword;
}
