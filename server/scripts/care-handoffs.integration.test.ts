import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

const DAY = 24 * 60 * 60 * 1000;

test("ผลเสี่ยงและเรื่องที่ค้างต้องถึงผู้ดูแลปัจจุบันจนกว่าจะมีคนทำต่อ", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.API_WRITE_RATE_LIMIT_MAX = "200";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { HEALTH_DATA_CONSENT_VERSION } = await import("../src/lib/health-data-consent");
  const { claimScreeningReminder, dueScreenings, handOverScreening, screeningsMissingAdvisor } = await import("../src/lib/high-risk-screening-notify");
  const { listOverdueWork, OVERDUE_WORK_SOURCE, remindOverdueWork } = await import("../src/lib/overdue-work");
  const { createSurveyScreeningAlerts } = await import("../src/lib/screening");
  const server = app.listen(0, "127.0.0.1");
  const ids: string[] = [];
  const surveyIds: string[] = [];
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      const mine = { in: ids };
      const ofSurvey = { surveyId: { in: surveyIds } };
      await prisma.$transaction([
        prisma.surveyWave.deleteMany({ where: ofSurvey }),
        prisma.surveyVersion.deleteMany({ where: ofSurvey }),
        prisma.survey.deleteMany({ where: { id: { in: surveyIds } } }),
        prisma.specializedCareRecord.deleteMany({ where: { studentId: mine } }),
        prisma.mentalHealthAppointment.deleteMany({ where: { studentId: mine } }),
        prisma.consultationRequest.deleteMany({ where: { studentId: mine } }),
        prisma.caseReferral.deleteMany({ where: { studentId: mine } }),
        prisma.careRecord.deleteMany({ where: { studentId: mine } }),
        prisma.alert.deleteMany({ where: { studentId: mine } }),
        prisma.auditLog.deleteMany({ where: { actorUserId: mine } }),
        prisma.trafficLog.deleteMany({ where: { actorUserId: mine } }),
        prisma.studentAdvisorAssignment.deleteMany({ where: { studentId: mine } }),
        prisma.healthDataConsent.deleteMany({ where: { studentId: mine } }),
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

  const key = `handoff-${randomUUID()}`;
  const password = randomUUID();
  const passwordHash = await bcrypt.hash(password, 4);
  const createUser = async (name: string, role: Role) => {
    const user = await prisma.user.create({ data: {
      name: `${key} ${name}`, email: `${randomUUID()}@example.invalid`, password: passwordHash, role,
    } });
    ids.push(user.id);
    return user;
  };
  const createStudent = async (name: string) => {
    const student = await createUser(name, Role.STUDENT);
    await prisma.healthDataConsent.create({ data: { studentId: student.id, version: HEALTH_DATA_CONSENT_VERSION, granted: true } });
    return student;
  };
  const login = async (email: string | null) => {
    const response = await request("/api/auth/login", "", "POST", { identifier: email, password: await fixturePassword(email, password) });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  };
  const staff = await createUser("Staff", Role.STUDENT_DEVELOPMENT);
  const teacher = await createUser("Teacher", Role.ADVISOR);
  const nextTeacher = await createUser("Next teacher", Role.ADVISOR);
  const specialist = await createUser("Specialist", Role.MENTAL_HEALTH);
  const now = new Date();
  const ago = (days: number) => new Date(+now - days * DAY);
  const assign = (studentId: string, advisorId: string) => prisma.studentAdvisorAssignment.create({ data: { studentId, advisorId } });
  const recipients = async (sourceId: string) => (await prisma.alert.findMany({
    where: { sourceId, recipientUserId: { in: ids } }, select: { recipientUserId: true },
  })).map(({ recipientUserId }) => recipientUserId);

  await t.test("ตอบข้อไม่อยากมีชีวิตอยู่แล้วคะแนนรวมต่ำ ยังแจ้งที่ปรึกษาและแนะนำความช่วยเหลือทันที", async () => {
    const student = await createStudent("Low total");
    await assign(student.id, teacher.id);
    const options = [0, 1, 2, 3].map((score) => ({ label: `ตัวเลือก ${score}`, value: `choice_${score}`, score }));
    const survey = await prisma.survey.create({
      data: {
        title: `GHQ-28 ${key}`, instrumentCode: "GHQ28", status: "PUBLISHED", createdById: staff.id, audienceType: "ALL_STUDENTS",
        questions: { create: [
          { prompt: "รู้สึกสบายและมีสุขภาพดี", type: "SINGLE_CHOICE", order: 1, options },
          { prompt: "คิดว่ามีความเป็นไปได้ที่อยากจบชีวิตตัวเอง", type: "SINGLE_CHOICE", order: 2, options },
        ] },
        waves: { create: { label: "Synthetic", status: "OPEN", opensAt: ago(1) } },
      },
      include: { questions: { orderBy: { order: "asc" } }, waves: true },
    });
    surveyIds.push(survey.id);
    const cookie = await login(student.email);
    const submitted = await request(`/api/student/surveys/${survey.id}/responses`, cookie, "POST", {
      waveId: survey.waves[0].id,
      answers: [{ questionId: survey.questions[0].id, value: "choice_0" }, { questionId: survey.questions[1].id, value: "choice_2" }],
    });
    assert.equal(submitted.status, 201, await submitted.clone().text());
    const { supportRecommended, response } = await submitted.json();
    assert.deepEqual([supportRecommended, response.totalScore, response.distressLabel], [true, 2, "ควรขอคำปรึกษาโดยเร็ว"]);
    assert.equal((await prisma.surveyResponse.findUniqueOrThrow({ where: { id: response.id } })).riskLevel, "HIGH");
    assert.deepEqual((await recipients(response.id)).sort(), [teacher.id, staff.id, specialist.id].sort());
    const specialistCookie = await login(specialist.email);
    const urgent = async () => (await (await request("/api/mental-health/dashboard", specialistCookie)).json()).urgentScreenings
      .filter((item: { responseId: string }) => item.responseId === response.id);
    assert.deepEqual((await urgent()).map((item: { hasOpenCase: boolean }) => item.hasOpenCase), [false]);
    assert.ok((await prisma.alert.findMany({ where: { sourceId: response.id } })).every(({ title }) => title === "ติดต่อนักศึกษาโดยเร็ว"));

    const queue = await (await request("/api/advisor/screening-reviews", await login(teacher.email))).json();
    assert.ok(queue.items.some((item: { responseId: string; riskLevel: string; urgent: boolean }) => item.responseId === response.id && item.riskLevel === "high" && item.urgent));

    // ฝ่ายใดติดต่อแล้ว เรื่องออกจากงานด่วนของทุกฝ่าย คนที่ไม่ได้รับแจ้งบันทึกแทนไม่ได้
    const followUp = { contactType: "โทรศัพท์", note: "Synthetic" };
    const path = `/api/mental-health/screening-reviews/${response.id}/follow-up`;
    assert.equal((await request(path, await login(teacher.email), "POST", followUp)).status, 403);
    assert.equal((await request(path, specialistCookie, "POST", { ...followUp, contactType: "ยังติดต่อไม่ได้" })).status, 201);
    assert.equal((await urgent()).length, 1);
    assert.equal((await request(path, specialistCookie, "POST", followUp)).status, 201);
    assert.equal((await urgent()).length, 0);
    assert.equal(await prisma.alert.count({ where: { sourceId: response.id, status: { not: "CLOSED" } } }), 0);
  });

  await t.test("คำขอความช่วยเหลือท้าย GHQ-28 ถึงงานพัฒนานักศึกษาแม้ผลปกติ และอาจารย์ไม่เห็นข้อความ", async () => {
    const student = await createStudent("Asks for help");
    await assign(student.id, teacher.id);
    const options = [0, 1, 2, 3].map((score) => ({ label: `ตัวเลือก ${score}`, value: `choice_${score}`, score }));
    const survey = await prisma.survey.create({
      data: {
        title: `GHQ-28 help ${key}`, instrumentCode: "GHQ28", status: "PUBLISHED", createdById: staff.id, audienceType: "ALL_STUDENTS",
        questions: { create: [
          { prompt: "รู้สึกสบายและมีสุขภาพดี", type: "SINGLE_CHOICE", order: 1, options },
          { prompt: "ต้องการรับความช่วยเหลือเรื่องใด", type: "TEXTAREA", order: 2, isRequired: false, retainAnswer: true },
        ] },
        waves: { create: { label: "Synthetic help", status: "OPEN", opensAt: ago(1) } },
      },
      include: { questions: { orderBy: { order: "asc" } }, waves: true },
    });
    surveyIds.push(survey.id);
    const submitted = await request(`/api/student/surveys/${survey.id}/responses`, await login(student.email), "POST", {
      waveId: survey.waves[0].id, retainedAnswerAudience: "CARE_TEAM",
      answers: [
        { questionId: survey.questions[0].id, value: "choice_1" },
        { questionId: survey.questions[1].id, value: "อยากคุยเรื่องค่าเทอม", retainAnswer: true },
      ],
    });
    assert.equal(submitted.status, 201, await submitted.clone().text());
    const { helpRequested, followUpExpected, response } = await submitted.json();
    assert.deepEqual([helpRequested, followUpExpected], [true, true]);
    assert.equal((await prisma.surveyResponse.findUniqueOrThrow({ where: { id: response.id } })).riskLevel, "NORMAL");
    const alerts = await prisma.alert.findMany({ where: { sourceId: response.id, recipientUserId: { in: ids } } });
    assert.deepEqual(alerts.map(({ recipientUserId }) => recipientUserId), [staff.id]);
    assert.ok(!JSON.stringify(alerts).includes("ค่าเทอม"));

    type Item = { responseId: string; riskLevel: string; helpRequest: string | null };
    const staffCookie = await login(staff.email);
    const find = async (path: string, cookie: string): Promise<Item | undefined> =>
      (await (await request(path, cookie)).json()).items.find((item: Item) => item.responseId === response.id);
    const mine = await find("/api/student-development/screening-reviews", staffCookie);
    assert.deepEqual([mine?.riskLevel, mine?.helpRequest], ["normal", "อยากคุยเรื่องค่าเทอม"]);
    assert.equal(await find("/api/advisor/screening-reviews", await login(teacher.email)), undefined);
    const followed = await request(`/api/student-development/screening-reviews/${response.id}/acknowledge`, staffCookie, "POST");
    assert.equal(followed.status, 200, await followed.clone().text());
  });

  await t.test("ปิดเคสแล้วนัดที่ยังไม่ถึงถูกยกเลิก และอาจารย์เห็นเฉพาะข้อความที่ฝากถึง", async () => {
    const student = await createStudent("Closed case");
    await assign(student.id, teacher.id);
    const referral = await prisma.caseReferral.create({ data: {
      studentId: student.id, advisorId: teacher.id, target: "COUNSELING_CENTER", reason: "Synthetic", status: "ACCEPTED", acceptedByUserId: specialist.id,
    } });
    const appointment = (days: number) => prisma.mentalHealthAppointment.create({ data: {
      studentId: student.id, mentalHealthUserId: specialist.id, referralId: referral.id, scheduledAt: ago(days), location: "ห้องทดสอบ",
    } });
    const [past, next] = [await appointment(2), await appointment(-2)];
    const specialistCookie = await login(specialist.email);
    const path = `/api/mental-health/referrals/${referral.id}/status`;
    assert.equal((await request(path, specialistCookie, "PATCH", { status: "CLOSED" })).status, 400);
    const closed = await request(path, specialistCookie, "PATCH", {
      status: "CLOSED", closedReason: "เหตุผลเฉพาะทีม", advisorMessage: "ดูการเข้าเรียนต่อ",
    });
    assert.equal(closed.status, 200, await closed.clone().text());
    const status = async (id: string) => (await prisma.mentalHealthAppointment.findUniqueOrThrow({ where: { id } })).status;
    assert.deepEqual([await status(past.id), await status(next.id)], ["SCHEDULED", "CANCELLED"]);

    const seen = await (await request("/api/advisor/referrals", await login(teacher.email))).text();
    assert.ok(seen.includes("ดูการเข้าเรียนต่อ"));
    assert.ok(!seen.includes("เหตุผลเฉพาะทีม"));
    const notices = await prisma.alert.findMany({ where: { sourceId: referral.id, recipientUserId: { in: [teacher.id, student.id] } } });
    assert.ok(notices.some((item) => item.recipientUserId === teacher.id && item.message.includes("ดูการเข้าเรียนต่อ")));
    assert.ok(notices.some((item) => item.recipientUserId === student.id && item.message.includes("ถูกยกเลิก")));
    assert.ok(!JSON.stringify(notices).includes("เหตุผลเฉพาะทีม"));
  });

  await t.test("จบการดูแลแล้วนักศึกษากลับเข้างานของที่ปรึกษา เคสโรงพยาบาลนับว่าดูแลอยู่จนกว่าจะยุติ", async () => {
    const student = await createStudent("Hospital handover");
    await assign(student.id, teacher.id);
    // นักศึกษาขอนัดเอง ที่ปรึกษาจึงไม่ใช่ผู้ส่ง
    const referral = await prisma.caseReferral.create({ data: {
      studentId: student.id, target: "COUNSELING_CENTER", reason: "Synthetic secret", studentRequestNote: "Synthetic secret",
      sourceType: "StudentCounselingRequest", status: "ACCEPTED", acceptedByUserId: specialist.id,
    } });
    const [specialistCookie, teacherCookie, staffCookie] = await Promise.all([specialist, teacher, staff].map(({ email }) => login(email)));
    const advisee = async () => {
      const text = await (await request("/api/advisor/students", teacherCookie)).text();
      assert.ok(!text.includes("Synthetic secret"), "ที่ปรึกษาไม่เห็นเหตุผลที่นักศึกษาขอเอง");
      return JSON.parse(text).students.find(({ id }: { id: string }) => id === student.id);
    };
    const asked = (await advisee()).otherActiveReferrals[0];
    assert.deepEqual([asked.status, asked.senderName, asked.canReferAgain], ["ACCEPTED", null, false]);

    const path = `/api/mental-health/referrals/${referral.id}`;
    assert.equal((await request(`${path}/hospital-referral`, specialistCookie, "POST", {})).status, 200);
    const outcome = async (body: object) => (await request(`${path}/hospital-outcome`, specialistCookie, "PATCH", body)).status;
    assert.equal(await outcome({ outcome: "ARRIVED", advisorMessage: "x" }), 400);
    assert.equal(await outcome({ outcome: "ARRIVED" }), 200);
    const inHospital = await advisee();
    assert.deepEqual([inHospital.careHandover, inHospital.otherActiveReferrals[0].status, inHospital.otherActiveReferrals[0].canReferAgain], [null, "ACCEPTED", true]);
    const monitor = async (care: string) => (await (await request(`/api/student-development/care-monitor?care=${care}&scope=all&search=${encodeURIComponent(student.name)}`, staffCookie)).json())
      .cases.map((item: { hospitalCare: boolean }) => item.hospitalCare);
    assert.deepEqual([await monitor("RED"), await monitor("BLUE")], [[true], []]);

    assert.equal(await outcome({ outcome: "STOPPED", note: "บันทึกภายใน", advisorMessage: "ดูการเข้าเรียนต่อ" }), 200);
    const ended = await advisee();
    assert.deepEqual([ended.careHandover.message, ended.otherActiveReferrals.length], ["ดูการเข้าเรียนต่อ", 0]);
    assert.ok(!JSON.stringify(ended).includes("บันทึกภายใน"));
    assert.deepEqual([await monitor("RED"), await monitor("BLUE")], [[], [false]]);
    assert.ok((await listOverdueWork(new Date(Date.now() + 4 * DAY))).some(({ kind, id, owner }) => kind === "CARE_HANDOVER" && id === referral.id && owner?.id === teacher.id));

    await prisma.careRecord.create({ data: { studentId: student.id, advisorId: teacher.id, careDate: new Date(), careType: "โทรศัพท์", topic: "Synthetic", action: "Synthetic" } });
    assert.equal((await advisee()).careHandover, null);
  });

  await t.test("ผลปานกลางของนักศึกษาที่ไม่มีที่ปรึกษาไปถึงเจ้าหน้าที่ และเตือนเมื่อครบสัปดาห์", async () => {
    const student = await createStudent("No advisor");
    const sourceId = randomUUID();
    await prisma.$transaction((tx) => createSurveyScreeningAlerts(tx, { studentId: student.id, responseId: sourceId, riskLevel: "MEDIUM" }));
    assert.ok((await recipients(sourceId)).includes(staff.id));
    const due = async (at: Date) => (await dueScreenings(at, DAY)).some((row) => row.sourceId === sourceId);
    assert.equal(await due(new Date(+now + 6 * DAY)), false);
    const later = new Date(Date.now() + 7 * DAY + 1000);
    assert.equal(await due(later), true);
    const source = { studentId: student.id, sourceType: "SurveyResponse" as const, sourceId };
    assert.ok(await prisma.$transaction((tx) => claimScreeningReminder(tx, source, later, DAY)));
    assert.equal(await due(new Date(+later + 6 * DAY)), false);
    assert.equal(await due(new Date(+later + 7 * DAY)), true);
  });

  await t.test("ผลเสี่ยงสูงย้ายตามที่ปรึกษาใหม่ แจ้งผู้เชี่ยวชาญเจ้าของเคสเดิม และเตือนต่อรายสัปดาห์", async () => {
    const student = await createStudent("Reassigned");
    const assignment = await assign(student.id, teacher.id);
    const oldCase = await prisma.caseReferral.create({ data: {
      studentId: student.id, target: "COUNSELING_CENTER", status: "ACCEPTED", reason: "Synthetic", createdAt: ago(200), acceptedByUserId: specialist.id,
    } });
    const sourceId = randomUUID();
    const source = { studentId: student.id, sourceType: "SurveyResponse" as const, sourceId };
    await prisma.$transaction((tx) => createSurveyScreeningAlerts(tx, { studentId: student.id, responseId: sourceId, riskLevel: "HIGH" }));
    assert.deepEqual((await recipients(sourceId)).sort(), [teacher.id, specialist.id].sort());

    const missing = async () => (await screeningsMissingAdvisor(new Date())).some((row) => row.sourceId === sourceId);
    assert.equal(await missing(), false);
    await prisma.studentAdvisorAssignment.update({ where: { id: assignment.id }, data: { isActive: false } });
    await assign(student.id, nextTeacher.id);
    assert.equal(await missing(), true);
    await Promise.all([0, 1].map(() => prisma.$transaction((tx) => handOverScreening(tx, source, new Date()))));
    assert.equal((await recipients(sourceId)).filter((id) => id === nextTeacher.id).length, 1);
    assert.equal(await missing(), false);

    let at = Date.now() + DAY + 1000;
    for (const wait of [DAY, DAY, 7 * DAY, 7 * DAY]) {
      assert.ok((await dueScreenings(new Date(at), DAY)).some((row) => row.sourceId === sourceId));
      const toldTeacher = async () => (await recipients(sourceId)).filter((id) => id === teacher.id).length;
      const before = await toldTeacher();
      assert.ok(await prisma.$transaction((tx) => claimScreeningReminder(tx, source, new Date(at), DAY)));
      assert.equal(await toldTeacher(), before);
      const copies = await prisma.alert.findMany({ where: { sourceId, lastEscalatedAt: new Date(at), createdAt: { gte: now }, isEscalation: true } });
      assert.ok([nextTeacher.id, specialist.id, staff.id].every((id) => copies.some(({ recipientUserId }) => recipientUserId === id)));
      assert.equal((await dueScreenings(new Date(at + wait - 1), DAY)).some((row) => row.sourceId === sourceId), false);
      at += wait;
    }
    await prisma.specializedCareRecord.create({ data: {
      studentId: student.id, mentalHealthUserId: specialist.id, referralId: oldCase.id, sessionDate: new Date(), summary: "Synthetic", interventionPlan: "Synthetic",
    } });
    assert.equal((await dueScreenings(new Date(at), DAY)).some((row) => row.sourceId === sourceId), false);
  });

  await t.test("เรื่องที่รับแล้วค้างขึ้นรายการของเจ้าหน้าที่ เตือนผู้ดูแล และหายเมื่อคืบหน้า", async () => {
    const student = await createStudent("Overdue");
    const base = { studentId: student.id, target: "COUNSELING_CENTER" as const, reason: "Synthetic secret", acceptedByUserId: specialist.id };
    const create = (data: object) => prisma.caseReferral.create({ data: { ...base, ...data } });
    const idle = await create({ status: "ACCEPTED", createdAt: ago(40), updatedAt: ago(20) });
    const fresh = await create({ status: "ACCEPTED", createdAt: ago(40), updatedAt: ago(3) });
    const planned = await create({
      status: "ACCEPTED", createdAt: ago(40), updatedAt: ago(20),
      mentalHealthAppointments: { create: { studentId: student.id, mentalHealthUserId: specialist.id, location: "Synthetic", scheduledAt: new Date(+now + DAY), updatedAt: ago(20) } },
    });
    const hospital = await create({ status: "CLOSED", createdAt: ago(20), hospitalReferredAt: ago(9), closedReason: "ส่งต่อโรงพยาบาล", updatedAt: ago(9) });
    const arrived = await create({ status: "CLOSED", createdAt: ago(20), hospitalReferredAt: ago(9), closedReason: "ไปโรงพยาบาลแล้ว", updatedAt: ago(9) });
    const arrivedToday = await create({ status: "CLOSED", createdAt: ago(20), hospitalReferredAt: ago(9), closedReason: "ไปโรงพยาบาลแล้ว", updatedAt: now });
    const stopped = await create({ status: "CLOSED", createdAt: ago(20), hospitalReferredAt: ago(9), closedReason: "ยุติการติดตามผลโรงพยาบาล", updatedAt: ago(9) });
    const waiting = await create({ acceptedByUserId: null, createdAt: ago(4), openedToTeamAt: ago(3) });
    const past = await prisma.mentalHealthAppointment.create({ data: {
      studentId: student.id, mentalHealthUserId: specialist.id, location: "Synthetic", scheduledAt: ago(3), status: "AWAITING_OUTCOME",
    } });
    const consultation = (data: object) => prisma.consultationRequest.create({ data: { studentId: student.id, teacherId: teacher.id, topic: "Synthetic", ...data } });
    const accepted = await consultation({ status: "ACCEPTED", updatedAt: ago(8) });
    const unrecorded = await consultation({ status: "AWAITING_OUTCOME", scheduledAt: ago(3) });

    const mine = async () => (await listOverdueWork(now)).filter((item) => item.student.id === student.id).map(({ kind, id }) => `${kind}:${id}`);
    const expected = [
      `CASE_IDLE:${idle.id}`, `HOSPITAL_OUTCOME:${hospital.id}`, `HOSPITAL_FOLLOW_UP:${arrived.id}`, `REFERRAL_UNACCEPTED:${waiting.id}`, `APPOINTMENT_OUTCOME:${past.id}`,
      `CONSULTATION_UNSCHEDULED:${accepted.id}`, `CONSULTATION_OUTCOME:${unrecorded.id}`,
    ];
    assert.deepEqual((await mine()).sort(), expected.sort());
    assert.ok(![fresh, planned, arrivedToday, stopped].some(({ id }) => expected.join().includes(id)));

    assert.equal((await request("/api/student-development/overdue-work", await login(teacher.email))).status, 403);
    const body = await (await request("/api/student-development/overdue-work", await login(staff.email))).text();
    assert.ok(expected.every((id) => body.includes(id)));
    assert.ok(!body.includes("secret"));

    const { getAsiaBangkokDayStart } = await import("../src/lib/appointment-lifecycle");
    const noon = new Date(getAsiaBangkokDayStart(now).getTime() + DAY + 12 * 60 * 60 * 1000);
    await Promise.all([0, 1].map(() => remindOverdueWork(noon)));
    const alerts = () => prisma.alert.findMany({ where: { sourceType: OVERDUE_WORK_SOURCE, studentId: student.id, status: "OPEN" } });
    const told = await alerts();
    assert.deepEqual(told.filter(({ recipientUserId }) => recipientUserId === teacher.id).length, 2);
    assert.equal(told.filter(({ recipientUserId, sourceId }) => recipientUserId === specialist.id && sourceId === `CASE_IDLE:${idle.id}`).length, 1);
    assert.ok(told.some(({ recipientUserId, sourceId }) => recipientUserId === specialist.id && sourceId === `REFERRAL_UNACCEPTED:${waiting.id}`));
    assert.ok(told.some(({ recipientUserId, sourceId }) => recipientUserId === specialist.id && sourceId === `HOSPITAL_FOLLOW_UP:${arrived.id}`));
    assert.ok(!told.some(({ recipientUserId }) => recipientUserId === staff.id));
    const idleTold = told.find(({ recipientUserId, sourceId }) => recipientUserId === specialist.id && sourceId === `CASE_IDLE:${idle.id}`);
    assert.equal(idleTold?.message, "คุณเป็นผู้ดูแล");

    await prisma.caseReferral.update({ where: { id: idle.id }, data: { staffNote: "Synthetic" } });
    await remindOverdueWork(noon);
    assert.ok(!(await alerts()).some(({ sourceId }) => sourceId === `CASE_IDLE:${idle.id}`));
    await remindOverdueWork(new Date(+noon + 7 * DAY));
    const staffTold = (await alerts()).find(({ recipientUserId, sourceId }) => recipientUserId === staff.id && sourceId === `HOSPITAL_OUTCOME:${hospital.id}`);
    assert.ok(staffTold);
    assert.match(staffTold.message, /^ผู้ดูแล: /);
  });

  await t.test("เรื่องที่ขอให้อาจารย์ติดตามแล้วเงียบ ขึ้นรายการและเตือนอาจารย์จนกว่าจะบันทึกผล", async () => {
    const { STUDENT_CARE_ALERT_SOURCE } = await import("../src/lib/student-care");
    const student = await createStudent("Asked advisor");
    await assign(student.id, teacher.id);
    const ask = (data: object) => prisma.alert.create({ data: {
      recipientUserId: teacher.id, studentId: student.id, type: "ADVISOR_FOLLOW_UP", title: "Synthetic", message: "Synthetic secret",
      sourceType: STUDENT_CARE_ALERT_SOURCE, sourceId: student.id, ...data,
    } });
    const unread = await ask({ createdAt: ago(4) });
    const unfinished = await ask({ status: "ACKNOWLEDGED", createdAt: ago(20), acknowledgedAt: ago(8) });
    await ask({ createdAt: ago(1) });
    await ask({ status: "ACKNOWLEDGED", createdAt: ago(20), acknowledgedAt: ago(2) });
    await ask({ status: "CLOSED", createdAt: ago(20), acknowledgedAt: ago(19), closedAt: ago(18) });
    // อาจารย์คนเดิมมองไม่เห็นเรื่องนี้แล้ว จึงไม่ใช่เรื่องที่ต้องทวง
    await ask({ createdAt: ago(20), recipientUserId: nextTeacher.id });

    const overdue = async () => (await listOverdueWork(now)).filter((item) => item.student.id === student.id);
    assert.deepEqual((await overdue()).map(({ kind, id, owner }) => [kind, id, owner?.id]), [
      ["ADVISOR_REQUEST_UNRECORDED", unfinished.id, teacher.id],
      ["ADVISOR_REQUEST_UNACCEPTED", unread.id, teacher.id],
    ]);
    const listed = await (await request("/api/student-development/overdue-work", await login(staff.email))).text();
    assert.ok(listed.includes(unread.id) && !listed.includes("secret"));

    const { getAsiaBangkokDayStart } = await import("../src/lib/appointment-lifecycle");
    const noon = new Date(getAsiaBangkokDayStart(now).getTime() + DAY + 12 * 60 * 60 * 1000);
    await remindOverdueWork(noon);
    const reminded = () => prisma.alert.findMany({
      where: { sourceType: OVERDUE_WORK_SOURCE, studentId: student.id, status: "OPEN" }, select: { recipientUserId: true },
    });
    const told = await reminded();
    assert.ok(told.length >= 2 && told.every(({ recipientUserId }) => recipientUserId === teacher.id));

    await prisma.alert.updateMany({
      where: { studentId: student.id, sourceType: STUDENT_CARE_ALERT_SOURCE }, data: { status: "CLOSED", closedAt: now },
    });
    await remindOverdueWork(noon);
    assert.deepEqual([(await overdue()).length, (await reminded()).length], [0, 0]);
  });

  await t.test("เคสรอรับเห็นเรื่องก่อนรับ และนัดพบถึงนักศึกษาโดยคนอื่นยกเลิกแทนไม่ได้", async () => {
    const student = await createStudent("Meeting");
    const colleague = await createUser("Colleague", Role.STUDENT_DEVELOPMENT);
    const sd = "/api/student-development";
    const referral = await prisma.caseReferral.create({ data: {
      studentId: student.id, target: "STUDENT_DEVELOPMENT", reason: "Tuition help", status: "PENDING",
    } });
    const staffCookie = await login(staff.email);
    const colleagueCookie = await login(colleague.email);
    const studentCookie = await login(student.email);

    const dashboard = await (await request(`${sd}/dashboard`, colleagueCookie)).json() as {
      supportCases: { id: string; reason: string; student: { phone?: string } }[];
    };
    const pending = dashboard.supportCases.find(({ id }) => id === referral.id);
    assert.equal(pending?.reason, "Tuition help");
    assert.equal(pending?.student.phone, undefined);

    const meetAt = new Date(+now + 3 * DAY).toISOString();
    const body = { studentId: student.id, meetAt, place: "Room 101", channel: "IN_APP" };
    assert.equal((await request(`${sd}/meetings`, await login(teacher.email), "POST", body)).status, 403);
    assert.equal((await request(`${sd}/meetings`, staffCookie, "POST", { ...body, meetAt: ago(1).toISOString() })).status, 400);
    assert.equal((await request(`${sd}/meetings`, staffCookie, "POST", body)).status, 200);
    assert.equal((await request(`${sd}/meetings`, colleagueCookie, "POST", body)).status, 409);

    const seen = await (await request("/api/student/dashboard", studentCookie)).json() as {
      staffMeetings: { id: string; location: string }[];
    };
    assert.deepEqual(seen.staffMeetings.map(({ location }) => location), ["Room 101"]);
    assert.equal(await prisma.alert.count({ where: { recipientUserId: student.id, sourceType: "StudentMeeting", status: "OPEN" } }), 1);

    const meetingId = seen.staffMeetings[0].id;
    assert.equal((await request(`${sd}/meetings/${meetingId}/cancel`, colleagueCookie, "POST")).status, 403);
    assert.equal((await request(`${sd}/meetings/${meetingId}/cancel`, staffCookie, "POST")).status, 200);
    const after = await (await request("/api/student/dashboard", studentCookie)).json() as { staffMeetings: unknown[] };
    assert.equal(after.staffMeetings.length, 0);
    await prisma.studentMeeting.deleteMany({ where: { studentId: student.id } });
    await prisma.caseReferral.delete({ where: { id: referral.id } });
  });

  await t.test("ผู้ดูแลเดิมรับเรื่องเพิ่มของนักศึกษาได้ คนอื่นรับหรือเปิดซ้อนไม่ได้ และรับช่วงย้ายทุกเรื่อง", async () => {
    const student = await createStudent("Topics");
    const colleague = await createUser("Topic colleague", Role.STUDENT_DEVELOPMENT);
    await assign(student.id, teacher.id);
    const sd = "/api/student-development";
    const first = await prisma.caseReferral.create({ data: {
      studentId: student.id, target: "STUDENT_DEVELOPMENT", reason: "Dorm", status: "ACCEPTED", acceptedByUserId: staff.id,
    } });
    const staffCookie = await login(staff.email);
    const colleagueCookie = await login(colleague.email);
    const teacherCookie = await login(teacher.email);
    const refer = () => request(`/api/advisor/students/${student.id}/referrals`, teacherCookie, "POST",
      { target: "STUDENT_DEVELOPMENT", reason: "Tuition" });
    const intake = (cookie: string) => request(`${sd}/case-intakes`, cookie, "POST",
      { studentId: student.id, channel: "นักศึกษาโทรมา", reason: "Another", destination: "SELF" });

    assert.equal((await intake(colleagueCookie)).status, 409);
    assert.equal((await refer()).status, 201);
    assert.equal((await refer()).status, 409);
    const second = await prisma.caseReferral.findFirstOrThrow({ where: { studentId: student.id, status: "PENDING" } });

    const { supportCases } = await (await request(`${sd}/dashboard`, colleagueCookie)).json() as {
      supportCases: { id: string; holder: { mine: boolean } | null }[];
    };
    assert.equal(supportCases.find(({ id }) => id === second.id)?.holder?.mine, false);
    const accept = (cookie: string) => request(`${sd}/referrals/${second.id}/status`, cookie, "PATCH", { status: "ACCEPTED" });
    assert.equal((await accept(colleagueCookie)).status, 409);
    assert.equal((await accept(staffCookie)).status, 200);

    assert.equal((await request(`${sd}/referrals/${first.id}/claim`, colleagueCookie, "POST", {})).status, 200);
    const owners = await prisma.caseReferral.findMany({ where: { studentId: student.id }, select: { acceptedByUserId: true } });
    assert.deepEqual(owners.map(({ acceptedByUserId }) => acceptedByUserId), [colleague.id, colleague.id]);
    assert.equal((await intake(colleagueCookie)).status, 201);
    await prisma.caseReferral.deleteMany({ where: { studentId: student.id } });
  });

  await t.test("เคสสวัสดิการที่รอนานไม่หลุดจากรายการเมื่อมีเคสปิดแล้วจำนวนมาก", async () => {
    const student = await createStudent("Long wait");
    const referral = { studentId: student.id, target: "STUDENT_DEVELOPMENT" as const, reason: "Synthetic" };
    const waiting = await prisma.caseReferral.create({ data: { ...referral, status: "PENDING", createdAt: ago(300), updatedAt: ago(300) } });
    const closed = Array.from({ length: 500 }, () => ({ ...referral, status: "CLOSED" as const }));
    await prisma.caseReferral.createMany({ data: closed });
    try {
      const response = await request("/api/student-development/dashboard", await login(staff.email));
      assert.equal(response.status, 200);
      const { supportCases } = await response.json() as { supportCases: { id: string }[] };
      assert.ok(supportCases.some(({ id }) => id === waiting.id));
    } finally {
      await prisma.caseReferral.deleteMany({ where: { studentId: student.id } });
    }
  });

  await t.test("สีการติดตามกำหนดรอบเตือน เลื่อนเมื่อได้ติดตามจริง และจำกัดเฉพาะผู้ดูแลเคส", async () => {
    const student = await createStudent("Colour");
    const mh = "/api/mental-health";
    const sd = "/api/student-development";
    const [specialistCookie, staffCookie, teacherCookie] = await Promise.all([specialist, staff, teacher].map(({ email }) => login(email)));
    const counseling = await prisma.caseReferral.create({ data: {
      studentId: student.id, advisorId: teacher.id, target: "COUNSELING_CENTER", reason: "Synthetic", status: "ACCEPTED",
      acceptedByUserId: specialist.id, createdAt: ago(40), updatedAt: ago(20),
    } });
    const welfare = await prisma.caseReferral.create({ data: {
      studentId: student.id, target: "STUDENT_DEVELOPMENT", reason: "Synthetic", status: "ACCEPTED", acceptedByUserId: staff.id,
    } });
    const path = (base: string, id: string) => `${base}/referrals/${id}/follow-ups`;
    const red = { careLevel: "RED", followUpDays: 14, contactType: "โทรศัพท์", symptoms: "Synthetic symptoms", issue: "Synthetic issue", outcome: "Synthetic outcome", note: "Synthetic private note" };
    const status = async (...args: Parameters<typeof request>) => (await request(...args)).status;
    const load = () => prisma.caseReferral.findUniqueOrThrow({ where: { id: counseling.id } });
    const overdue = async (at = new Date()) => (await listOverdueWork(at)).filter((item) => item.student.id === student.id).map(({ kind, id }) => `${kind}:${id}`);
    const due = `FOLLOW_UP_DUE:${counseling.id}`;

    assert.deepEqual(await overdue(), [`CASE_IDLE:${counseling.id}`]);
    assert.equal(await status(path(mh, counseling.id), staffCookie, "POST", red), 403);
    assert.equal(await status(path(sd, counseling.id), staffCookie, "POST", red), 409);
    assert.equal(await status(path(sd, counseling.id), staffCookie), 404);
    assert.equal(await status(path(mh, welfare.id), specialistCookie, "POST", red), 409);
    assert.equal(await status(path(mh, counseling.id), specialistCookie, "POST", { ...red, followUpDays: 90 }), 400);
    assert.equal((await load()).careLevel, null);
    assert.equal(await status(path(mh, counseling.id), specialistCookie, "POST", red), 201);
    assert.equal(await status(path(sd, welfare.id), staffCookie, "POST", { ...red, careLevel: "YELLOW", followUpDays: 90 }), 201);

    const first = (await load()).followUpDueAt;
    assert.ok(first);
    const days = (first.getTime() - Date.now()) / DAY;
    assert.ok(days > 13 && days <= 14);
    const [stored] = await prisma.$queryRaw<object[]>`SELECT note, symptoms, issue, outcome FROM "CaseFollowUp" WHERE "referralId" = ${counseling.id}`;
    assert.ok(stored && !JSON.stringify(stored).includes("Synthetic"));
    const history = await (await request(path(mh, counseling.id), specialistCookie)).json();
    assert.deepEqual([history.items.length, history.items[0].note, history.items[0].recordedByName], [1, red.note, specialist.name]);

    // หน้าติดตามของงานพัฒนานักศึกษาเห็นอาการ ประเด็น และผลลัพธ์ แต่ไม่เห็นบันทึกส่วนตัวของผู้ดูแล
    const monitorPath = `${sd}/care-monitor`;
    const search = encodeURIComponent(student.name);
    assert.equal(await status(monitorPath, specialistCookie), 403);
    assert.equal(await status(monitorPath, teacherCookie), 403);
    assert.equal(await status(`${monitorPath}?care=PINK`, staffCookie), 400);
    const monitorResponse = await request(`${monitorPath}?search=${search}`, staffCookie);
    const monitor = await monitorResponse.json();
    assert.deepEqual([monitor.total, monitor.cases[0].id, monitor.cases[0].care, monitor.cases[0].carerName], [1, counseling.id, "RED", specialist.name]);
    assert.deepEqual([monitor.cases[0].latest.symptoms, monitor.cases[0].latest.issue, monitor.cases[0].latest.outcome], [red.symptoms, red.issue, red.outcome]);
    const yellow = await (await request(`${monitorPath}?care=YELLOW&search=${search}`, staffCookie)).json();
    assert.deepEqual(yellow.cases.map(({ id }: { id: string }) => id), [welfare.id]);
    const detail = await (await request(`${monitorPath}/${counseling.id}`, staffCookie)).json();
    assert.deepEqual([detail.followUps.length, detail.followUps[0].recordedByName], [1, specialist.name]);
    assert.equal(JSON.stringify([monitor, detail]).includes("private"), false);
    assert.equal(await status(`${monitorPath}/${randomUUID()}`, staffCookie), 404);
    // ของฉัน = เฉพาะเคสที่ตัวเองรับ
    const mine = await (await request(`${monitorPath}?scope=mine&search=${search}`, staffCookie)).json();
    assert.deepEqual([mine.total, mine.counts.RED, mine.counts.YELLOW], [0, 0, 1]);
    assert.equal(await status(`${monitorPath}?scope=team`, staffCookie), 400);
    assert.equal(await prisma.auditLog.count({ where: { action: "care-monitor.read", actorUserId: staff.id, entityId: counseling.id } }), 1);

    assert.deepEqual(await overdue(new Date(+first - 1)), []);
    assert.deepEqual(await overdue(first), [due]);
    const lists = async () => Promise.all(["RED", "YELLOW", "BLUE"].map(async (care) => {
      const response = await request(`${sd}/care-students?care=${care}&search=${encodeURIComponent(student.name)}`, staffCookie);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.ok(body.careCounts[care] >= body.total);
      return body.total;
    }));
    assert.deepEqual(await lists(), [1, 0, 0]);
    assert.equal(await status(`${sd}/care-students?care=PINK`, staffCookie), 400);
    const advisorBody = await (await request("/api/advisor/referrals", teacherCookie)).text();
    assert.ok(advisorBody.includes('"careLevel":"RED"') && !advisorBody.includes("private note"));

    // ยังติดต่อไม่ได้ไม่เลื่อนกำหนดที่เลยแล้ว
    const past = ago(2);
    await prisma.caseReferral.update({ where: { id: counseling.id }, data: { followUpDueAt: past } });
    assert.equal(await status(path(mh, counseling.id), specialistCookie, "POST", { ...red, contactType: "ยังติดต่อไม่ได้" }), 201);
    assert.equal((await load()).followUpDueAt?.getTime(), past.getTime());
    assert.deepEqual(await overdue(), [due]);
    const staffList = await (await request(`${sd}/overdue-work`, staffCookie)).json();
    assert.deepEqual(staffList.items.filter((item: { id: string }) => item.id === due).map((item: { careLevel: string; days: number }) => [item.careLevel, item.days]), [["RED", 2]]);

    // นัดภายในสัปดาห์ถือว่ามีแผนแล้ว นัดไกลกว่านั้นยังต้องเตือน
    const visit = await prisma.mentalHealthAppointment.create({ data: {
      studentId: student.id, mentalHealthUserId: specialist.id, referralId: counseling.id, location: "Synthetic", scheduledAt: new Date(Date.now() + 5 * DAY),
    } });
    assert.deepEqual(await overdue(), []);
    await prisma.mentalHealthAppointment.update({ where: { id: visit.id }, data: { scheduledAt: new Date(Date.now() + 20 * DAY) } });
    assert.deepEqual(await overdue(), [due]);

    // บันทึกการพบตั้งสีและรอบในครั้งเดียว นับจากวันที่พบจริง
    const session = (sessionDate: Date, followUp: object | undefined = { careLevel: "RED", followUpDays: 14, outcome: "Synthetic shared summary" }) => request(`${mh}/care-records`, specialistCookie, "POST", {
      studentId: student.id, referralId: counseling.id, sessionDate: sessionDate.toISOString(), summary: "Synthetic private session", interventionPlan: "Synthetic private plan", followUp,
    });
    const saved = () => Promise.all([
      prisma.specializedCareRecord.count({ where: { referralId: counseling.id } }), prisma.caseFollowUp.count({ where: { referralId: counseling.id } }),
    ]);
    const before = await saved();
    assert.equal((await session(ago(3), { careLevel: "RED", followUpDays: 90, outcome: "Synthetic" })).status, 400);
    assert.deepEqual(await saved(), before);
    assert.equal((await session(ago(3))).status, 201);
    const moved = (await load()).followUpDueAt;
    assert.ok(moved && Math.ceil((moved.getTime() - Date.now()) / DAY) === 11);
    assert.equal((await session(ago(9))).status, 201);
    assert.equal((await load()).followUpDueAt?.getTime(), moved.getTime());
    assert.deepEqual(await overdue(), []);
    assert.deepEqual(await saved(), before.map((count) => count + 2));
    // งานพัฒนานักศึกษาเห็นสรุปของการพบครั้งละหนึ่งรายการ ไม่เห็นเนื้อหาที่คุยกัน
    const visits = await (await request(`${monitorPath}/${counseling.id}`, staffCookie)).json();
    assert.deepEqual(visits.sessions, []);
    assert.equal(visits.followUps.filter(({ outcome }: { outcome: string }) => outcome === "Synthetic shared summary").length, 2);
    assert.equal(JSON.stringify(visits).includes("private"), false);

    // สีเขียวไม่เตือนตามรอบ และฟ้าเมื่อปิดครบทุกเคส
    assert.equal(await status(path(mh, counseling.id), specialistCookie, "POST", { ...red, careLevel: "GREEN", followUpDays: null }), 201);
    assert.deepEqual(await overdue(new Date(Date.now() + 80 * DAY)), []);
    assert.deepEqual(await lists(), [0, 1, 0]);
    await prisma.caseReferral.updateMany({ where: { studentId: student.id }, data: { status: "CLOSED" } });
    assert.deepEqual(await lists(), [0, 0, 1]);
    assert.equal(await status(path(mh, counseling.id), specialistCookie, "POST", red), 409);
    assert.deepEqual(await overdue(new Date(Date.now() + 200 * DAY)), []);
  });
});
