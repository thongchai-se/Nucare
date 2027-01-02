import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { ReferralTarget, RiskLevel, Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

test("ฝ่ายพัฒนานักศึกษาแจ้งผู้รับผิดชอบปัจจุบันและติดตามผลการรับเรื่องผ่าน API", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();

  // เกตเวย์อีเมลในเครื่อง รับข้อความจริงที่ระบบส่งออก
  const mails: { to: string; subject: string; text: string }[] = [];
  const mailbox = createServer((incoming, outgoing) => {
    let body = "";
    incoming.on("data", (chunk) => { body += chunk; });
    incoming.on("end", () => {
      mails.push(JSON.parse(body));
      outgoing.writeHead(202).end();
    });
  }).listen(0, "127.0.0.1");
  t.after(() => {
    mailbox.closeAllConnections();
    mailbox.close();
  });
  await once(mailbox, "listening");
  const mailAddress = mailbox.address();
  assert.ok(mailAddress && typeof mailAddress !== "string");
  process.env.EMAIL_PROVIDER = "http";
  process.env.EMAIL_HTTP_URL = `http://127.0.0.1:${mailAddress.port}`;
  /** อีเมลส่งหลังตอบคำขอแล้ว จึงรอจนครบจำนวนหรือหมดเวลา */
  const inbox = async (address: string, count: number) => {
    const mine = () => mails.filter(({ to }) => to === address);
    for (let wait = 0; wait < 60 && mine().length < count; wait++) await sleep(50);
    return mine();
  };

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const server = app.listen(0, "127.0.0.1");
  const userIds: string[] = [];
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      await prisma.$transaction(async (tx) => {
        await tx.caseReferral.deleteMany({ where: { studentId: { in: userIds } } });
        await tx.studentAdvisorAssignment.deleteMany({ where: { studentId: { in: userIds } } });
        await tx.auditLog.deleteMany({ where: { actorUserId: { in: userIds } } });
        await tx.trafficLog.deleteMany({ where: { actorUserId: { in: userIds } } });
        await tx.user.deleteMany({ where: { id: { in: userIds } } });
      });
    } finally {
      await prisma.$disconnect();
    }
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const request = (path: string, cookie = "", method = "GET", body?: unknown) => fetch(
    `http://127.0.0.1:${address.port}${path}`, {
      method,
      headers: { cookie, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );

  const fixtureKey = randomUUID();
  const password = `Fixture-${randomUUID()}`;
  const hash = await bcrypt.hash(password, 4);
  async function createUser(label: string, role: Role, options?: { inactive?: boolean; roles?: Role[] }) {
    const user = await prisma.user.create({
      data: {
        role,
        additionalRoles: options?.roles ?? [],
        email: `${randomUUID()}@test.invalid`,
        password: hash,
        name: `${fixtureKey} ${label}`,
        isActive: !options?.inactive,
      },
    });
    userIds.push(user.id);
    return user;
  }
  async function login(email: string) {
    const response = await request("/api/auth/login", "", "POST", { identifier: email, password: await fixturePassword(email, password) });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  }
  const dev = await createUser("Development", Role.ADMIN, { roles: [Role.STUDENT_DEVELOPMENT] });
  const advisor = await createUser("Advisor", Role.ADVISOR);
  const next = await createUser("Next advisor", Role.ADVISOR);
  const student = await createUser("A student", Role.STUDENT);
  const unassigned = await createUser("B unassigned", Role.STUDENT);
  const inactive = await createUser("C inactive", Role.STUDENT, { inactive: true });
  const devCookie = await login(dev.email);
  const advisorCookie = await login(advisor.email);
  const nextCookie = await login(next.email);
  const studentCookie = await login(student.email);

  const assignment = await prisma.studentAdvisorAssignment.create({ data: { studentId: student.id, advisorId: advisor.id } });
  await prisma.studentAssessment.create({ data: {
    studentId: student.id, instrument: "Q9", totalScore: 20, riskLevel: RiskLevel.HIGH, assessedAt: new Date(),
  } });
  const legacyCase = await prisma.caseReferral.create({ data: {
    studentId: student.id, advisorId: advisor.id, target: ReferralTarget.STUDENT_DEVELOPMENT, reason: "Legacy support fixture",
  } });

  const prefix = "/api/student-development";
  const rosterPath = `${prefix}/care-students`;
  const sendPath = `${rosterPath}/${student.id}/advisor-reminder`;
  const roster = async () => {
    const response = await request(`${rosterPath}?search=${fixtureKey}`, devCookie);
    assert.equal(response.status, 200);
    return response.json();
  };
  const send = (advisorId: string) => request(sendPath, devCookie, "POST", { advisorId, message: "Please check in with the student." });
  const state = async () => (await roster()).students[0].reminder?.status;
  const myAlerts = async (cookie: string) => (await (await request("/api/alerts/me", cookie)).json()).alerts;

  assert.equal((await request(rosterPath)).status, 401);
  assert.equal((await request(rosterPath, advisorCookie)).status, 403);
  assert.equal((await request(sendPath, studentCookie, "POST", {})).status, 403);
  assert.equal((await request(`${rosterPath}?page=0`, devCookie)).status, 400);
  assert.equal((await request(`${rosterPath}?risk=unknown`, devCookie)).status, 400);
  for (const [risk, id] of [["high", student.id], ["none", unassigned.id]]) {
    const filtered = await (await request(`${rosterPath}?search=${fixtureKey}&risk=${risk}`, devCookie)).json();
    assert.deepEqual(filtered.students.map((item: { id: string }) => item.id), [id]);
  }
  const initial = await roster();
  assert.deepEqual(initial.students.map((item: { id: string }) => item.id), [student.id, unassigned.id]);
  assert.equal(initial.students[0].screening.level, "high");
  assert.equal(initial.students[0].advisor.id, advisor.id);
  assert.ok(!Object.hasOwn(initial.students[0], "phone"));
  assert.ok(!Object.hasOwn(initial.students[0].screening, "totalScore"));
  assert.equal(initial.students[1].screening, null);
  assert.equal(initial.students[1].advisor, null);
  assert.equal((await request(sendPath, devCookie, "POST", { advisorId: advisor.id, message: "  ", studentId: student.id })).status, 400);
  for (const [id, status] of [[unassigned.id, 409], [inactive.id, 404]] as const) {
    assert.equal((await request(`${rosterPath}/${id}/advisor-reminder`, devCookie, "POST", { advisorId: advisor.id, message: "Fixture" })).status, status);
  }
  assert.equal((await send(next.id)).status, 409);

  const parallel = await Promise.all([send(advisor.id), send(advisor.id)]);
  assert.deepEqual(parallel.map(({ status }) => status).sort(), [201, 409]);
  assert.equal(await state(), "OPEN");
  const [mail, ...extraMails] = await inbox(advisor.email, 1);
  assert.equal(extraMails.length, 0);
  assert.match(mail.subject, /ขอให้ติดตามนักศึกษา/);
  assert.match(mail.text, /\/\?auth=login$/);
  assert.ok(![fixtureKey, "Please check in"].some((secret) => `${mail.subject}${mail.text}`.includes(secret)));
  const [alert] = await myAlerts(advisorCookie);
  assert.equal(alert.studentId, student.id);
  assert.equal(alert.sourceType, "StudentCareCoordination");
  assert.equal(alert.actorUserId, dev.id);
  assert.equal((await myAlerts(studentCookie)).length, 0);
  assert.equal((await myAlerts(nextCookie)).length, 0);
  assert.equal(await prisma.auditLog.count({ where: { action: "student-care.reminder.send", entityId: alert.id } }), 1);
  assert.equal((await request(`/api/alerts/${alert.id}/acknowledge`, nextCookie, "PATCH")).status, 404);
  assert.equal((await request(`/api/alerts/${alert.id}/close`, advisorCookie, "PATCH", { dismissOnly: true })).status, 409);
  assert.equal((await request(`/api/alerts/${alert.id}/acknowledge`, advisorCookie, "PATCH")).status, 200);
  assert.equal(await state(), "ACKNOWLEDGED");
  assert.equal((await send(advisor.id)).status, 409);
  assert.equal((await request(`/api/alerts/${alert.id}/close`, advisorCookie, "PATCH", { resolutionNote: "Fixture completed" })).status, 200);
  assert.equal(await state(), "CLOSED");
  assert.equal((await roster()).students[0].reminder.resolutionNote, "Fixture completed");
  const [closed] = await myAlerts(advisorCookie);
  assert.deepEqual([closed.id, closed.status, closed.resolutionNote], [alert.id, "CLOSED", "Fixture completed"]);
  assert.match(closed.reporterName, /Development$/);
  assert.ok(!Object.hasOwn(closed, "actor"));
  const { history } = await (await request(`/api/advisor/students/${student.id}/history`, advisorCookie)).json();
  assert.equal(history.find((item: { id: string }) => item.id === alert.id)?.action, "Fixture completed");
  assert.equal((await send(advisor.id)).status, 201);
  assert.equal((await roster()).students[0].reminder.resolutionNote, null);

  await prisma.$transaction([
    prisma.studentAdvisorAssignment.update({ where: { id: assignment.id }, data: { isActive: false } }),
    prisma.studentAdvisorAssignment.create({ data: { studentId: student.id, advisorId: next.id } }),
  ]);
  assert.equal((await roster()).students[0].reminder, null);
  assert.equal((await myAlerts(advisorCookie)).length, 0);
  assert.equal((await request(`/api/alerts/${alert.id}/acknowledge`, advisorCookie, "PATCH")).status, 404);
  assert.equal((await send(advisor.id)).status, 409);
  assert.equal((await send(next.id)).status, 201);
  assert.equal((await myAlerts(nextCookie)).length, 1);
  assert.deepEqual([(await inbox(advisor.email, 2)).length, (await inbox(next.email, 1)).length], [2, 1]);

  const dashboard = await request(`${prefix}/dashboard`, devCookie);
  assert.equal(dashboard.status, 200);
  assert.ok((await dashboard.json()).supportCases.some((item: { id: string }) => item.id === legacyCase.id));
});
