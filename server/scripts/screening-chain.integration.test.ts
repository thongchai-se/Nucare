import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { AlertType, RiskLevel, Role, SurveyInstrumentCode, SurveyStatus, SurveyWaveStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

const DAY_MS = 86_400_000;
type Item = { id: string; waveId: string; title: string; questions: { id: string; options: { value: string }[]; isRequired: boolean }[] };

test("GHQ-28 ถึงเกณฑ์แล้วทำ ST-5, 2Q, 9Q, 8Q ต่อได้จนจบ กลุ่มและการแจ้งเตือนตรงกับผลที่สูงสุด", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  Object.assign(process.env, {
    NODE_ENV: "test", AUTH_COOKIE_SECURE: "false",
    JWT_ACCESS_SECRET: randomUUID(), JWT_REFRESH_SECRET: randomUUID(),
  });
  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { HEALTH_DATA_CONSENT_VERSION } = await import("../src/lib/health-data-consent");
  const { ensureFollowUpSurveys } = await import("../src/seed/follow-up-surveys");
  const { ghq28Questions } = await import("../src/seed/ghq28-survey");
  const { getLatestSurveyResultsForStudents } = await import("../src/lib/survey-results");
  const server = app.listen(0, "127.0.0.1");
  const userIds: string[] = [];
  const surveyIds: string[] = [];
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      await prisma.alert.deleteMany({ where: { OR: [{ studentId: { in: userIds } }, { recipientUserId: { in: userIds } }] } });
      await prisma.surveyResponse.deleteMany({ where: { OR: [{ surveyId: { in: surveyIds } }, { studentId: { in: userIds } }] } });
      await prisma.surveyWave.deleteMany({ where: { OR: [{ surveyId: { in: surveyIds } }, { kind: "FOLLOW_UP", responses: { none: {} } }] } });
      await prisma.surveyVersion.deleteMany({ where: { surveyId: { in: surveyIds } } });
      await prisma.survey.deleteMany({ where: { id: { in: surveyIds } } });
      await prisma.healthDataConsent.deleteMany({ where: { studentId: { in: userIds } } });
      await prisma.studentAdvisorAssignment.deleteMany({ where: { studentId: { in: userIds } } });
      await prisma.auditLog.deleteMany({ where: { actorUserId: { in: userIds } } });
      await prisma.trafficLog.deleteMany({ where: { actorUserId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await prisma.$disconnect();
    }
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const password = `Fixture-${randomUUID()}`;
  const hash = await bcrypt.hash(password, 4);
  const createUser = async (role: Role) => {
    const user = await prisma.user.create({ data: { role, email: `${randomUUID()}@test.invalid`, password: hash, name: `chain ${role}` } });
    userIds.push(user.id);
    return user;
  };
  const session = async (email: string, method = "POST") => {
    const login = await fetch(`${origin}/api/auth/login`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: email, password: await fixturePassword(email, password) }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
    return async (path: string, body?: unknown) => {
      const response = await fetch(`${origin}${path}`, {
        method: body ? method : "GET", headers: { cookie, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, data: await response.json() };
    };
  };

  const installed = await ensureFollowUpSurveys(prisma);
  assert.deepEqual(await ensureFollowUpSurveys(prisma), [], "รันซ้ำไม่สร้างแบบซ้ำ");
  const followUps = await prisma.survey.findMany({ where: { instrumentCode: { in: ["ST5", "Q2", "Q9", "Q8"] } }, select: { id: true, instrumentCode: true } });
  assert.equal(followUps.length, 4);
  if (installed.length) surveyIds.push(...followUps.filter(({ instrumentCode }) => installed.includes(instrumentCode)).map(({ id }) => id));

  const [advisor, student, other] = [await createUser(Role.ADVISOR), await createUser(Role.STUDENT), await createUser(Role.STUDENT)];
  await prisma.studentAdvisorAssignment.create({ data: { studentId: student.id, advisorId: advisor.id } });
  await prisma.healthDataConsent.createMany({
    data: [student, other].map(({ id }) => ({ studentId: id, granted: true, version: HEALTH_DATA_CONSENT_VERSION })),
  });
  const ghq = await prisma.survey.create({
    data: {
      title: "Thai GHQ-28", instrumentCode: SurveyInstrumentCode.GHQ28, status: SurveyStatus.PUBLISHED, isActive: true,
      createdAt: new Date(0),
      questions: { create: ghq28Questions.map(({ options, ...question }) => ({ ...question, ...(options ? { options } : {}) })) },
      waves: { create: { label: "รอบทั้งคณะ", status: SurveyWaveStatus.OPEN, opensAt: new Date(Date.now() - DAY_MS) } },
    },
    include: { waves: true },
  });
  surveyIds.push(ghq.id);
  const { addDefaultSurveyLinks } = await import("../src/lib/survey-links");
  await addDefaultSurveyLinks(prisma, [ghq.id]);

  const [asStudent, asOther] = [await session(student.email), await session(other.email)];
  const list = async (call: typeof asStudent) => (await call("/api/student/surveys/start")).data as {
    surveys: (Item & { availableFrom: string | null })[]; hasSubmitted: boolean; selfAssessments: { instrument: string; availableFrom: string | null }[];
  };
  const submit = async (call: typeof asStudent, item: Item, pick: (index: number) => number) => call(`/api/student/surveys/${item.id}/responses`, {
    waveId: item.waveId,
    answers: item.questions.filter(({ options }) => options.length).map((question, index) => ({ questionId: question.id, value: question.options[pick(index)].value })),
  });
  const find = (surveys: Item[], text: string) => {
    const item = surveys.find(({ title }) => title.includes(text));
    assert.ok(item, `ต้องมี ${text} ในรายการ`);
    return item;
  };
  const group = async () => (await getLatestSurveyResultsForStudents([student.id])).get(student.id);

  await t.test("ต่ำกว่า 6 ไม่ต้องทำต่อ", async () => {
    const item = find((await list(asOther)).surveys, "GHQ-28");
    const result = await submit(asOther, item, (index) => (index < 5 ? 2 : 0));
    assert.equal(result.status, 201);
    assert.equal(result.data.nextAssessment, null);
  });

  await t.test("GHQ-28 ได้ 6 พาไป ST-5 แล้ว 2Q", async () => {
    const result = await submit(asStudent, find((await list(asStudent)).surveys, "GHQ-28"), (index) => (index < 6 ? 2 : 0));
    assert.equal(result.status, 201);
    assert.match(result.data.nextAssessment.title, /ST-5/);
    assert.equal(result.data.nextAssessment.remaining, 2);
    const { surveys } = await list(asStudent);
    assert.deepEqual(surveys.map(({ title }) => title.match(/ST-5|2Q/)?.[0]), ["ST-5", "2Q"]);
    assert.equal((await submit(asOther, find(surveys, "ST-5"), () => 0)).status, 404, "คนที่ไม่ได้รับมอบทำรอบรายบุคคลไม่ได้");
  });

  await t.test("ST-5 ต่ำไม่ลดกลุ่ม และ 2Q พบอาการพาไป 9Q", async () => {
    const low = await submit(asStudent, find((await list(asStudent)).surveys, "ST-5"), () => 0);
    assert.equal(low.status, 201);
    assert.equal(low.data.response.distressLabel, "เครียดน้อย");
    assert.equal((await group())?.riskLevel, RiskLevel.MEDIUM);
    const positive = await submit(asStudent, find((await list(asStudent)).surveys, "2Q"), () => 1);
    assert.match(positive.data.nextAssessment.title, /9Q/);
  });

  await t.test("9Q มากกว่า 7 พาไป 8Q และผลสูงขึ้นแจ้งอาจารย์เพิ่มครั้งเดียว", async () => {
    const result = await submit(asStudent, find((await list(asStudent)).surveys, "9Q"), (index) => (index < 7 ? 2 : 0));
    assert.equal(result.data.response.totalScore, 14);
    assert.match(result.data.nextAssessment.title, /8Q/);
    assert.equal((await group())?.instrument, "9Q");
    const alerts = await prisma.alert.findMany({ where: { recipientUserId: advisor.id }, orderBy: { createdAt: "asc" }, select: { type: true } });
    assert.deepEqual(alerts.map(({ type }) => type), [AlertType.ADVISOR_FOLLOW_UP, AlertType.HIGH_RISK_SCREENING]);
  });

  await t.test("8Q ระดับปานกลางขึ้นไปแจ้งด่วน และนักศึกษาไม่เห็นคะแนน", async () => {
    const result = await submit(asStudent, find((await list(asStudent)).surveys, "8Q"), (index) => (index === 2 ? 2 : 0));
    assert.equal(result.status, 201);
    assert.equal(result.data.response.totalScore, null);
    assert.equal(result.data.supportRecommended, true);
    assert.equal(result.data.nextAssessment, null);
    const latest = await prisma.alert.findFirstOrThrow({ where: { recipientUserId: advisor.id }, orderBy: { createdAt: "desc" } });
    assert.equal(latest.title, "ติดต่อนักศึกษาโดยเร็ว");
    const history = (await asStudent("/api/student/surveys/results")).data.results as { surveyTitle: string; totalScore: number | null }[];
    assert.equal(history.length, 5);
    assert.equal(history.find(({ surveyTitle }) => surveyTitle.includes("8Q"))?.totalScore, null);
  });

  await t.test("เริ่มเองซ้ำได้เมื่อพ้นหนึ่งสัปดาห์เท่านั้น", async () => {
    const before = await list(asStudent);
    assert.equal(before.hasSubmitted, true);
    assert.deepEqual(before.selfAssessments.map(({ instrument }) => instrument), ["GHQ28", "ST5", "Q2"]);
    assert.ok(before.selfAssessments.every(({ availableFrom }) => availableFrom));
    assert.equal((await asStudent("/api/student/surveys/self-start", { instrument: "GHQ28" })).status, 409);
    assert.equal((await asStudent("/api/student/surveys/self-start", { instrument: "Q8" })).status, 400, "8Q เริ่มเองไม่ได้");
    await prisma.surveyResponse.updateMany({ where: { studentId: student.id }, data: { submittedAt: new Date(Date.now() - 8 * DAY_MS) } });
    const started = await asStudent("/api/student/surveys/self-start", { instrument: "GHQ28" });
    assert.equal(started.status, 201);
    assert.equal((await asStudent("/api/student/surveys/self-start", { instrument: "GHQ28" })).data.waveId, started.data.waveId, "กดซ้ำได้รอบเดิม");
    const again = await submit(asStudent, find((await list(asStudent)).surveys, "GHQ-28"), () => 0);
    assert.equal(again.status, 201);
    assert.equal(again.data.nextAssessment, null);
    const wave = await prisma.surveyWave.findUniqueOrThrow({ where: { id: ghq.waves[0].id } });
    assert.equal(wave.status, SurveyWaveStatus.OPEN, "รอบทั้งคณะต้องไม่ถูกปิด");
  });

  await t.test("รอบตามกลุ่มส่ง GHQ-28 เมื่อครบกำหนดและไม่ส่งซ้ำ เฉพาะงานพัฒนานักศึกษาที่ตั้งได้", async () => {
    const staff = await createUser(Role.STUDENT_DEVELOPMENT);
    const [asStaff, asAdvisor] = [await session(staff.email, "PUT"), await session(advisor.email, "PUT")];
    const path = "/api/student-development/group-protocol";
    const days = { NORMAL: 180, MEDIUM: 30, HIGH: 30 };
    const before = await prisma.siteSettings.findUnique({ where: { id: "default" } });
    t.after(() => prisma.siteSettings.updateMany({
      where: { id: "default" },
      data: {
        groupRoundsEnabled: before?.groupRoundsEnabled ?? false, updatedByUserId: before?.updatedByUserId ?? null,
        groupRoundNormalDays: 180, groupRoundMediumDays: 30, groupRoundHighDays: 30,
      },
    }));
    assert.equal((await asAdvisor(path)).status, 403);
    assert.equal((await asAdvisor(path, { enabled: true, days })).status, 403);
    assert.equal((await asStaff(path, { enabled: true, days: { ...days, NORMAL: 1 } })).status, 400);

    // เหลือเฉพาะ GHQ-28 ครั้งล่าสุดที่ได้กลุ่มปกติ
    await prisma.surveyResponse.deleteMany({ where: { studentId: student.id, submittedAt: { lt: new Date(Date.now() - DAY_MS) } } });
    const backdate = (ago: number) => prisma.surveyResponse.updateMany({
      where: { studentId: student.id, surveyId: ghq.id }, data: { submittedAt: new Date(Date.now() - ago * DAY_MS) },
    });
    const pending = () => prisma.surveyAssignment.count({ where: { studentId: student.id, completedAt: null, wave: { surveyId: ghq.id } } });
    await prisma.surveyWave.updateMany({ where: { surveyId: ghq.id }, data: { status: SurveyWaveStatus.CLOSED } });
    await backdate(100);
    assert.equal((await asStaff(path, { enabled: true, days })).status, 200);
    assert.equal(await pending(), 0, "กลุ่มปกติยังไม่ครบ 180 วัน");
    await backdate(181);
    await asStaff(path, { enabled: true, days });
    await asStaff(path, { enabled: true, days });
    assert.equal(await pending(), 1);

    const referral = await prisma.caseReferral.create({
      data: { studentId: other.id, advisorId: advisor.id, target: "COUNSELING_CENTER", status: "ACCEPTED", reason: "ข้อมูลทดสอบ", acceptedByUserId: staff.id },
    });
    await prisma.surveyResponse.updateMany({ where: { studentId: other.id }, data: { riskLevel: RiskLevel.HIGH } });
    await asStaff(path, { enabled: false, days });
    assert.equal((await prisma.caseReferral.findUniqueOrThrow({ where: { id: referral.id } })).followUpDueAt, null, "ปิดอยู่ต้องไม่ตั้งรอบ");
    await asStaff(path, { enabled: true, days });
    const due = (await prisma.caseReferral.findUniqueOrThrow({ where: { id: referral.id } }));
    assert.equal(due.followUpDays, 7);
    assert.ok(due.followUpDueAt && due.followUpDueAt.getTime() > Date.now() + 5 * DAY_MS);
    await prisma.caseReferral.delete({ where: { id: referral.id } });
  });

  await t.test("เจ้าหน้าที่โยงแบบที่สร้างเอง แก้เงื่อนไข และนักศึกษาได้รับเฉพาะเมื่อเข้าเงื่อนไข", async () => {
    const staff = await createUser(Role.STUDENT_DEVELOPMENT);
    const learner = await createUser(Role.STUDENT);
    await prisma.healthDataConsent.create({ data: { studentId: learner.id, granted: true, version: HEALTH_DATA_CONSENT_VERSION } });
    const makeSurvey = async (title: string, status: SurveyStatus) => {
      const created = await prisma.survey.create({ data: { title, status, questions: { create: [{
        type: "SINGLE_CHOICE", prompt: "นอนหลับดีหรือไม่", order: 1,
        options: [0, 1, 2, 3].map((score) => ({ label: `ตัวเลือก ${score}`, value: `v${score}`, score })),
      }] } } });
      surveyIds.push(created.id);
      return created;
    };
    const sleep = await makeSurvey("แบบสอบถามการนอน", SurveyStatus.PUBLISHED);
    const detail = await makeSurvey("แบบสอบถามการนอนละเอียด", SurveyStatus.DRAFT);
    await prisma.surveyWave.create({ data: { surveyId: sleep.id, label: "รอบแรก", status: SurveyWaveStatus.OPEN, opensAt: new Date(Date.now() - DAY_MS) } });

    const path = "/api/student-development/survey-links";
    const [post, put, remove] = await Promise.all(["POST", "PUT", "DELETE"].map((method) => session(staff.email, method)));
    const rule = { fromSurveyId: sleep.id, toSurveyId: detail.id, condition: "SCORE", minValue: 3, maxValue: null, orUrgent: false };
    assert.equal((await (await session(advisor.email))(path, rule)).status, 403);
    assert.equal((await asStudent(path)).status, 403);
    assert.equal((await post(path, { ...rule, minValue: 4 })).status, 400, "เกินคะแนนเต็ม 3");
    const created = await post(path, rule);
    assert.equal(created.status, 201);
    const link = created.data.links.find((item: { fromSurveyId: string }) => item.fromSurveyId === sleep.id);
    assert.equal((await post(path, { ...rule, fromSurveyId: detail.id, toSurveyId: sleep.id })).status, 409, "ห้ามวนกลับ");
    assert.equal((await prisma.survey.findUniqueOrThrow({ where: { id: detail.id } })).status, SurveyStatus.PUBLISHED);

    const asLearner = await session(learner.email);
    assert.equal((await list(asLearner)).surveys.some(({ id }) => id === detail.id), false, "ยังไม่เข้าเงื่อนไขจึงไม่เห็น");
    assert.equal((await put(`${path}/${link.id}`, { ...rule, minValue: 1, maxValue: 2 })).status, 200);
    const first = await submit(asLearner, find((await list(asLearner)).surveys, "แบบสอบถามการนอน"), () => 2);
    assert.equal(first.status, 201);
    assert.equal(first.data.nextAssessment.title, "แบบสอบถามการนอนละเอียด");
    assert.equal((await submit(asLearner, find((await list(asLearner)).surveys, "ละเอียด"), () => 0)).status, 201);

    const outside = await submit(asOther, find((await list(asOther)).surveys, "แบบสอบถามการนอน"), () => 3);
    assert.equal(outside.status, 201);
    assert.equal(outside.data.nextAssessment, null, "เกินช่วง 1 ถึง 2");
    const after = await remove(`${path}/${link.id}`, {});
    assert.equal(after.status, 200);
    assert.equal(after.data.links.some(({ id }: { id: string }) => id === link.id), false);
    assert.equal(await prisma.auditLog.count({ where: { actorUserId: staff.id, action: { startsWith: "admin.survey.link." } } }), 3);
  });
});
