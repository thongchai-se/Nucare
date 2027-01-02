import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

type Person = { id: string; name: string; cookie: string };
const TEACHER = "/api/advisor/staff-consultations";
const TEAM = "/api/student-development/staff-consultations";

test("อาจารย์ทุกคนกับงานพัฒนานักศึกษาติดต่อกันโดยตรงได้ และเห็นเฉพาะเรื่องที่เกี่ยวกับตน", async (t) => {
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
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      const mine = { in: userIds };
      await prisma.auditLog.deleteMany({ where: { actorUserId: mine } });
      await prisma.user.deleteMany({ where: { id: mine, role: Role.STUDENT } });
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
  const key = randomUUID().slice(0, 8);
  const password = `Fixture-${randomUUID()}`;
  const hash = await bcrypt.hash(password, 4);
  const signUp = async (label: string, role: Role, additionalRoles: Role[] = []): Promise<Person> => {
    const user = await prisma.user.create({ data: { role, additionalRoles, email: `${randomUUID()}@test.invalid`, password: hash, name: `${key} ${label}` } });
    userIds.push(user.id);
    const login = await call("", "POST", "/api/auth/login", { identifier: user.email, password: await fixturePassword(user.email!, password) });
    assert.equal(login.status, 200);
    return { id: user.id, name: user.name, cookie: login.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ") };
  };
  const [student, second, advisor, instructor, developer, both, specialist] = await Promise.all([
    signUp("Student", Role.STUDENT), signUp("Second", Role.STUDENT), signUp("Advisor", Role.ADVISOR), signUp("Instructor", Role.ADVISOR),
    signUp("Developer", Role.STUDENT_DEVELOPMENT), signUp("Both", Role.ADVISOR, [Role.STUDENT_DEVELOPMENT]), signUp("Specialist", Role.MENTAL_HEALTH),
  ]);
  await prisma.studentAdvisorAssignment.create({ data: { studentId: student.id, advisorId: advisor.id } });
  const secret = `PRIVATE-${key}`;
  const waiting = async (path: string, person: Person): Promise<number> => (await call(person.cookie, "GET", `${path}/summary`)).data.waiting;
  let id = "";

  await t.test("กันบทบาทอื่น และรับเฉพาะข้อมูลที่กำหนด", async () => {
    for (const person of [student, specialist, developer]) assert.equal((await call(person.cookie, "GET", TEACHER)).status, 403);
    for (const person of [student, specialist, advisor]) assert.equal((await call(person.cookie, "GET", TEAM)).status, 403);
    assert.equal((await call("", "GET", TEAM)).status, 401);
    const valid = { studentId: student.id, message: "x", isUrgent: false };
    for (const wrong of [{}, { ...valid, message: "  " }, { ...valid, message: "ก".repeat(4001) }, { ...valid, teacherId: advisor.id }]) {
      assert.equal((await call(instructor.cookie, "POST", TEACHER, wrong)).status, 400);
    }
    assert.equal((await call(instructor.cookie, "POST", TEACHER, { ...valid, studentId: advisor.id })).status, 404);
    assert.equal((await call(developer.cookie, "POST", TEAM, valid)).status, 400);
    assert.equal((await call(developer.cookie, "POST", TEAM, { ...valid, teacherId: specialist.id })).status, 404);
  });

  await t.test("อาจารย์ผู้สอนส่งเรื่องถึงงานพัฒนานักศึกษา ส่งพร้อมกันได้เรื่องเดียว และข้อความเข้ารหัส", async () => {
    const before = await waiting(TEAM, developer);
    const body = { studentId: student.id, message: secret, isUrgent: false };
    const sent = await Promise.all([1, 2].map(() => call(instructor.cookie, "POST", TEACHER, body)));
    assert.deepEqual(sent.map(({ status }) => status), [201, 201]);
    id = sent[0].data.id;
    assert.equal(sent[1].data.id, id);
    assert.equal(await waiting(TEAM, developer), before + 1);
    assert.equal(await waiting(TEACHER, instructor), 0);
    const row = await prisma.staffConsultation.findUniqueOrThrow({ where: { id }, include: { _count: { select: { messages: true } } } });
    assert.deepEqual([row.teacherKind, row.openedBy, row._count.messages], ["INSTRUCTOR", "TEACHER", 2]);
    const stored = await prisma.$queryRaw<{ body: string }[]>`SELECT body FROM "StaffConsultationMessage" WHERE "consultationId" = ${id}`;
    assert.ok(stored.length === 2 && stored.every((message) => !message.body.includes(secret)));
  });

  await t.test("งานพัฒนานักศึกษาตอบ แล้วเรื่องสลับไปรออาจารย์ อาจารย์คนอื่นเปิดไม่ได้", async () => {
    assert.equal((await call(developer.cookie, "POST", `${TEAM}/${id}/messages`, { message: "รับทราบ" })).status, 201);
    assert.equal(await waiting(TEACHER, instructor), 1);
    const own = await call(instructor.cookie, "GET", `${TEACHER}/${id}`);
    assert.deepEqual(own.data.consultation.messages.map(({ side, body }: { side: string; body: string }) => [side, body]),
      [["TEACHER", secret], ["TEACHER", secret], ["STUDENT_DEVELOPMENT", "รับทราบ"]]);
    assert.equal(own.data.consultation.needsReply, true);
    for (const [method, path, body] of [["GET", "", undefined], ["POST", "/messages", { message: "x" }], ["POST", "/close", undefined]] as const) {
      assert.equal((await call(advisor.cookie, method, `${TEACHER}/${id}${path}`, body)).status, 404);
    }
    const list = await call(advisor.cookie, "GET", TEACHER);
    assert.equal(list.data.total, 0);
  });

  await t.test("งานพัฒนานักศึกษาเริ่มเรื่องถึงอาจารย์คนใดก็ได้ อาจารย์ที่ปรึกษาอยู่บนสุดของรายชื่อ", async () => {
    const found = await call(developer.cookie, "GET", `${TEAM}/teachers?studentId=${student.id}&search=${key}`);
    assert.deepEqual(found.data.teachers.map((teacher: { id: string; isAdvisor: boolean }) => [teacher.id, teacher.isAdvisor]),
      [[advisor.id, true], [both.id, false], [instructor.id, false]]);
    const body = { studentId: student.id, teacherId: advisor.id, message: "ช่วยดูแลต่อ", isUrgent: true };
    const sent = await call(developer.cookie, "POST", TEAM, body);
    assert.equal(sent.status, 201);
    const list = await call(advisor.cookie, "GET", TEACHER);
    assert.deepEqual([list.data.total, list.data.waiting, list.data.consultations[0].teacherKind, list.data.consultations[0].isUrgent], [1, 1, "ADVISOR", true]);
  });

  await t.test("คนที่มีสองบทบาทตอบเรื่องของตัวเองในนามงานพัฒนานักศึกษาไม่ได้", async () => {
    const sent = await call(both.cookie, "POST", TEACHER, { studentId: second.id, message: "ของฉันเอง", isUrgent: false });
    assert.equal(sent.status, 201);
    assert.equal((await call(both.cookie, "GET", `${TEAM}/${sent.data.id}`)).status, 404);
    assert.equal((await call(both.cookie, "POST", `${TEAM}/${sent.data.id}/messages`, { message: "x" })).status, 404);
    assert.equal((await call(both.cookie, "POST", TEAM, { studentId: second.id, teacherId: both.id, message: "x", isUrgent: false })).status, 409);
    assert.equal((await call(developer.cookie, "GET", `${TEAM}/${sent.data.id}`)).status, 200);
  });

  await t.test("ปิดเรื่องแล้วตอบต่อไม่ได้ ยังอ่านได้ และเรื่องใหม่เป็นคนละเรื่อง", async () => {
    assert.equal((await call(instructor.cookie, "POST", `${TEACHER}/${id}/close`)).status, 200);
    assert.equal((await call(instructor.cookie, "POST", `${TEACHER}/${id}/close`)).status, 409);
    assert.equal((await call(developer.cookie, "POST", `${TEAM}/${id}/messages`, { message: "x" })).status, 409);
    const closed = await call(instructor.cookie, "GET", `${TEACHER}?status=closed`);
    assert.deepEqual(closed.data.consultations.map((row: { id: string }) => row.id), [id]);
    assert.equal((await call(instructor.cookie, "GET", `${TEACHER}/${id}`)).status, 200);
    const again = await call(instructor.cookie, "POST", TEACHER, { studentId: student.id, message: "เรื่องใหม่", isUrgent: false });
    assert.notEqual(again.data.id, id);
  });

  await t.test("ทุกรายการอยู่ใน Audit Log โดยไม่มีข้อความ และรายงาน 5 ยอดนับเรื่องที่อาจารย์ผู้สอนขอปรึกษา", async () => {
    const audits = await prisma.auditLog.findMany({ where: { actorUserId: { in: userIds }, entityType: "StaffConsultation" } });
    const actions = new Set(audits.map(({ action }) => action));
    for (const action of ["create", "reply", "read", "close"]) assert.ok(actions.has(`staff-consultation.${action}`), action);
    assert.doesNotMatch(JSON.stringify(audits), new RegExp(secret));
    const report = (await call(developer.cookie, "GET", "/api/student-development/care-overview?period=all")).data;
    assert.ok(report.instructorConsultations.development >= 3);
    assert.ok(report.extra.toTeacher >= 1);
    const sum = [
      ...report.surveys.map(({ count }: { count: number }) => count), ...Object.values(report.senders), ...Object.values(report.instructorConsultations),
      ...Object.values(report.specialist), ...Object.values(report.hospital),
    ].reduce((total: number, value) => total + Number(value), 0);
    assert.equal(report.total, sum);
  });
});
