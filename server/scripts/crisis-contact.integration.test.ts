import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

const HOUR = 60 * 60 * 1000;

test("บันทึกผลการติดต่อหลังแชท AI พบข้อความวิกฤต", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.EXECUTIVE_DETAILS_ENABLED = "true";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { recordWellnessTrendsFromChatMessage } = await import("../src/lib/student-chat/record-wellness-trends");
  const { claimCrisisReminder, notifyAdvisorsOfWellnessSignals } = await import("../src/lib/student-chat/notify-advisors-of-wellness");
  const server = app.listen(0, "127.0.0.1");
  const ids: string[] = [];
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      const mine = { in: ids };
      await prisma.$transaction([
        prisma.caseReferral.deleteMany({ where: { studentId: mine } }),
        prisma.alert.deleteMany({ where: { studentId: mine } }),
        prisma.studentAdvisorAssignment.deleteMany({ where: { studentId: mine } }),
        prisma.auditLog.deleteMany({ where: { actorUserId: mine } }),
        prisma.trafficLog.deleteMany({ where: { actorUserId: mine } }),
        prisma.user.deleteMany({ where: { id: mine } }),
      ]);
    } finally {
      await prisma.$disconnect();
    }
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const request = (path: string, cookie: string, method = "GET", body?: unknown) => fetch(`http://127.0.0.1:${address.port}${path}`, {
    method, headers: { cookie, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });

  const key = randomUUID();
  const password = `Fixture-${randomUUID()}`;
  const hash = await bcrypt.hash(password, 4);
  const createUser = async (label: string, role: Role) => {
    const user = await prisma.user.create({ data: { role, email: `${randomUUID()}@test.invalid`, password: hash, name: `${key} ${label}` } });
    ids.push(user.id);
    return user;
  };
  const login = async ({ email }: { email: string | null }) => {
    const response = await request("/api/auth/login", "", "POST", { identifier: email, password: await fixturePassword(email, password) });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  };
  const student = await createUser("Student", Role.STUDENT);
  const advisor = await createUser("Advisor", Role.ADVISOR);
  const stranger = await createUser("Stranger", Role.ADVISOR);
  const specialist = await createUser("Specialist", Role.MENTAL_HEALTH);
  const staff = await createUser("Staff", Role.STUDENT_DEVELOPMENT);
  const executive = await createUser("Executive", Role.EXECUTIVE);
  await prisma.studentAdvisorAssignment.create({ data: { studentId: student.id, advisorId: advisor.id } });
  const [studentCookie, advisorCookie, strangerCookie, specialistCookie, staffCookie, executiveCookie] =
    await Promise.all([student, advisor, stranger, specialist, staff, executive].map(login));

  /** จำลองขั้นตอนเดียวกับแชท: ล็อกบัญชี เก็บสัญญาณ แล้วแจ้งบุคลากร */
  const detect = () => prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${student.id} FOR UPDATE`;
    await recordWellnessTrendsFromChatMessage(tx, student.id, "", ["SELF_HARM_CRISIS"]);
    return Boolean(await notifyAdvisorsOfWellnessSignals(tx, student.id, ["SELF_HARM_CRISIS"]));
  });
  const signal = () => prisma.studentWellnessTrendSummary.findUniqueOrThrow({
    where: { studentId_signalCode: { studentId: student.id, signalCode: "SELF_HARM_CRISIS" } },
  });
  const record = async (cookie: string, outcome: string, lastDetectedAt?: string) => request("/api/alerts/crisis-contacts", cookie, "POST", {
    studentId: student.id, outcome, lastDetectedAt: lastDetectedAt ?? (await signal()).lastDetectedAt.toISOString(),
  });
  const mine = { studentId: student.id, sourceType: "StudentWellnessTrend", recipientUserId: { in: [advisor.id, specialist.id, staff.id] } };
  const openAlerts = () => prisma.alert.count({ where: { ...mine, status: { not: "CLOSED" } } });
  const panel = async () => {
    const { crisisSignals } = await (await request("/api/mental-health/dashboard", specialistCookie)).json() as {
      crisisSignals: { student: { id: string }; occurrenceCount: number; lastDetectedAt: string; contact: { outcome: string; by: string; unreachableCount: number } | null }[];
    };
    return crisisSignals.find((row) => row.student.id === student.id);
  };
  const badges = async () => {
    const { students } = await (await request("/api/advisor/students", advisorCookie)).json() as { students: { hasCrisisWellnessSignal: boolean }[] };
    const roster = await (await request(`/api/executive/students?search=${key}&risk=crisis`, executiveCookie)).json() as { total: number };
    return [students[0].hasCrisisWellnessSignal, roster.total];
  };

  await t.test("แจ้งทันที และผู้เชี่ยวชาญเห็นจำนวนครั้งกับครั้งล่าสุด", async () => {
    assert.equal(await detect(), true);
    assert.equal(await detect(), false);
    assert.equal(await openAlerts(), 3);
    // งานพัฒนานักศึกษาเห็นบนหน้าแรกพร้อมเบอร์ติดต่อตั้งแต่ครั้งแรก
    const home = await (await request("/api/student-development/dashboard", staffCookie)).json() as { crisisSignals: { student: { id: string } }[] };
    assert.ok(home.crisisSignals.some((row) => row.student.id === student.id));
    const row = await panel();
    assert.deepEqual([row?.occurrenceCount, row?.lastDetectedAt, row?.contact], [2, (await signal()).lastDetectedAt.toISOString(), null]);
    assert.deepEqual(await badges(), [true, 1]);
  });

  await t.test("คนที่ไม่เกี่ยวข้องและข้อมูลที่ไม่ถูกต้องถูกปฏิเสธ", async () => {
    assert.equal((await record(studentCookie, "SAFE")).status, 403);
    assert.equal((await record(executiveCookie, "SAFE")).status, 403);
    assert.equal((await record(strangerCookie, "SAFE")).status, 404);
    assert.equal((await record(specialistCookie, "CASE_OPENED")).status, 400);
    assert.equal((await record(specialistCookie, "SAFE", new Date(0).toISOString())).status, 409);
    assert.equal(await prisma.crisisContact.count({ where: { studentId: student.id } }), 0);
    assert.equal(await openAlerts(), 3);
  });

  await t.test("ติดต่อไม่ได้ เรื่องยังค้าง ทีมเห็นว่าใครลองแล้วกี่ครั้ง และยังเตือนซ้ำ", async () => {
    assert.equal((await record(advisorCookie, "UNREACHABLE")).status, 201);
    assert.equal((await record(advisorCookie, "UNREACHABLE")).status, 201);
    const row = await panel();
    assert.deepEqual([row?.contact?.outcome, row?.contact?.by, row?.contact?.unreachableCount], ["UNREACHABLE", advisor.name, 2]);
    assert.deepEqual(await badges(), [true, 1]);
    assert.ok(await prisma.$transaction((tx) => claimCrisisReminder(tx, student.id, new Date(Date.now() + 25 * HOUR))));
    // งานพัฒนานักศึกษาเห็นข้อมูลชุดเดียวกันและบันทึกผลได้
    const { alerts } = await (await request("/api/alerts/me", staffCookie)).json() as { alerts: { crisisSignal?: { occurrenceCount: number; contact: { by: string } } }[] };
    assert.deepEqual([alerts[0].crisisSignal?.occurrenceCount, alerts[0].crisisSignal?.contact.by], [2, advisor.name]);
    assert.equal((await record(staffCookie, "UNREACHABLE")).status, 201);
  });

  await t.test("เตือนผิดปิดเรื่องของทุกคนและเอาป้ายลง แต่จำนวนครั้งยังอยู่", async () => {
    assert.equal((await record(specialistCookie, "FALSE_ALARM")).status, 201);
    assert.equal(await prisma.alert.count({ where: { studentId: student.id, sourceType: "StudentWellnessTrend", status: { not: "CLOSED" } } }), 0);
    const closed = await prisma.alert.findFirstOrThrow({ where: { ...mine, recipientUserId: advisor.id } });
    assert.equal(closed.resolutionNote, `เตือนผิด · บันทึกโดย ${specialist.name}`);
    assert.equal(await panel(), undefined);
    assert.deepEqual(await badges(), [false, 0]);
    const { history } = await (await request(`/api/advisor/students/${student.id}/history`, advisorCookie)).json() as { history: { action: string; actorName: string }[] };
    assert.deepEqual(history.map(({ action, actorName }) => [action, actorName]), [["เตือนผิด", specialist.name]]);
    assert.equal((await signal()).occurrenceCount, 2);
    assert.equal((await record(advisorCookie, "SAFE")).status, 409);
    const audit = await prisma.auditLog.findMany({ where: { action: "crisis-contact.create", actorUserId: specialist.id } });
    assert.equal(audit.length, 1);
    assert.match(audit[0].description ?? "", /^outcome=FALSE_ALARM\b/);
  });

  await t.test("พบข้อความใหม่หลังปิดเรื่อง แจ้งใหม่ทันทีและป้ายขึ้นอีกครั้ง", async () => {
    assert.equal(await detect(), true);
    assert.equal(await openAlerts(), 3);
    assert.deepEqual(await badges(), [true, 1]);
    assert.equal((await panel())?.occurrenceCount, 3);
  });

  await t.test("เคสเรื่องอื่นไม่เอาป้ายลง เคสของผู้เชี่ยวชาญเอาป้ายลง และข้อความใหม่ยังแจ้งทันที", async () => {
    const intake = { studentId: student.id, channel: "แชท AI แจ้งเตือน", reason: "Synthetic reason" };
    const welfare = await request("/api/student-development/case-intakes", staffCookie, "POST", { ...intake, channel: "นักศึกษาเดินมาพบ", destination: "SELF" });
    assert.equal(welfare.status, 201, await welfare.clone().text());
    assert.deepEqual(await badges(), [true, 1]);
    assert.ok(await panel());

    const opened = await request("/api/mental-health/case-intakes", specialistCookie, "POST", intake);
    assert.equal(opened.status, 201, await opened.clone().text());
    assert.deepEqual(await badges(), [false, 0]);
    assert.equal(await panel(), undefined);
    const last = await prisma.crisisContact.findFirstOrThrow({ where: { studentId: student.id }, orderBy: { createdAt: "desc" } });
    assert.deepEqual([last.outcome, last.actorUserId], ["CASE_OPENED", specialist.id]);

    assert.equal(await detect(), true);
    assert.ok(await panel());
    assert.equal((await record(advisorCookie, "SAFE")).status, 201);
    assert.deepEqual(await badges(), [false, 0]);
  });
});
