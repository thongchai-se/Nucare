import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { Role, type Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

const DAY = 24 * 60 * 60 * 1000;

test("รอบแบบประเมิน การติดตามผลเสี่ยงสูง และเคสที่ไม่มีผู้รับ ต้องไปถึงคนที่เกี่ยวข้อง", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { materializeDueWaves } = await import("../src/lib/survey-auto-schedule");
  const { notifyOpenWaveStudents } = await import("../src/lib/survey-wave-open-notify");
  const { closeExpiredOpenWaves } = await import("../src/lib/survey-wave-lifecycle");
  const { dueScreenings } = await import("../src/lib/high-risk-screening-notify");
  const { loadScreeningFollowUps } = await import("../src/lib/screening-follow-up");
  const server = app.listen(0, "127.0.0.1");
  const ids: string[] = [];
  const surveyIds: string[] = [];
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      const mine = { in: ids };
      const waves = await prisma.surveyWave.findMany({ where: { surveyId: { in: surveyIds } }, select: { id: true } });
      await prisma.$transaction([
        prisma.alert.deleteMany({ where: { sourceId: { in: waves.map(({ id }) => id) } } }),
        prisma.surveyWave.deleteMany({ where: { surveyId: { in: surveyIds } } }),
        prisma.surveyVersion.deleteMany({ where: { surveyId: { in: surveyIds } } }),
        prisma.survey.deleteMany({ where: { id: { in: surveyIds } } }),
        prisma.specializedCareRecord.deleteMany({ where: { studentId: mine } }),
        prisma.mentalHealthAppointment.deleteMany({ where: { studentId: mine } }),
        prisma.caseReferral.deleteMany({ where: { studentId: mine } }),
        prisma.alert.deleteMany({ where: { studentId: mine } }),
        prisma.auditLog.deleteMany({ where: { actorUserId: mine } }),
        prisma.trafficLog.deleteMany({ where: { actorUserId: mine } }),
        prisma.studentAdvisorAssignment.deleteMany({ where: { studentId: mine } }),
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

  const key = `gaps-${randomUUID()}`;
  const section = key.slice(0, 30);
  const password = randomUUID();
  const passwordHash = await bcrypt.hash(password, 4);
  const createUser = async (name: string, role: Role) => {
    const user = await prisma.user.create({ data: {
      name: `${key} ${name}`, email: `${randomUUID()}@example.invalid`, password: passwordHash, role,
      ...(role === Role.STUDENT ? { section, studyYear: 2 } : {}),
    } });
    ids.push(user.id);
    return user;
  };
  const login = async (email: string | null) => {
    const response = await request("/api/auth/login", "", "POST", { identifier: email, password: await fixturePassword(email, password) });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  };
  const staff = await createUser("Staff", Role.STUDENT_DEVELOPMENT);
  const teacher = await createUser("Teacher", Role.ADVISOR);
  const specialist = await createUser("Specialist", Role.MENTAL_HEALTH);
  const student = await createUser("Student", Role.STUDENT);
  await prisma.studentAdvisorAssignment.create({ data: { studentId: student.id, advisorId: teacher.id } });
  const [staffCookie, teacherCookie, specialistCookie] = [
    await login(staff.email), await login(teacher.email), await login(specialist.email),
  ];
  const now = new Date();
  const createSurvey = async (title: string) => {
    const survey = await prisma.survey.create({ data: {
      title: `${key} ${title}`, status: "PUBLISHED", createdById: staff.id, audienceType: "RULE_BASED",
      eligibilityRule: { create: { sections: [section] } },
      questions: { create: [{ prompt: "Synthetic", type: "TEXT", order: 1 }] },
    } });
    surveyIds.push(survey.id);
    return survey;
  };
  const alertsOf = (waveId: string) => prisma.alert.findMany({
    where: { sourceType: "SurveyWave", sourceId: waveId }, select: { recipientUserId: true }, orderBy: { createdAt: "asc" },
  }).then((rows) => rows.map(({ recipientUserId }) => recipientUserId));

  await t.test("ก่อนมีรอบเปิด หน้าหลักไม่ขึ้นว่าทำครบ และคนที่ไม่เคยประเมินไม่ขึ้นว่าปกติ", async () => {
    if (!await prisma.surveyWave.count({ where: { status: "OPEN" } })) {
      const { screeningStats } = await (await request("/api/student-development/dashboard", staffCookie)).json();
      assert.deepEqual([screeningStats.totalTarget, screeningStats.percentage], [0, 0]);
    }
    const { students } = await (await request("/api/advisor/students", teacherCookie)).json();
    assert.deepEqual(students.map((row: { riskLevel: string }) => row.riskLevel), ["none"]);
  });

  await t.test("รอบครั้งเดียวที่ตั้งเวลาไว้เปิดเอง แจ้งคนละครั้ง และรวมคนที่เพิ่มทีหลัง", async () => {
    const survey = await createSurvey("One shot");
    const create = (opensAt: Date) => prisma.surveyWave.create({ data: {
      surveyId: survey.id, label: "Synthetic", opensAt, closesAt: new Date(+now + 7 * DAY), status: "SCHEDULED",
    } });
    const stale = await create(new Date(+now - 2 * DAY));
    const wave = await create(new Date(+now - DAY));
    const future = await create(new Date(+now + DAY));

    await materializeDueWaves(now);
    assert.equal((await prisma.surveyWave.findUniqueOrThrow({ where: { id: wave.id } })).status, "OPEN");
    assert.deepEqual(await alertsOf(wave.id), [student.id]);

    const late = await createUser("Late", Role.STUDENT);
    await Promise.all([0, 1].map(() => prisma.$queryRaw`SELECT pg_sleep(0.1)::text`));
    await materializeDueWaves(now);
    await Promise.all([0, 1].map(() => notifyOpenWaveStudents({ waveId: wave.id, now })));
    assert.deepEqual((await alertsOf(wave.id)).sort(), [student.id, late.id].sort());
    const states = await prisma.surveyWave.findMany({ where: { surveyId: survey.id }, select: { id: true, status: true } });
    const stateOf = (id: string) => states.find((row) => row.id === id)?.status;
    assert.deepEqual([stateOf(stale.id), stateOf(wave.id), stateOf(future.id)], ["SCHEDULED", "OPEN", "SCHEDULED"]);

    const dashboard = await (await request("/api/student-development/dashboard", staffCookie)).json();
    const { totalTarget, completed, pending, notAssigned } = dashboard.screeningStats;
    assert.ok(pending >= 2);
    assert.equal(completed + pending, totalTarget);
    assert.equal(totalTarget + notAssigned, await prisma.user.count({ where: { role: "STUDENT", isActive: true } }));
  });

  await t.test("สร้างรอบแบบเปิดทันทีแจ้งนักศึกษา เปิดซ้ำหลังปิดแจ้งใหม่ รอบที่ยังไม่ถึงวันไม่แจ้ง", async () => {
    const survey = await createSurvey("Open now");
    const path = `/api/student-development/surveys/${survey.id}/waves`;
    const response = await request(path, staffCookie, "POST", { label: "Synthetic", opensAt: null, openNow: true });
    assert.equal(response.status, 201, await response.clone().text());
    const { wave, notifiedCount } = await response.json();
    assert.equal(notifiedCount, 2);
    const open = () => request(`${path}/${wave.id}/open`, staffCookie, "POST", {});
    assert.equal((await (await open()).json()).notifiedCount, 0);
    assert.equal((await request(`${path}/${wave.id}/close`, staffCookie, "POST", {})).status, 200);
    assert.equal((await (await open()).json()).notifiedCount, 2);
    await closeExpiredOpenWaves(new Date(Date.now() + 1000));
    assert.equal((await prisma.surveyWave.findUniqueOrThrow({ where: { id: wave.id } })).status, "OPEN");

    await prisma.surveyWave.update({ where: { id: wave.id }, data: { opensAt: new Date(Date.now() + DAY) } });
    assert.equal((await notifyOpenWaveStudents({ waveId: wave.id, notifyAgain: true })).notifiedCount, 0);
  });

  await t.test("ผลเสี่ยงสูงหยุดเตือนเฉพาะเมื่อมีการติดตามเรื่องนั้นจริง ทั้งคิวและงานเตือนตรงกัน", async () => {
    const sourceId = randomUUID();
    await prisma.alert.create({ data: {
      recipientUserId: teacher.id, studentId: student.id, type: "HIGH_RISK_SCREENING", title: "Synthetic", message: "Synthetic",
      sourceType: "SurveyResponse", sourceId, createdAt: now, dueAt: now,
    } });
    const before = new Date(+now - DAY);
    const after = new Date(+now + 1000);
    const base = { studentId: student.id, advisorId: teacher.id, reason: "Synthetic", createdAt: after };
    const cases: [string, Omit<Prisma.CaseReferralUncheckedCreateInput, "studentId" | "reason">, boolean][] = [
      ["old welfare", { target: "STUDENT_DEVELOPMENT", status: "ACCEPTED", acceptedByUserId: staff.id, createdAt: before }, false],
      ["new welfare", { target: "STUDENT_DEVELOPMENT" }, false],
      ["linked welfare", { target: "STUDENT_DEVELOPMENT", sourceType: "SurveyResponse", sourceId }, true],
      ["held by specialist, nothing since", { target: "COUNSELING_CENTER", status: "ACCEPTED", createdAt: before }, false],
      ["held by specialist, recorded since", { target: "COUNSELING_CENTER", status: "ACCEPTED", createdAt: before, specializedCareRecords: { create: {
        studentId: student.id, mentalHealthUserId: specialist.id, sessionDate: after, summary: "Synthetic", interventionPlan: "Synthetic", createdAt: after,
      } } }, true],
      ["held by specialist, will meet", { target: "COUNSELING_CENTER", status: "ACCEPTED", createdAt: before, mentalHealthAppointments: { create: {
        studentId: student.id, mentalHealthUserId: specialist.id, location: "Synthetic", scheduledAt: after,
      } } }, true],
      ["held by specialist, did not come", { target: "COUNSELING_CENTER", status: "ACCEPTED", createdAt: before, mentalHealthAppointments: { create: {
        studentId: student.id, mentalHealthUserId: specialist.id, location: "Synthetic", scheduledAt: after, status: "NO_SHOW",
      } } }, false],
      ["old waiting", { target: "COUNSELING_CENTER", createdAt: before }, false],
      ["new waiting", { target: "COUNSELING_CENTER" }, true],
      ["own request", { target: "COUNSELING_CENTER", advisorId: null }, false],
      ["old style own request", { target: "COUNSELING_CENTER", sourceType: "StudentCounselingRequest" }, false],
      ["closed after care", { target: "COUNSELING_CENTER", status: "CLOSED", acceptedByUserId: specialist.id }, true],
      ["closed untouched", { target: "COUNSELING_CENTER", status: "CLOSED" }, false],
    ];
    for (const [name, data, followed] of cases) {
      const referral = await prisma.caseReferral.create({ data: { ...base, ...data } });
      const due = (await dueScreenings(new Date(+now + 1), 1)).some((row) => row.sourceId === sourceId);
      const states = await loadScreeningFollowUps([{ id: sourceId, studentId: student.id, submittedAt: now }], "synthetic", "SurveyResponse");
      assert.equal(due, !followed, `${name}: reminder`);
      assert.equal(states.get(sourceId), followed ? "FOLLOWED_UP" : "WAITING", `${name}: queue`);
      await prisma.caseReferral.delete({ where: { id: referral.id } });
    }
  });

  await t.test("ผู้เชี่ยวชาญปฏิเสธครบแล้วเคสยังเปิด แจ้งผู้เกี่ยวข้อง และคนเดิมกลับมารับได้", async () => {
    const others = await prisma.user.findMany({ where: { role: "MENTAL_HEALTH", isActive: true, id: { not: specialist.id } }, select: { id: true } });
    for (const direct of [false, true]) {
      const referral = await prisma.caseReferral.create({ data: {
        studentId: student.id, target: "COUNSELING_CENTER", reason: "Synthetic secret", isUrgent: true,
        ...(direct ? { requestedSpecialistId: specialist.id } : { advisorId: teacher.id }),
        declines: { create: others.map(({ id }) => ({ userId: id })) },
      } });
      const path = `/api/mental-health/referrals/${referral.id}/status`;
      const response = await request(path, specialistCookie, "PATCH", { status: "CLOSED" });
      assert.equal(response.status, 200, await response.clone().text());
      assert.equal((await response.json()).returnedToQueue, true);
      const saved = await prisma.caseReferral.findUniqueOrThrow({ where: { id: referral.id }, include: { declines: true } });
      assert.deepEqual([saved.status, saved.declines.length, Boolean(saved.openedToTeamAt)], ["PENDING", 0, direct]);

      const alerts = await prisma.alert.findMany({ where: { sourceType: "CaseReferral", sourceId: referral.id, status: "OPEN" } });
      const told = new Set(alerts.map(({ recipientUserId }) => recipientUserId));
      assert.deepEqual([staff.id, student.id, teacher.id, specialist.id].map((id) => told.has(id)), [true, true, !direct, false]);
      assert.ok(alerts.every(({ title, message }) => !`${title}${message}`.includes("secret")));

      assert.equal((await request(path, specialistCookie, "PATCH", { status: "ACCEPTED" })).status, 200);
      const open = await prisma.alert.count({ where: { sourceId: referral.id, recipientUserId: staff.id, status: "OPEN" } });
      assert.equal(open, 0);
      await prisma.caseReferral.delete({ where: { id: referral.id } });
    }
  });
});
