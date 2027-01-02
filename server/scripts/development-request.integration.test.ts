import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

type Person = { id: string; name: string; cookie: string };
type AlertRow = { sourceId: string; sourceType: string; type: string; title: string; message: string };

test("นักศึกษาขอนัดงานพัฒนานักศึกษาโดยตรง และทีมดูแลรู้ว่ามีการขอนัด", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  Object.assign(process.env, {
    NODE_ENV: "test", AUTH_COOKIE_SECURE: "false", EMAIL_PROVIDER: "disabled", API_WRITE_RATE_LIMIT_MAX: "200",
    JWT_ACCESS_SECRET: randomUUID(), JWT_REFRESH_SECRET: randomUUID(),
    FIELD_ENCRYPTION_KEYS: `test:${Buffer.alloc(32, 7).toString("base64")}`,
  });
  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { HEALTH_DATA_CONSENT_VERSION } = await import("../src/lib/health-data-consent");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const userIds: string[] = [];
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      const mine = { in: userIds };
      await prisma.alert.deleteMany({ where: { OR: [{ recipientUserId: mine }, { studentId: mine }] } });
      await prisma.healthDataConsent.deleteMany({ where: { studentId: mine } });
      await prisma.consultationRequest.deleteMany({ where: { studentId: mine } });
      await prisma.caseReferral.deleteMany({ where: { studentId: mine } });
      await prisma.studentAdvisorAssignment.deleteMany({ where: { studentId: mine } });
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
  const [student, other, third, advisor, developer, specialist] = await Promise.all([
    signUp("Student", Role.STUDENT), signUp("Other", Role.STUDENT), signUp("Third", Role.STUDENT), signUp("Advisor", Role.ADVISOR),
    signUp("Developer", Role.STUDENT_DEVELOPMENT), signUp("Specialist", Role.MENTAL_HEALTH),
  ]);
  await prisma.studentAdvisorAssignment.createMany({ data: [student, third].map(({ id: studentId }) => ({ studentId, advisorId: advisor.id })) });

  const secret = "ข้อความลับถึงกองพัฒน์";
  const path = "/api/student/development-requests";
  const body = { preferredChannel: "ONLINE", note: secret };
  const current = async (person: Person) => (await call(person.cookie, "GET", "/api/student/development-request")).data.request;
  const alerts = async (person: Person, sourceId: string): Promise<AlertRow[]> =>
    (await call(person.cookie, "GET", "/api/alerts/me")).data.alerts.filter((row: AlertRow) => row.sourceId === sourceId);
  const welfare = async (id: string) => {
    const { status, data } = await call(developer.cookie, "GET", "/api/student-development/dashboard");
    assert.equal(status, 200, JSON.stringify(data));
    const found: Record<string, unknown>[] = [];
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") {
        if ("origin" in value && (value as { id?: string }).id === id) found.push(value as Record<string, unknown>);
        Object.values(value).forEach(walk);
      }
    };
    walk(data);
    return found[0];
  };

  await t.test("ต้องให้ความยินยอมก่อน และรับเฉพาะข้อมูลที่กำหนดจากนักศึกษา", async () => {
    assert.equal((await call(student.cookie, "POST", path, body)).status, 403);
    for (const person of [student, other, third]) {
      assert.ok((await call(person.cookie, "PUT", "/api/student/me/health-consent", { granted: true, version: HEALTH_DATA_CONSENT_VERSION })).status < 300);
    }
    for (const wrong of [{}, { preferredChannel: "PHONE" }, { ...body, studentId: other.id }, { ...body, note: "ก".repeat(1201) }]) {
      assert.equal((await call(student.cookie, "POST", path, wrong)).status, 400);
    }
    assert.equal((await call(advisor.cookie, "POST", path, body)).status, 403);
    assert.equal(await current(student), null);
  });

  let id = "";
  await t.test("ทีมได้รับเรื่องและอ่านข้อความได้ก่อนรับ อาจารย์รู้เพียงว่าขอนัด", async () => {
    const [first, second] = await Promise.all([call(student.cookie, "POST", path, body), call(student.cookie, "POST", path, body)]);
    assert.deepEqual([first.status, second.status].sort(), [201, 409]);
    id = (first.data.request ?? second.data.request).id;
    const [mine] = [await current(student)];
    assert.deepEqual({ id: mine.id, status: mine.status, canCancel: mine.canCancel }, { id, status: "PENDING", canCancel: true });
    assert.doesNotMatch(JSON.stringify(mine), new RegExp(secret));

    const [forTeam] = await alerts(developer, id);
    assert.equal(forTeam.type, "REFERRAL_RECEIVED");
    const [forAdvisor] = await alerts(advisor, id);
    assert.equal(forAdvisor.sourceType, "ConsultationNotice");
    const [forSpecialist] = await alerts(specialist, id);
    assert.equal(forSpecialist.sourceType, "ConsultationNotice");
    assert.doesNotMatch(JSON.stringify([forTeam, forAdvisor, forSpecialist]), new RegExp(secret));

    const waiting = await welfare(id);
    assert.equal(waiting.origin, "STUDENT");
    assert.match(String(waiting.reason), new RegExp(secret));
  });

  await t.test("งานตามเวลาไม่ปิดแจ้งเตือนระหว่างรอ และปิดหลังรับเรื่อง", async () => {
    const { followUpConsultations } = await import("../src/lib/consultation-reminder");
    const open = () => prisma.alert.count({ where: { recipientUserId: advisor.id, sourceId: id, status: "OPEN" } });
    await followUpConsultations();
    assert.equal(await open(), 1);
    const accepted = await call(developer.cookie, "PATCH", `/api/student-development/referrals/${id}/status`, { status: "ACCEPTED" });
    assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
    await followUpConsultations();
    assert.equal(await open(), 0);
    assert.match(String((await welfare(id)).reason), new RegExp(secret));
    const mine = await current(student);
    assert.deepEqual({ status: mine.status, staff: mine.staffName, canCancel: mine.canCancel }, { status: "ACCEPTED", staff: developer.name, canCancel: false });
    assert.ok(await prisma.alert.count({ where: { recipientUserId: student.id, sourceId: id } }));
    assert.equal((await call(student.cookie, "POST", `${path}/${id}/cancel`)).status, 404);
  });

  await t.test("ปิดเคสแล้วขอใหม่ได้ ยกเลิกได้เฉพาะของตนเอง และแจ้งเตือนปิดตาม", async () => {
    const closed = await call(developer.cookie, "PATCH", `/api/student-development/referrals/${id}/status`, { status: "CLOSED", closedReason: "ช่วยเหลือครบแล้ว" });
    assert.equal(closed.status, 200, JSON.stringify(closed.data));
    assert.equal(await current(student), null);
    const again = await call(student.cookie, "POST", path, { preferredChannel: "IN_PERSON" });
    assert.equal(again.status, 201);
    const next = again.data.request.id;
    assert.equal((await call(other.cookie, "POST", `${path}/${next}/cancel`)).status, 404);
    assert.equal((await call(student.cookie, "POST", `${path}/${next}/cancel`)).status, 200);
    assert.equal(await current(student), null);
    assert.equal(await prisma.alert.count({ where: { sourceId: next, status: { not: "CLOSED" } } }), 0);
  });

  await t.test("ถ้าทีมดูแลเคสอื่นอยู่ คำขอไปถึงผู้ดูแลเดิม ไม่เปิดเคสซ้อน", async () => {
    const owned = await prisma.caseReferral.create({
      data: { studentId: other.id, target: "STUDENT_DEVELOPMENT", status: "ACCEPTED", acceptedByUserId: developer.id, reason: "เคสเดิม" }, select: { id: true },
    });
    const sent = await call(other.cookie, "POST", path, body);
    assert.equal(sent.status, 201);
    assert.equal(sent.data.request, null);
    assert.equal(await prisma.caseReferral.count({ where: { studentId: other.id } }), 1);
    assert.match((await prisma.caseReferral.findUniqueOrThrow({ where: { id: owned.id } })).staffNote ?? "", new RegExp(secret));
    assert.equal((await alerts(developer, owned.id)).length, 1);
  });

  await t.test("ขอนัดผู้เชี่ยวชาญแล้วอาจารย์และงานพัฒนานักศึกษารู้ โดยไม่เห็นข้อความ", async () => {
    const sent = await call(third.cookie, "POST", "/api/student/counseling-requests", {
      specialistId: specialist.id, preferredChannel: "ONLINE", note: secret,
    });
    assert.equal(sent.status, 201, JSON.stringify(sent.data));
    const referral = await prisma.caseReferral.findFirstOrThrow({ where: { studentId: third.id, target: "COUNSELING_CENTER" }, select: { id: true } });
    for (const person of [advisor, developer]) {
      const [notice] = await alerts(person, referral.id);
      assert.equal(notice.sourceType, "ConsultationNotice");
      assert.doesNotMatch(JSON.stringify(notice), new RegExp(secret));
    }
    const cancelled = await call(third.cookie, "POST", `/api/student/counseling-requests/${referral.id}/cancel`);
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data));
    assert.equal(await prisma.alert.count({ where: { sourceId: referral.id, sourceType: "ConsultationNotice", status: { not: "CLOSED" } } }), 0);
  });

  await t.test("ขอนัดโดยไม่เลือกผู้เชี่ยวชาญ หรือขอนัดอาจารย์ อีกสองฝ่ายรู้ทันทีเช่นกัน", async () => {
    const general = await call(third.cookie, "POST", "/api/student/counseling-requests", { note: secret });
    assert.equal(general.status, 201, JSON.stringify(general.data));
    const referral = await prisma.caseReferral.findFirstOrThrow({
      where: { studentId: third.id, target: "COUNSELING_CENTER", status: "PENDING" }, select: { id: true },
    });
    // นัดอาจารย์ได้หลังไม่มีเคสผู้เชี่ยวชาญค้างอยู่
    const noticesOfGeneral = await Promise.all([advisor, developer].map((person) => alerts(person, referral.id)));
    assert.equal((await call(third.cookie, "POST", `/api/student/counseling-requests/${referral.id}/cancel`)).status, 200);
    const teacherRequest = await call(third.cookie, "POST", "/api/student/consultation-requests", {
      teacherId: advisor.id, teacherKind: "ADVISOR", topic: "สุขภาพใจและความเครียด", preferredChannel: "ONLINE", note: secret,
    });
    assert.equal(teacherRequest.status, 201, JSON.stringify(teacherRequest.data));
    const consultation = await prisma.consultationRequest.findFirstOrThrow({ where: { studentId: third.id }, select: { id: true } });
    const noticesOfConsultation = await Promise.all([developer, specialist].map((person) => alerts(person, consultation.id)));
    // ผู้เชี่ยวชาญต้องเห็นบนหน้าหลัก ไม่ใช่มีแค่ในฐานข้อมูล
    const dashboard = await call(specialist.cookie, "GET", "/api/mental-health/dashboard");
    assert.equal(dashboard.status, 200, JSON.stringify(dashboard.data));
    assert.ok((dashboard.data.alerts as { sourceId: string | null }[]).some(({ sourceId }) => sourceId === consultation.id));
    for (const found of [...noticesOfGeneral, ...noticesOfConsultation]) {
      assert.deepEqual(found.map(({ sourceType }) => sourceType), ["ConsultationNotice"]);
      assert.doesNotMatch(JSON.stringify(found), new RegExp(secret));
    }
  });
});
