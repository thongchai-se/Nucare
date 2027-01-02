import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

type Person = { id: string; name: string; cookie: string };
type Step = { id: string; title: string; owner: string; dueAt: string | null; doneAt: string | null; result: string | null };

test("แผนการดูแลรายบุคคลเป็นของผู้ดูแลเคส และนักศึกษาเห็นเฉพาะสิ่งที่ตนต้องทำ", async (t) => {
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
      await prisma.alert.deleteMany({ where: { OR: [{ recipientUserId: mine }, { studentId: mine }] } });
      await prisma.caseReferral.deleteMany({ where: { studentId: mine } });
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
  const key = randomUUID().slice(0, 8);
  const password = `Fixture-${randomUUID()}`;
  const hash = await bcrypt.hash(password, 4);
  const signUp = async (label: string, role: Role): Promise<Person> => {
    const user = await prisma.user.create({ data: { role, email: `${randomUUID()}@test.invalid`, password: hash, name: `${key} ${label}` } });
    userIds.push(user.id);
    const login = await call("", "POST", "/api/auth/login", { identifier: user.email, password: await fixturePassword(user.email!, password) });
    assert.equal(login.status, 200);
    return { id: user.id, name: user.name, cookie: login.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ") };
  };
  const [student, advisor, developer, teammate, specialist] = await Promise.all([
    signUp("Student", Role.STUDENT), signUp("Advisor", Role.ADVISOR), signUp("Developer", Role.STUDENT_DEVELOPMENT),
    signUp("Teammate", Role.STUDENT_DEVELOPMENT), signUp("Specialist", Role.MENTAL_HEALTH),
  ]);

  const referral = await prisma.caseReferral.create({
    data: { studentId: student.id, target: "STUDENT_DEVELOPMENT", status: "ACCEPTED", acceptedByUserId: developer.id, reason: "สมมติ" }, select: { id: true },
  });
  const path = `/api/student-development/referrals/${referral.id}/care-plan`;
  const read = async (person = developer): Promise<{ goal: string | null; steps: Step[] }> => (await call(person.cookie, "GET", path)).data;
  const day = (offset: number) => new Date(Date.now() + (7 * 3600 + offset * 86400) * 1000).toISOString().slice(0, 10);
  const plan = {
    goal: "เป้าหมายลับ",
    steps: [{ title: "โทรติดตามเรื่องการนอน", owner: "CARER", dueAt: day(7) }, { title: "เดินวันละ 20 นาที", owner: "STUDENT", dueAt: null }],
  };

  await t.test("เฉพาะผู้ดูแลเคสของทีมนั้นอ่านและบันทึกได้ ข้อมูลที่ไม่ครบถูกปฏิเสธ", async () => {
    assert.deepEqual(await read(), { goal: null, steps: [] });
    for (const outsider of [teammate, specialist, advisor, student]) {
      assert.ok([403, 404].includes((await call(outsider.cookie, "GET", path)).status));
      assert.ok([403, 409].includes((await call(outsider.cookie, "PUT", path, plan)).status));
    }
    assert.equal((await call(specialist.cookie, "GET", `/api/mental-health/referrals/${referral.id}/care-plan`)).status, 404);
    for (const wrong of [
      { ...plan, goal: " " }, { ...plan, steps: [] }, { ...plan, note: "x" },
      { ...plan, steps: [{ ...plan.steps[0], owner: "ADVISOR" }] }, { ...plan, steps: [{ ...plan.steps[0], dueAt: day(-1) }] },
    ]) assert.equal((await call(developer.cookie, "PUT", path, wrong)).status, 400);
    assert.deepEqual(await read(), { goal: null, steps: [] });
  });

  await t.test("บันทึกแผนแบบเข้ารหัส ทำเสร็จพร้อมผล และขั้นที่เสร็จแล้วแก้หรือลบไม่ได้", async () => {
    assert.equal((await call(developer.cookie, "PUT", path, plan)).status, 200);
    const saved = await read();
    assert.equal(saved.goal, plan.goal);
    assert.deepEqual(saved.steps.map(({ title, owner }) => ({ title, owner })), plan.steps.map(({ title, owner }) => ({ title, owner })));
    const [raw] = await prisma.$queryRaw<{ goal: string; title: string }[]>`
      SELECT r."carePlanGoal" AS goal, s."title" FROM "CaseReferral" r JOIN "CarePlanStep" s ON s."referralId" = r.id WHERE r.id = ${referral.id} LIMIT 1`;
    assert.doesNotMatch(JSON.stringify(raw), /เป้าหมายลับ|โทรติดตาม|เดินวันละ/);

    const [first, second] = saved.steps as [Step, Step];
    const done = { done: true, result: "นอนได้ 6 ชั่วโมง" };
    assert.equal((await call(teammate.cookie, "PATCH", `${path}/steps/${first.id}`, done)).status, 409);
    assert.equal((await call(developer.cookie, "PATCH", `${path}/steps/${first.id}`, done)).status, 200);
    assert.equal((await call(developer.cookie, "PATCH", `${path}/steps/${first.id}`, done)).status, 409);
    assert.equal((await read()).steps[0]?.result, done.result);

    const keep = { id: second.id, title: second.title, owner: second.owner, dueAt: null };
    assert.equal((await call(developer.cookie, "PUT", path, { goal: "ใหม่", steps: [keep] })).status, 409);
    const locked = { id: first.id, title: first.title, owner: first.owner, dueAt: day(7) };
    assert.equal((await call(developer.cookie, "PUT", path, { goal: "ใหม่", steps: [{ ...locked, title: "เปลี่ยน" }, keep] })).status, 409);
    assert.equal((await read()).goal, plan.goal);
    assert.equal((await call(developer.cookie, "PUT", path, { goal: "ใหม่", steps: [{ ...keep, title: "เดินวันละ 30 นาที" }, locked] })).status, 200);
    const changed = await read();
    assert.deepEqual(changed.steps.map(({ title }) => title), ["เดินวันละ 30 นาที", first.title]);
    assert.equal(changed.steps[1]?.result, done.result);
  });

  await t.test("นักศึกษาเห็นเฉพาะขั้นตอนของตนเอง ไม่เห็นเป้าหมายหรือผล", async () => {
    const { data } = await call(student.cookie, "GET", "/api/student/dashboard");
    assert.deepEqual(data.carePlanSteps.map(({ title, carerName }: { title: string; carerName: string }) => ({ title, carerName })), [{ title: "เดินวันละ 30 นาที", carerName: developer.name }]);
    assert.doesNotMatch(JSON.stringify(data), /โทรติดตามเรื่องการนอน|นอนได้ 6 ชั่วโมง/);
  });

  await t.test("กดเสร็จแทนกันไม่ได้ นักศึกษากดขั้นของตนเอง และผู้ดูแลขอให้ทำอีกครั้งได้", async () => {
    const { steps } = await read();
    const mine = steps.find(({ owner }) => owner === "STUDENT")!;
    const carer = steps.find(({ owner }) => owner === "CARER")!;
    const press = (person: typeof student, id: string) => call(person.cookie, "POST", `/api/student/care-plan-steps/${id}/done`);
    assert.equal((await call(developer.cookie, "PATCH", `${path}/steps/${mine.id}`, { done: true })).status, 409);
    assert.equal((await press(student, carer.id)).status, 409);
    assert.equal((await press(developer, mine.id)).status, 403);
    const done = await press(student, mine.id);
    assert.equal(done.status, 200);
    assert.ok(done.data.carePlanSteps[0].doneAt);
    assert.equal((await press(student, mine.id)).status, 409);
    assert.ok((await read()).steps.find(({ id }) => id === mine.id)?.doneAt);
    assert.equal((await call(developer.cookie, "PATCH", `${path}/steps/${mine.id}`, { done: false })).status, 200);
    assert.ok(await prisma.alert.count({ where: { recipientUserId: student.id, sourceType: "CarePlan", sourceId: referral.id } }) >= 1);
  });

  await t.test("ผู้รับช่วงเห็นแผนต่อ และปิดเคสแล้วอ่านได้แต่แก้ไม่ได้", async () => {
    assert.equal((await call(teammate.cookie, "POST", `/api/student-development/referrals/${referral.id}/claim`, {})).status, 200);
    assert.equal((await call(developer.cookie, "GET", path)).status, 404);
    assert.equal((await read(teammate)).steps.length, 2);
    assert.equal((await call(teammate.cookie, "PATCH", `/api/student-development/referrals/${referral.id}/status`, { status: "CLOSED", closedReason: "จบการดูแล" })).status, 200);
    assert.equal((await read(teammate)).goal, "ใหม่");
    assert.equal((await call(teammate.cookie, "PUT", path, plan)).status, 409);
    assert.deepEqual((await call(student.cookie, "GET", "/api/student/dashboard")).data.carePlanSteps, []);
    assert.equal(await prisma.auditLog.count({ where: { entityId: referral.id, action: { in: ["care-plan.save", "care-plan.step"] } } }), 4);
  });
});
