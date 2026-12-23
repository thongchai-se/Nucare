import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { Role } from "@prisma/client";
import jwt from "jsonwebtoken";
import { validateTestDatabaseEnvironment } from "./test-database-env";

test("ผู้ดูแลสร้างและนำเข้าบัญชีในโหมด SSO โดยไม่มีรหัสผ่านในผลลัพธ์", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.ENABLE_DEFAULT_USER_SEED = "false";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();
  Object.assign(process.env, {
    AUTH_LOGIN_MODE: "sso", OIDC_ISSUER_URL: "https://sso.example.invalid",
    OIDC_CLIENT_ID: "synthetic", OIDC_CLIENT_SECRET: "synthetic",
  });

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const server = app.listen(0, "127.0.0.1");
  const run = randomUUID().slice(0, 8);
  const admin = await prisma.user.create({ data: {
    name: "Synthetic admin", email: `admin-${run}@example.invalid`, password: randomUUID(), role: Role.ADMIN,
  } });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      await prisma.$transaction([
        prisma.auditLog.deleteMany({ where: { actorUserId: admin.id } }),
        prisma.trafficLog.deleteMany({ where: { actorUserId: admin.id } }),
        prisma.user.deleteMany({ where: { email: { endsWith: `${run}@example.invalid` } } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  });
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const token = jwt.sign({ userId: admin.id, role: Role.ADMIN, credentialVersion: 0, sso: true }, process.env.JWT_ACCESS_SECRET);
  const digits = () => {
    const value = String(Math.floor(Math.random() * 1e10)).padStart(10, "0");
    return `${value.slice(0, 9)}-${value.slice(9)}`;
  };
  const studentId = digits();
  const importedId = digits();
  const requests = [
    ["/api/admin/students", { name: "Synthetic One", studentId, email: `one-${run}@example.invalid`, studyYear: 1, section: "1", status: "active" }],
    ["/api/admin/students/import", { rows: [{ name: "Synthetic Two", studentId: importedId, email: `two-${run}@example.invalid`, studyYear: 1, section: "1" }] }],
    ["/api/admin/staff/import", { rows: [{ name: "Synthetic Three", email: `three-${run}@example.invalid`, roles: ["ADVISOR"] }] }],
  ] as const;
  const post = (path: string, body: unknown) => fetch(`http://127.0.0.1:${address.port}${path}`, {
    method: "POST", headers: { cookie: `accessToken=${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  for (const [path, body] of requests) {
    const response = await post(path, body);
    const text = await response.text();
    assert.ok(response.ok, `${path} ${response.status} ${text}`);
    assert.doesNotMatch(text, /temporaryPassword|รหัสผ่าน/);
    assert.match(text, /KKU SSO/);
  }
  assert.equal(await prisma.user.count({ where: { email: { endsWith: `${run}@example.invalid` } } }), 4);

  // ไฟล์รายชื่อรอบถัดไปมักไม่มีอีเมล ต้องไม่ลบอีเมลที่ได้จากการเข้าระบบด้วยบัญชี มข.
  const reimport = async (row: object) => {
    const response = await post("/api/admin/students/import", { rows: [{ name: "Synthetic Two", studentId: importedId, studyYear: 1, section: "1", ...row }] });
    const { summary } = await response.json() as { summary: { updated: number; skipped: number } };
    const { email, studyYear } = await prisma.user.findUniqueOrThrow({ where: { studentId: importedId }, select: { email: true, studyYear: true } });
    return { updated: summary.updated, skipped: summary.skipped, email, studyYear };
  };
  const email = `two-${run}@example.invalid`;
  assert.deepEqual(await reimport({ email: "" }), { updated: 0, skipped: 1, email, studyYear: 1 });
  assert.deepEqual(await reimport({ studyYear: 2 }), { updated: 1, skipped: 0, email, studyYear: 2 });
  assert.deepEqual(await reimport({ email: `new-${run}@example.invalid`, studyYear: 2 }),
    { updated: 1, skipped: 0, email: `new-${run}@example.invalid`, studyYear: 2 });
});
