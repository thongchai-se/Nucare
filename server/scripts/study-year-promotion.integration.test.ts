import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { Role, type Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

test("เลื่อนทุกชั้นปีพร้อมกันโดยรุ่นไม่ปนกัน และระงับเฉพาะปีสุดท้ายของหลักสูตรที่ไม่มีเรื่องค้าง", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const server = app.listen(0, "127.0.0.1");
  const ids: string[] = [];
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      await prisma.$transaction([
        prisma.caseReferral.deleteMany({ where: { studentId: { in: ids } } }),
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
  const password = randomUUID();
  const hash = await bcrypt.hash(password, 4);
  const create = async (data: Partial<Prisma.UserUncheckedCreateInput>) => {
    const user = await prisma.user.create({ data: {
      name: "Synthetic", email: `${randomUUID()}@example.invalid`, password: hash, role: Role.STUDENT, ...data,
    } });
    ids.push(user.id);
    return user;
  };
  const request = (cookie: string, body?: unknown) => fetch(`http://127.0.0.1:${address.port}/api/admin/students/study-year-promotion`, {
    method: body === undefined ? "GET" : "POST", headers: { cookie, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const login = async (email: string | null) => {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/login`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: email, password: await fixturePassword(email, password) }),
    });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  };

  const admin = await create({ role: Role.ADMIN });
  const years = [await create({ studyYear: 1 }), await create({ studyYear: 2 }), await create({ studyYear: 3 }), await create({ studyYear: 4 })];
  const inCare = await create({ studyYear: 4 });
  const dualRole = await create({ studyYear: 4, additionalRoles: [Role.ADVISOR] });
  const overtime = [await create({ studyYear: 5 }), await create({ studyYear: 6 }), await create({ studyYear: 7 })];
  const suspended = await create({ studyYear: 2, isActive: false });
  await prisma.caseReferral.create({ data: { studentId: inCare.id, target: "COUNSELING_CENTER", reason: "Synthetic" } });
  const snapshot = async () => new Map((await prisma.user.findMany({
    where: { id: { in: ids } }, select: { id: true, studyYear: true, isActive: true, deactivatedAt: true },
  })).map((user) => [user.id, user]));
  const [adminCookie, studentCookie] = [await login(admin.email), await login(years[0].email)];

  assert.equal((await request("")).status, 401);
  assert.equal((await request(studentCookie)).status, 403);
  assert.equal((await request(studentCookie, {})).status, 403);
  const { plan } = await (await request(adminCookie)).json();
  assert.equal(plan.graduating + plan.staying, plan.activeByYear[3]);
  assert.ok(plan.staying >= 2 && plan.graduating >= 1);

  assert.equal((await request(adminCookie, { fromStudyYear: 1, toStudyYear: 2 })).status, 400);
  const stale = { ...plan, activeByYear: [plan.activeByYear[0] + 1, ...plan.activeByYear.slice(1)] };
  assert.equal((await request(adminCookie, stale)).status, 409);
  assert.equal((await snapshot()).get(years[0].id)?.studyYear, 1);

  const results = await Promise.all([request(adminCookie, plan), request(adminCookie, plan)]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
  const done = await results.find(({ status }) => status === 200)?.json();
  assert.deepEqual(done, { promoted: [0, 1, 2, 4, 5].reduce((sum, index) => sum + plan.activeByYear[index], 0), graduated: plan.graduating });

  const after = await snapshot();
  assert.deepEqual(years.map(({ id }) => [after.get(id)?.studyYear, after.get(id)?.isActive]), [[2, true], [3, true], [4, true], [4, false]]);
  assert.deepEqual(overtime.map(({ id }) => [after.get(id)?.studyYear, after.get(id)?.isActive]), [[6, true], [7, true], [7, true]]);
  assert.ok(after.get(years[3].id)?.deactivatedAt);
  for (const { id } of [inCare, dualRole]) assert.deepEqual([after.get(id)?.studyYear, after.get(id)?.isActive], [4, true]);
  assert.deepEqual([after.get(suspended.id)?.studyYear, after.get(suspended.id)?.isActive], [2, false]);

  assert.equal(await prisma.auditLog.count({ where: { actorUserId: admin.id, action: "admin.student.study-year.bulk-update" } }), 1);
  assert.ok((await (await request(adminCookie)).json()).lastPromotedAt);
});
