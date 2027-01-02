import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

const USERS = 70;

test("ผู้ใช้หลายคนบน IP เดียวกันต่ออายุเซสชันและบันทึกคุกกี้ได้ครบ", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();
  process.env.API_RATE_LIMIT_MAX = "5000";
  process.env.API_WRITE_RATE_LIMIT_MAX = "2000";
  delete process.env.CONSENT_RATE_LIMIT_MAX;

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { CONSENT_POLICY_VERSION } = await import("../src/controllers/consent.controller");
  const server = app.listen(0, "127.0.0.1");
  const run = randomUUID();
  const ids = Array.from({ length: USERS }, (_, index) => `${run}-${index}`);
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      await prisma.$transaction([
        prisma.consentRecord.deleteMany({ where: { anonymousId: { startsWith: run } } }),
        prisma.auditLog.deleteMany({ where: { actorUserId: { in: ids } } }),
        prisma.trafficLog.deleteMany({ where: { actorUserId: { in: ids } } }),
        prisma.user.deleteMany({ where: { id: { in: ids } } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const post = (path: string, body: unknown, cookie = "") => fetch(`http://127.0.0.1:${address.port}${path}`, {
    method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const cookies = (response: Response) => response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");

  const password = randomUUID();
  const hash = await bcrypt.hash(password, 4);
  await prisma.user.createMany({ data: ids.map((id) => ({
    id, name: "Synthetic student", email: `${id}@example.invalid`, password: hash, role: Role.STUDENT,
  })) });
  let last = "";
  for (const id of ids) {
    const login = await post("/api/auth/login", { identifier: `${id}@example.invalid`, password: await fixturePassword(`${id}@example.invalid`, password) });
    assert.equal(login.status, 200);
    const refreshed = await post("/api/auth/refresh", {}, cookies(login));
    assert.equal(refreshed.status, 200);
    last = cookies(refreshed);
    const consent = await post("/api/consent", {
      anonymousId: id, status: "necessary_only", analytics: false, policyVersion: CONSENT_POLICY_VERSION,
    });
    assert.equal(consent.status, 201);
  }

  // บัญชีเดียวยังถูกจำกัด 60 ครั้ง และไม่กระทบคำขอที่นับตาม IP
  for (let count = 1; count < 60; count += 1) {
    const response = await post("/api/auth/refresh", {}, last);
    assert.equal(response.status, 200);
    last = cookies(response);
  }
  assert.equal((await post("/api/auth/refresh", {}, last)).status, 429);
  const forged = await Promise.all(Array.from({ length: 61 }, () => post("/api/auth/refresh", {}, "refreshToken=forged")));
  assert.equal(forged.filter(({ status }) => status === 401).length, 60);
  assert.equal(forged.filter(({ status }) => status === 429).length, 1);
});
