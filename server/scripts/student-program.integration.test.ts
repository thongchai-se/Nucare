import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { AssessmentInstrument, Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

type Person = { id: string; name: string; cookie: string };

test("หลักสูตรเก็บจากไฟล์นำเข้าและฟอร์มแอดมิน ไฟล์ที่ไม่มีหลักสูตรไม่ลบค่าเดิม และรายงานแยกตามหลักสูตรได้", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  Object.assign(process.env, {
    NODE_ENV: "test", AUTH_COOKIE_SECURE: "false", EMAIL_PROVIDER: "disabled", API_WRITE_RATE_LIMIT_MAX: "200",
    JWT_ACCESS_SECRET: randomUUID(), JWT_REFRESH_SECRET: randomUUID(),
    FIELD_ENCRYPTION_KEYS: `test:${Buffer.alloc(32, 7).toString("base64")}`,
  });
  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const userIds: string[] = [];
  const digits = () => { const value = String(Math.floor(Math.random() * 1e10)).padStart(10, "0"); return `${value.slice(0, 9)}-${value.slice(9)}`; };
  const [first, second] = [digits(), digits()];
  const key = `t${randomUUID().slice(0, 8)}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      const mine = { in: userIds };
      await prisma.alert.deleteMany({ where: { OR: [{ recipientUserId: mine }, { studentId: mine }] } });
      await prisma.user.deleteMany({ where: { studentId: { in: [first, second] } } });
      await prisma.auditLog.deleteMany({ where: { actorUserId: mine } });
      await prisma.user.deleteMany({ where: { id: mine } });
    } finally {
      await prisma.$disconnect();
    }
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const call = async (cookie: string, method: string, path: string, body?: unknown) => {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method, headers: { cookie, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, headers: response.headers, data: await response.json().catch(() => null) };
  };
  const password = `Fixture-${randomUUID()}`;
  const hash = await bcrypt.hash(password, 4);
  const signUp = async (label: string, role: Role): Promise<Person> => {
    const user = await prisma.user.create({ data: { role, email: `${randomUUID()}@test.invalid`, password: hash, name: `${key} ${label}` } });
    userIds.push(user.id);
    const login = await call("", "POST", "/api/auth/login", { identifier: user.email, password: await fixturePassword(user.email!, password) });
    assert.equal(login.status, 200);
    return { id: user.id, name: user.name, cookie: login.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ") };
  };
  const [admin, advisor] = await Promise.all([signUp("Admin", Role.ADMIN), signUp("Advisor", Role.ADVISOR)]);
  const program = `หลักสูตรสมมติ ${key}`;
  const row = { studyYear: 1, section: "1" };
  const programOf = async (studentId: string) => (await prisma.user.findUniqueOrThrow({ where: { studentId }, select: { program: true } })).program;
  const importRows = async (rows: object[]) => {
    const { status, data } = await call(admin.cookie, "POST", "/api/admin/students/import", { rows });
    assert.equal(status, 200, JSON.stringify(data));
    return data.summary;
  };

  await t.test("นำเข้าได้ทั้งแถวที่มีและไม่มีหลักสูตร", async () => {
    assert.equal((await importRows([{ ...row, studentId: first, name: "Synthetic One", program: `  หลักสูตรสมมติ   ${key} ` }, { ...row, studentId: second, name: "Synthetic Two" }])).created, 2);
    assert.deepEqual([await programOf(first), await programOf(second)], [program, null]);
    assert.equal((await importRows([{ ...row, studentId: first, name: "Synthetic One" }])).skipped, 1);
    assert.equal(await programOf(first), program);
    assert.equal((await importRows([{ ...row, studentId: second, name: "Synthetic Two", program }])).updated, 1);
    assert.equal((await call(admin.cookie, "POST", "/api/admin/students/import", { rows: [{ ...row, studentId: first, name: "Synthetic One", program: "x".repeat(121) }] })).status, 400);
  });

  await t.test("ฟอร์มแอดมินแก้และล้างหลักสูตรได้ ไม่ส่งมาคงค่าเดิม", async () => {
    const { id } = await prisma.user.findUniqueOrThrow({ where: { studentId: second }, select: { id: true } });
    const save = async (change: object) => {
      const result = await call(admin.cookie, "PUT", `/api/admin/users/${id}`, { role: "STUDENT", studentId: second, name: "Synthetic Two", ...row, advisorId: null, instructorIds: [], status: "active", ...change });
      assert.equal(result.status, 200, JSON.stringify(result.data));
      return programOf(second);
    };
    assert.equal(await save({}), program);
    assert.equal(await save({ program: null }), null);
    assert.equal(await save({ program }), program);
  });

  await t.test("รายงานแยกหลักสูตรและกรองได้ เฉพาะผู้มีสิทธิ์", async () => {
    const student = await prisma.user.findUniqueOrThrow({ where: { studentId: first }, select: { id: true } });
    await prisma.studentAssessment.create({ data: { studentId: student.id, instrument: AssessmentInstrument.Q9, assessedAt: new Date(), riskLevel: "HIGH", totalScore: 20 } });
    const url = "/api/admin/reports/period";
    const { data: options } = await call(admin.cookie, "GET", `${url}/options`);
    const query = `kind=year&value=${options.year[0].value}`;
    const { status, data } = await call(admin.cookie, "GET", `${url}?${query}`);
    assert.equal(status, 200, JSON.stringify(data));
    assert.ok(data.programs.includes(program));
    assert.equal(data.byProgram.find((item: { program: string }) => item.program === program).high, 1);
    const filtered = (await call(admin.cookie, "GET", `${url}?${query}&program=${encodeURIComponent(program)}&studyYear=1`)).data;
    assert.deepEqual([filtered.overall.screened, filtered.byProgram.length], [1, 1]);
    assert.equal((await call(admin.cookie, "GET", `${url}?${query}&program=`)).status, 400);
    assert.equal((await call(advisor.cookie, "GET", `${url}?${query}`)).status, 403);
  });
});
