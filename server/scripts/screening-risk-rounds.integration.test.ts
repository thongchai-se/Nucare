import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { RiskLevel, Role, SurveyStatus, SurveyWaveStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

const DAY_MS = 86_400_000;

test("ระดับความเสี่ยงล่าสุดตรงกันทุกบทบาท ไม่หายเมื่อปิดรอบ เปิดรอบใหม่ หรือเปิดแบบสอบถามที่ไม่มีคะแนน", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.EXECUTIVE_DETAILS_ENABLED = "true";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { HEALTH_DATA_CONSENT_VERSION } = await import("../src/lib/health-data-consent");
  const server = app.listen(0, "127.0.0.1");
  const userIds: string[] = [];
  const surveyIds: string[] = [];
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      await prisma.$transaction(async (tx) => {
        await tx.surveyResponse.deleteMany({ where: { surveyId: { in: surveyIds } } });
        await tx.surveyWave.deleteMany({ where: { surveyId: { in: surveyIds } } });
        await tx.surveyVersion.deleteMany({ where: { surveyId: { in: surveyIds } } });
        await tx.survey.deleteMany({ where: { id: { in: surveyIds } } });
        await tx.healthDataConsent.deleteMany({ where: { studentId: { in: userIds } } });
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
  const origin = `http://127.0.0.1:${address.port}`;

  const fixtureKey = randomUUID();
  const password = `Fixture-${randomUUID()}`;
  const hash = await bcrypt.hash(password, 4);
  const createUser = async (label: string, role: Role) => {
    const user = await prisma.user.create({
      data: { role, email: `${randomUUID()}@test.invalid`, password: hash, name: `${fixtureKey} ${label}` },
    });
    userIds.push(user.id);
    return user;
  };
  const login = async (email: string) => {
    const response = await fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: email, password: await fixturePassword(email, password) }),
    });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  };
  const read = async (path: string, cookie: string) => {
    const response = await fetch(`${origin}${path}`, { headers: { cookie } });
    assert.equal(response.status, 200, path);
    return response.json();
  };

  const [advisor, development, executive, admin] = await Promise.all([
    createUser("advisor", Role.ADVISOR),
    createUser("development", Role.STUDENT_DEVELOPMENT),
    createUser("executive", Role.EXECUTIVE),
    createUser("admin", Role.ADMIN),
  ]);
  const [kept, improved, never] = await Promise.all([
    createUser("kept", Role.STUDENT),
    createUser("improved", Role.STUDENT),
    createUser("never", Role.STUDENT),
  ]);
  await prisma.studentAdvisorAssignment.createMany({
    data: [kept, improved, never].map(({ id }) => ({ studentId: id, advisorId: advisor.id })),
  });
  const advisorCookie = await login(advisor.email);
  const developmentCookie = await login(development.email);
  const executiveCookie = await login(executive.email);
  const adminCookie = await login(admin.email);

  /** ระดับความเสี่ยงของนักศึกษาตัวอย่างตามที่แต่ละบทบาทเห็นในรายชื่อ */
  const levelsByRole = async () => {
    const [advisees, careStudents, roster] = await Promise.all([
      read("/api/advisor/students", advisorCookie),
      read(`/api/student-development/care-students?search=${fixtureKey}`, developmentCookie),
      read(`/api/executive/students?search=${fixtureKey}`, executiveCookie),
    ]);
    const collect = (rows: { id: string }[], level: (row: never) => string) =>
      [kept, improved, never].map(({ id }) => level(rows.find((row) => row.id === id) as never));
    return {
      advisor: collect(advisees.students, (row: { riskLevel: string }) => row.riskLevel),
      development: collect(careStudents.students, (row: { screening: { level: string } | null }) => row.screening?.level ?? "none"),
      executive: collect(roster.students, (row: { riskLevel: string }) => row.riskLevel),
    };
  };
  const everyRole = (levels: string[]) => ({ advisor: levels, development: levels, executive: levels });

  /** จำนวนเสี่ยงสูงบนการ์ดสรุปของผู้บริหาร แอดมิน และงานพัฒนานักศึกษา */
  const highRiskTotals = async () => {
    const [dashboard, reports, home] = await Promise.all([
      read("/api/executive/dashboard", executiveCookie),
      read("/api/admin/reports/summary", adminCookie),
      read("/api/student-development/dashboard", developmentCookie),
    ]);
    return {
      executive: dashboard.overall.riskCounts.HIGH as number,
      admin: reports.overall.riskCounts.HIGH as number,
      development: home.screeningStats.highRiskCount as number,
      trends: dashboard.overall.trends as { month: string; screened: number; highRisk: number }[],
      openRounds: (home.screeningMeta.openWaves as { label: string }[]).map(({ label }) => label),
    };
  };

  const now = Date.now();
  const firstRoundAt = new Date(now - 40 * DAY_MS);
  const firstRoundMonth = `${firstRoundAt.getFullYear()}-${String(firstRoundAt.getMonth() + 1).padStart(2, "0")}`;
  const inFirstRoundMonth = ({ trends }: Awaited<ReturnType<typeof highRiskTotals>>) =>
    trends.find(({ month }) => month === firstRoundMonth);
  const before = await highRiskTotals();

  const screening = await prisma.survey.create({ data: { title: "GHQ-28 Fixture", status: SurveyStatus.PUBLISHED } });
  surveyIds.push(screening.id);
  const firstRound = await prisma.surveyWave.create({ data: {
    surveyId: screening.id, label: "รอบแรก", status: SurveyWaveStatus.CLOSED, opensAt: firstRoundAt, closesAt: new Date(now - 30 * DAY_MS),
  } });
  await prisma.surveyResponse.createMany({ data: [kept, improved].map(({ id }) => ({
    surveyId: screening.id, waveId: firstRound.id, studentId: id, instrument: "GHQ-28",
    totalScore: 60, maxScore: 84, riskLevel: RiskLevel.HIGH, scoredAt: firstRoundAt, submittedAt: firstRoundAt,
  })) });

  await t.test("ปิดรอบแล้วยังเห็นผลของรอบนั้น", async () => {
    assert.deepEqual(await levelsByRole(), everyRole(["high", "high", "none"]));
    const totals = await highRiskTotals();
    assert.equal(totals.executive - before.executive, 2);
    assert.equal(totals.admin - before.admin, 2);
    assert.equal(totals.development - before.development, 2);
  });

  const secondRoundAt = new Date(now - 3_600_000);
  const secondRound = await prisma.surveyWave.create({ data: {
    surveyId: screening.id, label: "รอบสอง", status: SurveyWaveStatus.OPEN, opensAt: secondRoundAt, closesAt: new Date(now + 7 * DAY_MS),
  } });
  await prisma.survey.update({ where: { id: screening.id }, data: { isActive: true, startsAt: secondRoundAt } });
  await prisma.surveyResponse.create({ data: {
    surveyId: screening.id, waveId: secondRound.id, studentId: improved.id, instrument: "GHQ-28",
    totalScore: 4, maxScore: 84, riskLevel: RiskLevel.NORMAL, scoredAt: new Date(now),
  } });

  await t.test("เปิดรอบใหม่แล้วคนที่ยังไม่ทำยังเป็นเสี่ยงสูง ส่วนคนที่ทำแล้วใช้ผลใหม่", async () => {
    assert.deepEqual(await levelsByRole(), everyRole(["high", "normal", "none"]));
    const totals = await highRiskTotals();
    assert.equal(totals.executive - before.executive, 1);
    assert.equal(totals.admin - before.admin, 1);
    assert.equal(totals.development - before.development, 1);
    assert.deepEqual(totals.openRounds, ["รอบสอง"]);
    // กราฟย้อนหลังนับผลเดิมในเดือนที่ทำ แม้คนเดิมทำรอบใหม่แล้ว
    assert.equal(inFirstRoundMonth(totals)!.highRisk - inFirstRoundMonth(before)!.highRisk, 2);
    assert.equal(inFirstRoundMonth(totals)!.screened - inFirstRoundMonth(before)!.screened, 2);
  });

  const questionnaireAt = new Date(now - 60_000);
  const questionnaire = await prisma.survey.create({ data: {
    title: "แบบสอบถามความพึงพอใจ Fixture", status: SurveyStatus.PUBLISHED, isActive: true, startsAt: questionnaireAt,
  } });
  surveyIds.push(questionnaire.id);
  const questionnaireRound = await prisma.surveyWave.create({ data: {
    surveyId: questionnaire.id, label: "ความพึงพอใจ", status: SurveyWaveStatus.OPEN, opensAt: questionnaireAt,
  } });
  await prisma.surveyResponse.createMany({ data: [kept, improved, never].map(({ id }) => ({
    surveyId: questionnaire.id, waveId: questionnaireRound.id, studentId: id, scoredAt: new Date(now), submittedAt: new Date(now + 1_000),
  })) });

  await t.test("แบบสอบถามที่ไม่มีคะแนนไม่ทับผลคัดกรองและไม่ทำให้ใครกลายเป็นปกติ", async () => {
    assert.deepEqual(await levelsByRole(), everyRole(["high", "normal", "none"]));
    const totals = await highRiskTotals();
    assert.equal(totals.executive - before.executive, 1);
    assert.equal(totals.admin - before.admin, 1);
    assert.equal(totals.development - before.development, 1);
    assert.deepEqual(totals.openRounds, ["รอบสอง", "ความพึงพอใจ"]);
  });

  await t.test("เปิดสองแบบพร้อมกัน ยอดค้าง รายชื่อ และการเตือนแยกตามแบบ", async () => {
    await prisma.surveyAssignment.createMany({ data: [
      { waveId: secondRound.id, studentId: kept.id },
      { waveId: secondRound.id, studentId: improved.id, completedAt: new Date(now) },
      ...[kept, improved, never].map(({ id }) => ({ waveId: questionnaireRound.id, studentId: id })),
    ] });
    const { screeningMeta, pendingStudents } = await read("/api/student-development/dashboard", developmentCookie);
    assert.deepEqual(screeningMeta.openWaves.map((round: { id: string; surveyTitle: string; totalTarget: number; pending: number }) =>
      [round.id, round.surveyTitle, round.totalTarget, round.pending]), [
      [secondRound.id, "GHQ-28 Fixture", 2, 1],
      [questionnaireRound.id, "แบบสอบถามความพึงพอใจ Fixture", 3, 3],
    ]);
    const waiting = (id: string) => pendingStudents.find((student: { id: string }) => student.id === id).pendingWaveIds;
    assert.deepEqual([waiting(kept.id), waiting(never.id)], [[secondRound.id, questionnaireRound.id], [questionnaireRound.id]]);

    const remind = (body: object) => fetch(`${origin}/api/student-development/screening-reminders`, {
      method: "POST",
      headers: { cookie: developmentCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Fixture reminder", ...body }),
    });
    const sent = await remind({ waveId: secondRound.id });
    assert.equal(sent.status, 201);
    assert.equal((await sent.json()).sentCount, 1);
    const reminded = await prisma.alert.findMany({ where: { sourceType: "StudentDevelopmentReminder", recipientUserId: { in: userIds } } });
    assert.deepEqual(reminded.map(({ recipientUserId }) => recipientUserId), [kept.id]);
    assert.ok(!reminded[0].title.includes("สุขภาพจิต"));
    assert.equal((await remind({ waveId: firstRound.id })).status, 404);
    assert.equal((await remind({ waveId: secondRound.id, studentUserIds: [never.id] })).status, 400);
    // คนที่ทำเสร็จหลังเปิดหน้ารายชื่อถูกข้าม คนอื่นยังได้รับ
    const partial = await remind({ waveId: secondRound.id, studentUserIds: [never.id, kept.id] });
    assert.equal(partial.status, 201);
    assert.equal((await partial.json()).sentCount, 1);
    const manyIds = [kept.id, ...Array.from({ length: 600 }, (_, index) => `missing-${index}`)];
    assert.equal((await remind({ studentUserIds: manyIds })).status, 201);
    assert.equal(await prisma.alert.count({ where: { sourceType: "StudentDevelopmentReminder", recipientUserId: never.id } }), 0);
  });

  /** ผลที่อาจารย์เห็นในคิวทบทวนของแบบสอบถามที่ระบุ */
  const queuedFrom = async (surveyId: string) => {
    const [{ items }, responses] = await Promise.all([
      read("/api/advisor/screening-reviews", advisorCookie),
      prisma.surveyResponse.findMany({ where: { surveyId }, select: { id: true } }),
    ]);
    return items.filter(({ responseId }: { responseId: string }) => responses.some(({ id }) => id === responseId)).length;
  };

  await t.test("แบบสอบถามที่คณะสร้างเองมีคะแนนได้ แต่ไม่เปลี่ยนระดับและไม่แจ้งเตือนเมื่อยังไม่มีเกณฑ์", async () => {
    await prisma.healthDataConsent.createMany({
      data: [kept, improved, never].map(({ id }) => ({ studentId: id, version: HEALTH_DATA_CONSENT_VERSION, granted: true })),
    });
    const custom = await prisma.survey.create({
      data: {
        title: "แบบสอบถามที่คณะสร้างเอง Fixture", status: SurveyStatus.PUBLISHED, isActive: true, startsAt: questionnaireAt,
        createdById: development.id, audienceType: "ALL_STUDENTS",
        questions: { create: [{ prompt: "คะแนนเต็ม", type: "SINGLE_CHOICE", order: 1, options: [0, 5].map((score) => ({ label: String(score), value: `choice_${score}`, score })) }] },
        waves: { create: { label: "คณะสร้างเอง", status: SurveyWaveStatus.OPEN, opensAt: questionnaireAt } },
      },
      include: { questions: true, waves: true },
    });
    surveyIds.push(custom.id);
    for (const student of [kept, improved, never]) {
      const response = await fetch(`${origin}/api/student/surveys/${custom.id}/responses`, {
        method: "POST",
        headers: { cookie: await login(student.email!), "Content-Type": "application/json" },
        body: JSON.stringify({ waveId: custom.waves[0].id, answers: [{ questionId: custom.questions[0].id, value: "choice_5" }] }),
      });
      assert.equal(response.status, 201, await response.clone().text());
    }
    const stored = await prisma.surveyResponse.findMany({ where: { surveyId: custom.id } });
    assert.deepEqual(stored.map(({ totalScore, maxScore, riskLevel }) => [totalScore, maxScore, riskLevel]), Array(3).fill([5, 5, "NORMAL"]));
    assert.equal(await prisma.alert.count({ where: { sourceId: { in: stored.map(({ id }) => id) } } }), 0);
    assert.equal(await queuedFrom(custom.id), 0);
    assert.deepEqual(await levelsByRole(), everyRole(["high", "normal", "none"]));
    assert.equal((await highRiskTotals()).executive - before.executive, 1);
  });

  const create = async (title: string) => {
    const { id, waves } = await prisma.survey.create({
      data: { title, status: SurveyStatus.PUBLISHED, waves: { create: { label: title, status: SurveyWaveStatus.CLOSED, opensAt: questionnaireAt } } },
      include: { waves: true },
    });
    surveyIds.push(id);
    return { surveyId: id, waveId: waves[0].id };
  };
  const answer = (round: Awaited<ReturnType<typeof create>>, studentId: string, minutes: number, data: object) => {
    const at = new Date(now + minutes * 60_000);
    return prisma.surveyResponse.create({ data: { ...round, studentId, totalScore: 5, maxScore: 5, scoredAt: at, submittedAt: at, ...data } });
  };

  await t.test("ผลเดิมที่เคยถูกจัดระดับโดยไม่มีเกณฑ์ไม่นับอีก ส่วนผลที่มีเกณฑ์และ GHQ-28 เดิมยังนับ", async () => {
    const legacy = await create("แบบสอบถามเดิม Fixture");
    await answer(legacy, improved.id, 1, { riskLevel: RiskLevel.HIGH });
    await answer(legacy, never.id, 1, { riskLevel: RiskLevel.HIGH, instrument: "CUSTOM", scoringSnapshot: { instrumentCode: null, resultLabel: null } });
    assert.deepEqual(await levelsByRole(), everyRole(["high", "normal", "none"]));
    assert.equal(await queuedFrom(legacy.surveyId), 0);

    const withCriteria = await create("แบบสอบถามที่มีเกณฑ์ Fixture");
    await answer(withCriteria, improved.id, 2, { riskLevel: RiskLevel.MEDIUM, scoringSnapshot: { riskAssessed: true } });
    await answer(withCriteria, never.id, 2, { riskLevel: RiskLevel.HIGH, scoringSnapshot: { resultLabel: "ควรติดตาม" } });
    const oldGhq = await create("แบบทดสอบสุขภาพทั่วไป Fixture");
    await answer(oldGhq, kept.id, 2, { riskLevel: RiskLevel.NORMAL, maxScore: 84 });
    assert.deepEqual(await levelsByRole(), everyRole(["normal", "medium", "high"]));
    assert.equal(await queuedFrom(withCriteria.surveyId), 2);
  });

  await t.test("ผู้บริหารกรองคนที่มีคำตอบต้องติดต่อโดยเร็วได้ จนกว่าจะมีผลใหม่ที่ไม่ด่วน", async () => {
    const contactFirst = () => read(`/api/executive/students?search=${fixtureKey}&risk=crisis`, executiveCookie);
    assert.equal((await contactFirst()).total, 0);

    await answer(await create("ผลที่มีคำตอบด่วน Fixture"), never.id, 3, { riskLevel: RiskLevel.HIGH, scoringSnapshot: { riskAssessed: true, urgent: true } });
    const { counts, students } = await contactFirst();
    assert.equal(counts.crisis, 1);
    assert.deepEqual(students.map(({ id, needsContact }: { id: string; needsContact: boolean }) => [id, needsContact]), [[never.id, true]]);
    const { student, assessments } = await read(`/api/executive/students/${never.id}`, executiveCookie);
    assert.equal(student.needsContact, true);
    assert.deepEqual(assessments.slice(0, 2).map(({ urgent }: { urgent: boolean }) => urgent), [true, false]);

    await answer(await create("ผลรอบถัดไป Fixture"), never.id, 4, { riskLevel: RiskLevel.NORMAL, scoringSnapshot: { riskAssessed: true } });
    assert.equal((await contactFirst()).total, 0);
  });
});
