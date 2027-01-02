import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { BehaviorSeverity, Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

const HOUR = 60 * 60 * 1000;

test("เปิดเคสให้นักศึกษา ส่งข้อสังเกตถึงผู้ดูแล และเตือนคำขอปรึกษาที่ค้าง", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { followUpConsultations } = await import("../src/lib/consultation-reminder");
  const { remindUnansweredObservations } = await import("../src/lib/observation-notify");
  const { HEALTH_DATA_CONSENT_VERSION } = await import("../src/lib/health-data-consent");
  const server = app.listen(0, "127.0.0.1");
  const ids: string[] = [];
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      const mine = { in: ids };
      await prisma.$transaction([
        prisma.openConsultationRoom.deleteMany({ where: { studentId: mine } }),
        prisma.caseReferral.deleteMany({ where: { studentId: mine } }),
        prisma.consultationRequest.deleteMany({ where: { studentId: mine } }),
        prisma.behaviorRecord.deleteMany({ where: { studentId: mine } }),
        prisma.alert.deleteMany({ where: { studentId: mine } }),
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
  const login = async (email: string) => {
    const response = await request("/api/auth/login", "", "POST", { identifier: email, password: await fixturePassword(email, password) });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  };
  const specialist = await createUser("Specialist", Role.MENTAL_HEALTH);
  const staff = await createUser("Staff", Role.STUDENT_DEVELOPMENT);
  const teacher = await createUser("Teacher", Role.ADVISOR);
  const walkIn = await createUser("Walk in", Role.STUDENT);
  const phoned = await createUser("Phoned", Role.STUDENT);
  const chatting = await createUser("Chatting", Role.STUDENT);
  const [specialistCookie, staffCookie, teacherCookie, studentCookie] = [
    await login(specialist.email!), await login(staff.email!), await login(teacher.email!), await login(walkIn.email!),
  ];
  await prisma.healthDataConsent.create({ data: { studentId: walkIn.id, version: HEALTH_DATA_CONSENT_VERSION, granted: true } });
  const intake = { studentId: walkIn.id, channel: "นักศึกษาเดินมาพบ", reason: "Synthetic reason" };
  const now = Date.now();

  await t.test("ผู้เชี่ยวชาญค้นชื่อ เปิดเคส และได้เป็นผู้ดูแลทันที", async () => {
    assert.equal((await request("/api/mental-health/case-intakes", studentCookie, "POST", intake)).status, 403);
    assert.equal((await request("/api/mental-health/case-intakes", teacherCookie, "POST", intake)).status, 403);
    const search = await request(`/api/mental-health/intake-students?search=${encodeURIComponent(`${key} Walk`)}`, specialistCookie);
    const found = await search.json() as { students: { id: string }[] };
    assert.deepEqual(found.students.map(({ id }) => id), [walkIn.id]);

    // เปิดการเชื่อมต่อไว้ก่อน เพราะ localhost บน Windows เชื่อมต่อใหม่ช้าจนธุรกรรมหมดเวลารอ
    await Promise.all([0, 1].map(() => prisma.$queryRaw`SELECT pg_sleep(0.1)::text`));
    const [first, second] = await Promise.all([0, 1].map(() => request("/api/mental-health/case-intakes", specialistCookie, "POST", intake)));
    assert.deepEqual([first.status, second.status].sort(), [201, 409]);
    const referral = await prisma.caseReferral.findFirstOrThrow({ where: { studentId: walkIn.id } });
    assert.equal(referral.status, "ACCEPTED");
    assert.equal(referral.acceptedByUserId, specialist.id);
    const alerts = await prisma.alert.findMany({ where: { sourceId: referral.id } });
    assert.deepEqual(alerts.map(({ recipientUserId }) => recipientUserId), [walkIn.id]);
    assert.equal(await prisma.auditLog.count({ where: { action: "case-intake.create", entityId: referral.id } }), 1);
  });

  await t.test("ข้อสังเกตรุนแรงของนักศึกษาที่ไม่มีที่ปรึกษาถึงเจ้าหน้าที่ แล้วปิดเมื่อเปิดเคส", async () => {
    const response = await request("/api/advisor/observation-records", teacherCookie, "POST", {
      studentId: phoned.id, observedAt: new Date(now).toISOString(), category: "การเรียน", details: "Synthetic observation", severity: BehaviorSeverity.HIGH,
    });
    assert.equal(response.status, 201, await response.clone().text());
    assert.match((await response.json() as { message: string }).message, /งานพัฒนานักศึกษา/);
    const where = { studentId: phoned.id, recipientUserId: staff.id, sourceType: "BehaviorRecord" };
    assert.equal((await prisma.alert.findFirstOrThrow({ where })).priority, "HIGH");

    await remindUnansweredObservations(new Date(now + 25 * HOUR));
    await remindUnansweredObservations(new Date(now + 26 * HOUR));
    assert.equal((await prisma.alert.findFirstOrThrow({ where })).escalationCount, 1);

    const opened = await request("/api/student-development/case-intakes", staffCookie, "POST", {
      ...intake, studentId: phoned.id, channel: "คนอื่นแจ้งมา", destination: "COUNSELING", isUrgent: true,
    });
    assert.equal(opened.status, 201, await opened.clone().text());
    const referral = await prisma.caseReferral.findFirstOrThrow({ where: { studentId: phoned.id } });
    assert.equal(referral.status, "PENDING");
    assert.equal(referral.isUrgent, true);
    assert.ok(await prisma.alert.findFirst({ where: { sourceId: referral.id, recipientUserId: specialist.id } }));
    assert.equal((await prisma.alert.findFirstOrThrow({ where })).status, "CLOSED");

    const self = await request("/api/student-development/case-intakes", staffCookie, "POST", { ...intake, studentId: phoned.id, destination: "SELF" });
    assert.equal(self.status, 201, await self.clone().text());
  });

  await t.test("เปิดเคสจากห้องสนทนาได้เฉพาะห้องที่เปิดเผยตัวตนและเป็นห้องของตน", async () => {
    const room = await prisma.openConsultationRoom.create({ data: {
      studentId: chatting.id, specialistId: specialist.id, mode: "ANONYMOUS", expiresAt: new Date(now + HOUR),
    } });
    const open = () => request("/api/mental-health/consultation-room/case", specialistCookie, "POST", { roomId: room.id, reason: "Synthetic" });
    assert.equal((await open()).status, 404);
    await prisma.openConsultationRoom.update({ where: { id: room.id }, data: { mode: "IDENTIFIED" } });
    const response = await open();
    assert.equal(response.status, 201, await response.clone().text());
    assert.equal(await prisma.caseReferral.count({ where: { studentId: chatting.id, acceptedByUserId: specialist.id } }), 1);
  });

  await t.test("คำขอที่อาจารย์ไม่ตอบถูกเตือน ถึงเจ้าหน้าที่ครั้งที่สอง และถูกคืนเมื่ออาจารย์ออก", async () => {
    await prisma.caseReferral.updateMany({ where: { studentId: walkIn.id }, data: { status: "CLOSED" } });
    const created = await request("/api/student/consultation-requests", studentCookie, "POST", {
      teacherId: teacher.id, teacherKind: "INSTRUCTOR", topic: "อื่น ๆ", preferredChannel: "ONLINE",
    });
    assert.equal(created.status, 201, await created.clone().text());
    const consultation = await prisma.consultationRequest.findFirstOrThrow({ where: { studentId: walkIn.id } });
    const teacherAlert = () => prisma.alert.findUniqueOrThrow({ where: { id: consultation.alertId! } });
    const staffAlerts = (status: "OPEN" | "CLOSED") => prisma.alert.count({
      where: { sourceType: "ConsultationFollowUp", sourceId: consultation.id, recipientUserId: staff.id, status },
    });

    await followUpConsultations(new Date(now + 25 * HOUR));
    await followUpConsultations(new Date(now + 26 * HOUR));
    assert.equal((await teacherAlert()).escalationCount, 1);
    assert.equal(await staffAlerts("OPEN"), 0);
    await followUpConsultations(new Date(now + 50 * HOUR));
    assert.equal((await teacherAlert()).escalationCount, 2);
    assert.equal(await staffAlerts("OPEN"), 1);

    await prisma.consultationRequest.update({ where: { id: consultation.id }, data: { status: "ACCEPTED" } });
    await followUpConsultations(new Date(now + 51 * HOUR));
    assert.equal(await staffAlerts("CLOSED"), 1);

    await prisma.user.update({ where: { id: teacher.id }, data: { isActive: false } });
    await followUpConsultations(new Date(now + 52 * HOUR));
    assert.equal((await prisma.consultationRequest.findUniqueOrThrow({ where: { id: consultation.id } })).status, "CANCELLED");
    assert.equal((await teacherAlert()).status, "CLOSED");
    assert.equal(await staffAlerts("OPEN"), 1);
  });
});
