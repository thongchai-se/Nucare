import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

/** ทดสอบสิทธิ์ ช่วงเวลา และรายงานด้วย Express และ PostgreSQL แยกจากฐานจริง */
async function main() {
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.AUTH_RATE_LIMIT_MAX = "25";
  process.env.API_WRITE_RATE_LIMIT_MAX = "200";
  process.env.EMAIL_PROVIDER = "console";
  process.env.CHAT_PROVIDER = "mock";
  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const http = app.listen(0, "127.0.0.1");
  const userIds: string[] = [];
  const evaluationIds: string[] = [];

  try {
    await once(http, "listening");
    const address = http.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;
    const managerPath = "/api/student-development/service-evaluations";
    const executivePath = "/api/executive/service-evaluations";
    const respondentPath = "/api/service-evaluations";
    const password = "Synthetic-only-evaluation-user";
    const passwordHash = await bcrypt.hash(password, 4);

    const request = async (expected: number, path: string, cookie = "", body?: unknown, method = body === undefined ? "GET" : "POST") => {
      const response = await fetch(base + path, {
        method, headers: { cookie, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
      });
      assert.equal(response.status, expected, `${method} ${path} returned ${response.status}${response.status === expected ? "" : ` ${await response.text()}`}`);
      return response;
    };
    const account = async (role: Role, additionalRoles: Role[] = []) => {
      const email = `${randomUUID()}@evaluation.test.invalid`;
      const user = await prisma.user.create({ data: { role, additionalRoles, name: "Synthetic evaluation user", email, password: passwordHash } });
      userIds.push(user.id);
      const login = await request(200, "/api/auth/login", "", { identifier: email, password: await fixturePassword(email, password) });
      return login.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
    };
    const manager = await account(Role.STUDENT_DEVELOPMENT);
    const advisorExecutive = await account(Role.ADVISOR, [Role.EXECUTIVE]);
    const student = await account(Role.STUDENT);
    const otherStudent = await account(Role.STUDENT);
    const admin = await account(Role.ADMIN);
    const prompt = {
      title: `Evaluation ${randomUUID()}`, description: "Synthetic evaluation", questions: ["ใช้งานสะดวกหรือไม่", "หาข้อมูลสะดวกหรือไม่"],
      audienceRoles: ["ADVISOR", "STUDENT"], collectComment: true,
    };
    const create = async (input = prompt) => {
      const { id } = await (await request(201, managerPath, manager, input)).json() as { id: string };
      evaluationIds.push(id);
      return id;
    };
    const status = (expected: number, id: string, body: unknown) => request(expected, `${managerPath}/${id}/status`, manager, body, "PATCH");
    const pending = async (cookie: string, role: Role) => {
      const response = await request(200, `${respondentPath}/pending?role=${role}`, cookie);
      assert.match(response.headers.get("Cache-Control") ?? "", /no-store/);
      return (await response.json() as { evaluation: { id: string } | null }).evaluation?.id ?? null;
    };
    const submit = (expected: number, id: string, cookie: string, role: Role, body: unknown) => request(expected, `${respondentPath}/${id}/responses?role=${role}`, cookie, body);
    const time = (offset: number) => new Date(Date.now() + offset).toISOString();

    await request(401, `${respondentPath}/pending?role=STUDENT`);
    await request(403, `${respondentPath}/pending?role=ADVISOR`, student);
    await request(403, managerPath, advisorExecutive, prompt);
    await request(403, executivePath, admin);
    await request(400, managerPath, manager, { ...prompt, audienceRoles: [] });
    const first = await create();
    await request(404, `${executivePath}/${first}/results`, advisorExecutive);
    await status(400, first, { action: "publish", revision: 0, opensAt: time(7_200_000), closesAt: time(3_600_000) });
    await status(204, first, { action: "publish", revision: 0, opensAt: time(3_600_000), closesAt: time(7_200_000) });
    assert.equal(await pending(student, Role.STUDENT), null);
    await request(404, `${executivePath}/${first}/results`, advisorExecutive);
    await status(204, first, { action: "cancelSchedule", revision: 1 });
    await request(409, `${managerPath}/${first}`, manager, { ...prompt, revision: 1 }, "PATCH");
    await request(204, `${managerPath}/${first}`, manager, { ...prompt, revision: 2 }, "PATCH");
    await status(204, first, { action: "publish", revision: 3, opensAt: time(3_600_000), closesAt: time(7_200_000) });
    await status(204, first, { action: "openNow", revision: 4 });
    assert.equal(await pending(advisorExecutive, Role.EXECUTIVE), null);
    assert.equal(await pending(advisorExecutive, Role.ADVISOR), first);
    assert.equal(await pending(student, Role.STUDENT), first);
    await request(409, `${managerPath}/${first}`, manager, { ...prompt, revision: 5 }, "PATCH");
    await submit(403, first, advisorExecutive, Role.EXECUTIVE, { scores: [0, 5] });
    await submit(400, first, student, Role.STUDENT, { scores: [0] });
    await submit(400, first, student, Role.STUDENT, { scores: [6, 0] });
    await submit(400, first, student, Role.STUDENT, { scores: [0, 5], respondentId: "forged" });

    const second = await create({ ...prompt, title: `${prompt.title} second`, audienceRoles: ["ADVISOR", "EXECUTIVE"], collectComment: false });
    await status(204, second, { action: "publish", revision: 0 });
    assert.equal(await pending(advisorExecutive, Role.ADVISOR), first);
    await submit(400, second, advisorExecutive, Role.ADVISOR, { scores: [0, 0], comment: "not allowed" });
    await Promise.all([
      submit(204, second, advisorExecutive, Role.ADVISOR, { scores: [0, 0] }),
      submit(204, second, advisorExecutive, Role.EXECUTIVE, { scores: [0, 0] }),
    ]);
    assert.equal(await pending(advisorExecutive, Role.EXECUTIVE), null);
    const empty = await (await request(200, `${executivePath}/${first}/results`, advisorExecutive)).json();
    assert.equal(empty.average, null);

    await submit(204, first, advisorExecutive, Role.ADVISOR, { scores: [0, 5], comment: "ข้อความสังเคราะห์" });
    await submit(204, first, student, Role.STUDENT, { scores: [2, 1] });
    assert.equal(await pending(student, Role.STUDENT), null);
    await status(204, first, { action: "close", revision: 5 });
    await submit(409, first, otherStudent, Role.STUDENT, { scores: [5, 5] });
    for (const [path, cookie] of [[managerPath, manager], [executivePath, advisorExecutive]]) {
      const report = await (await request(200, `${path}/${first}/results`, cookie)).json();
      assert.equal(report.evaluation.status, "CLOSED");
      assert.equal(report.responseCount, 2);
      assert.equal(report.average, 2);
      assert.deepEqual(report.questions[0].distribution, [1, 0, 1, 0, 0, 0]);
      assert.deepEqual(report.questions[1].distribution, [0, 1, 0, 0, 0, 1]);
      assert.equal(report.comments.total, 1);
      assert.deepEqual(report.comments.items.map(({ comment }: { comment: string }) => comment), ["ข้อความสังเคราะห์"]);
      assert.deepEqual(Object.keys(report.comments.items[0]).sort(), ["comment", "id"]);
      const zero = await (await request(200, `${path}/${second}/results`, cookie)).json();
      assert.equal(zero.responseCount, 1);
      assert.equal(zero.average, 0);
    }

    const timed = await create({ ...prompt, title: `${prompt.title} timed`, audienceRoles: ["STUDENT"] });
    await status(204, timed, { action: "publish", revision: 0, opensAt: time(3_600_000), closesAt: time(7_200_000) });
    const list = await (await request(200, executivePath, advisorExecutive)).json();
    assert.ok(!list.items.some((item: { id: string }) => item.id === timed));
    assert.equal(await pending(otherStudent, Role.STUDENT), null);
    await prisma.serviceEvaluation.update({ where: { id: timed }, data: { opensAt: new Date(time(-120_000)), closesAt: new Date(time(120_000)) } });
    assert.equal(await pending(otherStudent, Role.STUDENT), timed);
    await prisma.serviceEvaluation.update({ where: { id: timed }, data: { closesAt: new Date(time(-60_000)) } });
    assert.equal(await pending(otherStudent, Role.STUDENT), null);
    await submit(409, timed, otherStudent, Role.STUDENT, { scores: [5, 5] });
    const closedByTime = await (await request(200, `${executivePath}/${timed}/results`, advisorExecutive)).json();
    assert.equal(closedByTime.evaluation.status, "CLOSED");
    console.log("service evaluation integration passed");
  } finally {
    http.close();
    try {
      await prisma.serviceEvaluation.deleteMany({ where: { id: { in: evaluationIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await prisma.$disconnect();
    }
  }
}

void main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
