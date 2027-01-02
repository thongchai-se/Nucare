import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import bcrypt from "bcryptjs";
import { Role } from "@prisma/client";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";
import { bangkokCareDate } from "../src/lib/care-report-period";

/** ทดสอบรายงานและการส่งต่อผ่าน API จริงด้วยบัญชีสังเคราะห์เท่านั้น */
async function main() {
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.EMAIL_PROVIDER = "console";
  process.env.CHAT_PROVIDER = "mock";
  process.env.API_RATE_LIMIT_MAX = "2000";
  process.env.API_WRITE_RATE_LIMIT_MAX = "200";

  const [{ default: app }, { prisma }] = await Promise.all([import("../src/index"), import("../src/lib/prisma")]);
  const { HEALTH_DATA_CONSENT_VERSION } = await import("../src/lib/health-data-consent");
  const { getOrCreateSiteSettings, SITE_SETTINGS_ID } = await import("../src/lib/site-settings");
  // เปิดแชททั้งวันระหว่างทดสอบ เพื่อไม่ให้ผลขึ้นกับเวลาที่รัน
  const { chatEnabled, chatDays, chatStart, chatEnd } = await getOrCreateSiteSettings();
  await prisma.siteSettings.update({
    where: { id: SITE_SETTINGS_ID },
    data: { chatEnabled: true, chatDays: [1, 2, 3, 4, 5, 6, 7], chatStart: "00:00", chatEnd: "23:59" },
  });
  const server = app.listen(0, "127.0.0.1");
  const listening = once(server, "listening");
  const users: string[] = [];
  const surveys: string[] = [];
  const day = bangkokCareDate(new Date());
  const dailyKey = new Date(`${day}T00:00:00Z`);
  const dailyBefore = await prisma.identifiedConsultationDailyTotal.findUnique({ where: { day: dailyKey } });
  try {
    await listening;
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const origin = `http://127.0.0.1:${address.port}`;
    const request = (path: string, cookie = "", body?: object, method = body === undefined ? "GET" : "POST") =>
      fetch(origin + path, {
        method, headers: { cookie, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const read = async (path: string, cookie: string) => {
      const response = await request(path, cookie);
      assert.equal(response.status, 200);
      return response.json();
    };
    const credential = randomUUID();
    const password = await bcrypt.hash(credential, 4);
    const account = async (role: Role, name: string) => {
      const user = await prisma.user.create({
        data: { role, name, email: `${randomUUID()}@test.invalid`, password },
      });
      users.push(user.id);
      const login = await request("/api/auth/login", "", { identifier: user.email, password: await fixturePassword(user.email!, credential) });
      assert.equal(login.status, 200);
      return { ...user, cookie: login.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ") };
    };
    const student = await account(Role.STUDENT, "Fixture Student");
    const directStudent = await account(Role.STUDENT, "Fixture Direct");
    await prisma.healthDataConsent.createMany({
      data: [student, directStudent].map(({ id }) => ({ studentId: id, version: HEALTH_DATA_CONSENT_VERSION, granted: true })),
    });
    const instructor = await account(Role.ADVISOR, "Fixture Instructor");
    const advisor = await account(Role.ADVISOR, "Fixture Advisor");
    const specialist = await account(Role.MENTAL_HEALTH, "Fixture Specialist");
    const otherSpecialist = await account(Role.MENTAL_HEALTH, "Fixture Other Specialist");
    const development = await account(Role.STUDENT_DEVELOPMENT, "Fixture Student Development");
    const reportPath = `/api/student-development/care-overview?from=${day}&to=${day}`;
    const before = await read(reportPath, development.cookie);
    assert.equal((await request(reportPath, student.cookie)).status, 403);
    assert.equal((await request("/api/student-development/care-overview?from=bad", development.cookie)).status, 400);
    await prisma.studentAdvisorAssignment.create({ data: { advisorId: advisor.id, studentId: student.id } });

    const teacherPath = "/api/student/consultation-teachers";
    const directory = await read(`${teacherPath}?group=instructors&search=Fixture`, student.cookie);
    assert.deepEqual(directory.instructors.map((teacher: { id: string }) => teacher.id), [instructor.id]);
    assert.deepEqual(Object.keys(directory.instructors[0]).sort(), ["id", "image", "name"]);
    const requestPayload = { topic: "การเรียนและผลการเรียน", preferredChannel: "ONLINE", teacherKind: "INSTRUCTOR" };
    assert.equal((await request("/api/student/consultation-requests", student.cookie, { ...requestPayload, teacherId: advisor.id })).status, 404);
    const sent = await request("/api/student/consultation-requests", student.cookie, { ...requestPayload, teacherId: instructor.id });
    assert.equal(sent.status, 201);
    const consultationId = (await sent.json()).request.id as string;
    const consultation = `/api/advisor/consultation-requests/${consultationId}`;
    const referralPayload = { target: "COUNSELING_CENTER", reason: "Fixture referral" };
    assert.equal((await request(consultation + "/referrals", instructor.cookie, referralPayload)).status, 404);
    assert.equal((await request(consultation, instructor.cookie, { status: "SCHEDULED", scheduledAt: new Date(Date.now() + 3_600_000).toISOString(), scheduleLocation: "Fixture online" }, "PATCH")).status, 200);
    assert.equal((await request(consultation + "/referrals", advisor.cookie, referralPayload)).status, 404);
    assert.equal((await request(`/api/advisor/students/${student.id}/history`, instructor.cookie)).status, 403);
    const referred = await request(consultation + "/referrals", instructor.cookie, referralPayload);
    assert.equal(referred.status, 201);
    const referralId = (await referred.json()).referral.id as string;
    assert.equal((await request(consultation + "/referrals", instructor.cookie, referralPayload)).status, 409);
    await prisma.studentAdvisorAssignment.create({ data: { advisorId: instructor.id, studentId: directStudent.id } });

    const survey = await prisma.survey.create({ data: { title: "GHQ-28 Fixture" } });
    surveys.push(survey.id);
    const wave = await prisma.surveyWave.create({ data: { surveyId: survey.id, label: "Fixture Wave", opensAt: new Date() } });
    const answer = await prisma.surveyResponse.create({
      data: { surveyId: survey.id, waveId: wave.id, studentId: directStudent.id, riskLevel: "HIGH" },
    });
    // อาจารย์รับทราบ เจ้าหน้าที่ยังเห็นว่ายังไม่ติดตาม จนมีบันทึกที่ติดต่อได้จริง
    const queueItem = async () => (await read("/api/student-development/screening-reviews?status=ALL", development.cookie)).items
      .find((item: { responseId: string }) => item.responseId === answer.id);
    const review = `/api/advisor/screening-reviews/${answer.id}`;
    assert.equal((await queueItem()).followUp, "WAITING");
    assert.equal((await request(review + "/acknowledge", instructor.cookie, {})).status, 200);
    assert.equal((await queueItem()).followUp, "ACKNOWLEDGED");
    assert.equal((await request(review + "/follow-up", advisor.cookie, { contactType: "โทรศัพท์", note: "Fixture" })).status, 404);
    assert.equal((await request(review + "/follow-up", instructor.cookie, { contactType: "โทรศัพท์", note: "" })).status, 400);
    assert.equal((await request(review + "/follow-up", instructor.cookie, { contactType: "ยังติดต่อไม่ได้", note: "Fixture" })).status, 201);
    assert.equal((await queueItem()).followUp, "ACKNOWLEDGED");
    assert.equal((await request(review + "/follow-up", instructor.cookie, { contactType: "โทรศัพท์", note: "Fixture" })).status, 201);
    assert.equal((await queueItem()).followUp, "FOLLOWED_UP");
    await prisma.caseReferral.create({ data: {
      studentId: student.id, advisorId: advisor.id, reason: "Fixture from survey", target: "STUDENT_DEVELOPMENT",
      sourceType: "SurveyResponse", sourceId: answer.id,
    } });
    const direct = await request("/api/student/counseling-requests", directStudent.cookie, {
      specialistId: specialist.id, preferredChannel: "ONLINE",
    });
    assert.equal(direct.status, 201);

    const casePath = `/api/mental-health/referrals/${referralId}`;
    assert.equal((await request(casePath + "/hospital-referral", specialist.cookie, {})).status, 404);
    assert.equal((await request(casePath + "/status", specialist.cookie, { status: "ACCEPTED" }, "PATCH")).status, 200);
    assert.equal((await request(casePath + "/hospital-referral", otherSpecialist.cookie, {})).status, 404);
    const appointment = await prisma.mentalHealthAppointment.create({ data: {
      studentId: student.id, mentalHealthUserId: specialist.id, referralId,
      scheduledAt: new Date(Date.now() + 3_600_000), location: "Fixture appointment",
    } });
    const hospitalPath = casePath + "/hospital-outcome";
    assert.equal((await request(hospitalPath, specialist.cookie, { outcome: "ARRIVED" }, "PATCH")).status, 404);

    // รับช่วงเคส: เห็นเฉพาะข้อมูลขั้นต่ำ กันเจ้าของเปลี่ยนระหว่างยืนยัน และย้ายสิทธิ์พร้อมนัด
    const takeOver = casePath + "/take-over";
    const dashboard = (cookie: string) => read("/api/mental-health/dashboard", cookie);
    const teamCase = (await dashboard(otherSpecialist.cookie)).teamCases.find((item: { referralId: string }) => item.referralId === referralId);
    assert.equal(teamCase.ownerId, specialist.id);
    assert.equal(teamCase.ownerAvailable, true);
    assert.ok(!JSON.stringify(teamCase).includes("Fixture referral"));
    assert.equal((await request(casePath + "/history", otherSpecialist.cookie)).status, 403);
    assert.equal((await request(takeOver, advisor.cookie, { currentOwnerId: specialist.id })).status, 403);
    assert.equal((await request(takeOver, otherSpecialist.cookie, { currentOwnerId: advisor.id })).status, 409);
    const attempts = await Promise.all([1, 2].map(() => request(takeOver, otherSpecialist.cookie, { currentOwnerId: specialist.id })));
    assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 409]);
    assert.equal((await request(casePath + "/history", otherSpecialist.cookie)).status, 200);
    assert.equal((await request(casePath + "/history", specialist.cookie)).status, 403);
    assert.equal((await prisma.mentalHealthAppointment.findUniqueOrThrow({ where: { id: appointment.id } })).status, "CANCELLED");
    for (const recipientUserId of [specialist.id, instructor.id, student.id]) {
      assert.equal(await prisma.alert.count({ where: { recipientUserId, actorUserId: otherSpecialist.id, sourceId: referralId } }), 1);
    }
    assert.equal((await request(takeOver, specialist.cookie, { currentOwnerId: otherSpecialist.id })).status, 200);

    // คำขอตรงของนิสิตผูกกับผู้ที่เลือก ผู้รับช่วงต้องเปิดประวัติและปิดเคสได้
    const directCase = await prisma.caseReferral.findFirstOrThrow({ where: { studentId: directStudent.id, advisorId: null } });
    const directPath = `/api/mental-health/referrals/${directCase.id}`;
    assert.equal((await request(directPath + "/status", specialist.cookie, { status: "ACCEPTED" }, "PATCH")).status, 200);
    assert.equal((await request(directPath + "/take-over", otherSpecialist.cookie, { currentOwnerId: specialist.id })).status, 200);
    assert.equal((await request(directPath + "/history", otherSpecialist.cookie)).status, 200);
    assert.equal((await request(directPath + "/status", specialist.cookie, { status: "CLOSED" }, "PATCH")).status, 404);
    assert.equal((await request(directPath + "/status", otherSpecialist.cookie, { status: "CLOSED", closedReason: "Synthetic closure" }, "PATCH")).status, 200);

    const hospital = await request(casePath + "/hospital-referral", specialist.cookie, {});
    assert.equal(hospital.status, 200);
    assert.equal((await prisma.mentalHealthAppointment.findUniqueOrThrow({ where: { id: appointment.id } })).status, "CANCELLED");
    assert.equal((await request(casePath + "/hospital-referral", specialist.cookie, {})).status, 404);

    assert.equal(await prisma.alert.count({
      where: { recipientUserId: instructor.id, sourceId: referralId, title: "ส่งต่อนักศึกษาไปโรงพยาบาลแล้ว" },
    }), 1);
    const advisorCase = async () => (await read("/api/advisor/referrals", instructor.cookie)).referrals
      .find((item: { id: string }) => item.id === referralId);
    assert.equal((await advisorCase()).hospitalOutcome, null);
    assert.equal((await dashboard(specialist.cookie)).hospitalFollowUps.length, 1);
    assert.equal((await request(hospitalPath, otherSpecialist.cookie, { outcome: "ARRIVED" }, "PATCH")).status, 404);
    assert.equal((await request(hospitalPath, specialist.cookie, { outcome: "STOPPED" }, "PATCH")).status, 400);
    assert.equal((await request(hospitalPath, specialist.cookie, { outcome: "UNREACHABLE", note: "Fixture private" }, "PATCH")).status, 200);
    assert.equal((await advisorCase()).hospitalOutcome, "ติดต่อนักศึกษาไม่ได้");
    assert.equal((await advisorCase()).hospitalOpen, true);
    assert.ok(!JSON.stringify(await advisorCase()).includes("Fixture private"));
    assert.match((await dashboard(specialist.cookie)).hospitalFollowUps[0].note, / · Fixture private$/);
    assert.equal((await request(hospitalPath, specialist.cookie, { outcome: "ARRIVED" }, "PATCH")).status, 200);
    // ไปถึงแล้วยังอยู่กับผู้เชี่ยวชาญ เตือนทุก 7 วันจนกว่าจะยุติ
    const [tracked] = (await dashboard(specialist.cookie)).hospitalFollowUps;
    assert.equal(tracked.arrived, true);
    const daysLeft = (Date.parse(tracked.dueAt) - Date.now()) / 86_400_000;
    assert.ok(daysLeft > 6 && daysLeft <= 7, `dueAt ${tracked.dueAt}`);
    assert.equal((await advisorCase()).hospitalOpen, true);
    const arrivalNotices = () => prisma.alert.count({ where: { recipientUserId: instructor.id, sourceId: referralId, title: "ผลการส่งต่อโรงพยาบาล" } });
    const noticed = await arrivalNotices();
    assert.equal((await request(hospitalPath, specialist.cookie, { outcome: "ARRIVED", note: "Fixture week two" }, "PATCH")).status, 200);
    assert.equal(await arrivalNotices(), noticed, "ติดตามรายสัปดาห์ผลเดิมไม่แจ้งอาจารย์ซ้ำ");
    assert.match((await dashboard(specialist.cookie)).hospitalFollowUps[0].note, /Fixture week two\n.*Fixture private$/);
    assert.equal((await request(hospitalPath, specialist.cookie, { outcome: "STOPPED", note: "Fixture recovered" }, "PATCH")).status, 200);
    assert.equal((await dashboard(specialist.cookie)).hospitalFollowUps.length, 0);
    assert.equal((await advisorCase()).hospitalOpen, false);
    assert.equal((await request(hospitalPath, specialist.cookie, { outcome: "ARRIVED" }, "PATCH")).status, 404);

    // เคสส่งต่อที่ไม่มีผู้รับ เตือนหนึ่งชุดแม้ตรวจพร้อมกัน และไม่เตือนเมื่อรับแล้ว
    const welfare = await prisma.caseReferral.findFirstOrThrow({ where: { advisorId: advisor.id, target: "STUDENT_DEVELOPMENT" } });
    const { remindUnacceptedReferrals } = await import("../src/lib/referral-reminder");
    const reminders = () => prisma.alert.count({ where: { sourceId: welfare.id, recipientUserId: development.id, isEscalation: true } });
    const later = (hours: number) => new Date(+welfare.createdAt + hours * 3_600_000);
    await remindUnacceptedReferrals(later(23));
    assert.equal(await reminders(), 0);
    await Promise.all([remindUnacceptedReferrals(later(24)), remindUnacceptedReferrals(later(24))]);
    assert.equal(await reminders(), 1);
    assert.equal(await prisma.alert.count({ where: { sourceId: welfare.id, recipientUserId: advisor.id } }), 1);
    for (const hours of [48, 72, 96]) await remindUnacceptedReferrals(later(hours));
    assert.equal(await reminders(), 3);
    const senderOpen = () => prisma.alert.count({ where: { sourceId: welfare.id, recipientUserId: advisor.id, status: "OPEN" } });
    assert.equal(await senderOpen(), 1);
    const { closeReferralReceivedAlerts } = await import("../src/lib/close-referral-alerts");
    await closeReferralReceivedAlerts(welfare.id);
    assert.equal(await senderOpen(), 0);

    const studentRoom = "/api/student/consultation-room";
    const specialistRoom = "/api/mental-health/consultation-room";
    for (const mode of ["ANONYMOUS", "IDENTIFIED"]) {
      const participant = mode === "ANONYMOUS" ? student : directStudent;
      assert.equal((await request(studentRoom + "/start", participant.cookie, { mode })).status, 204);
      const roomId = (await read(studentRoom, participant.cookie)).room.id as string;
      assert.equal((await request(specialistRoom + "/claim", specialist.cookie, { roomId })).status, 204);
      assert.equal((await request(specialistRoom + "/claim", specialist.cookie, { roomId })).status, 204);
      if (mode === "ANONYMOUS") {
        assert.equal((await request(specialistRoom + "/hospital-referral", specialist.cookie, { roomId })).status, 404);
        assert.equal((await request(specialistRoom + "/end", specialist.cookie, { roomId })).status, 204);
        await prisma.openConsultationRoom.delete({ where: { id: roomId } });
      } else {
        assert.equal((await request(specialistRoom + "/hospital-referral", otherSpecialist.cookie, { roomId })).status, 404);
        assert.equal((await request(specialistRoom + "/hospital-referral", specialist.cookie, { roomId })).status, 204);
        assert.equal((await request(specialistRoom + "/hospital-referral", specialist.cookie, { roomId })).status, 404);
        assert.equal((await read(studentRoom, participant.cookie)).room.closing.hospitalReferred, true);
      }
    }

    const after = await read(reportPath, development.cookie);
    assert.equal(after.surveys.find((item: { id: string }) => item.id === survey.id)?.count, 1);
    assert.equal(after.senders.advisor - before.senders.advisor, 1);
    assert.equal(after.senders.instructor - before.senders.instructor, 1);
    assert.deepEqual(after.instructorConsultations, before.instructorConsultations);
    assert.equal(after.extra.studentToInstructor - before.extra.studentToInstructor, 1);
    for (const key of ["referral", "direct", "identifiedChat"]) assert.equal(after.specialist[key] - before.specialist[key], 1);
    assert.equal(after.hospital.case - before.hospital.case, 1);
    assert.equal(after.hospital.chat - before.hospital.chat, 1);
    assert.equal(JSON.stringify(after).includes(student.id), false);
    assert.equal((await read("/api/student-development/care-overview?from=2000-01-01&to=2000-01-01", development.cookie)).hospital.case, 0);
    console.log("PASS care overview, instructor consultation, case and identified-room hospital referral");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.siteSettings.update({ where: { id: SITE_SETTINGS_ID }, data: { chatEnabled, chatDays, chatStart, chatEnd } });
    await prisma.survey.deleteMany({ where: { id: { in: surveys } } });
    await prisma.studentAdvisorAssignment.deleteMany({ where: { advisorId: { in: users } } });
    await prisma.careRecord.deleteMany({ where: { advisorId: { in: users } } });
    await prisma.consultationRequest.deleteMany({ where: { teacherId: { in: users } } });
    await prisma.caseReferral.deleteMany({ where: { advisorId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    if (dailyBefore) {
      await prisma.identifiedConsultationDailyTotal.update({
        where: { day: dailyKey }, data: { acceptedCount: dailyBefore.acceptedCount, hospitalCount: dailyBefore.hospitalCount },
      });
    } else await prisma.identifiedConsultationDailyTotal.deleteMany({ where: { day: dailyKey } });
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
