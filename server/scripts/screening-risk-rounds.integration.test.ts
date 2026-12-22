import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { RiskLevel, Role, SurveyStatus, SurveyWaveStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import { validateTestDatabaseEnvironment } from "./test-database-env";

const DAY_MS = 86_400_000;

test("ระดับความเสี่ยงล่าสุดตรงกันทุกบทบาท ไม่หายเมื่อปิดรอบ เปิดรอบใหม่ หรือเปิดแบบสอบถามที่ไม่มีคะแนน", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.ENABLE_DEFAULT_USER_SEED = "false";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.EXECUTIVE_DETAILS_ENABLED = "true";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const server = app.listen(0, "127.0.0.1");
  const userIds: string[] = [];
  const surveyIds: string[] = [];
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      await prisma.$transaction(async (tx) => {
        await tx.survey.deleteMany({ where: { id: { in: surveyIds } } });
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
      body: JSON.stringify({ identifier: email, password }),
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
      openWaveLabel: home.screeningMeta.openWaveLabel as string | null,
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
    assert.equal(totals.openWaveLabel, "รอบสอง");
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
    // เปิดพร้อมกันสองรอบต้องบอกครบ เพราะยอดค้างนับรวมทั้งสองรอบ
    assert.equal(totals.openWaveLabel, "รอบสอง และ ความพึงพอใจ");
  });
});
