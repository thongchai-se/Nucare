import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { AlertPriority, AlertType, CareTeacherKind, ConsultationRequestStatus, Role, type Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

const HOUR = 60 * 60 * 1000;

test("จดการพูดคุยครั้งเดียวปิดได้หลายเรื่อง และส่งต่อแล้วเรื่องเดิมปิดเอง", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const server = app.listen(0, "127.0.0.1");
  const ids: string[] = [];
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      const mine = { in: ids };
      await prisma.$transaction([
        prisma.consultationRequest.deleteMany({ where: { studentId: mine } }),
        prisma.caseReferral.deleteMany({ where: { studentId: mine } }),
        prisma.careRecord.deleteMany({ where: { studentId: mine } }),
        prisma.behaviorRecord.deleteMany({ where: { studentId: mine } }),
        prisma.alert.deleteMany({ where: { OR: [{ studentId: mine }, { recipientUserId: mine }] } }),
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
  const password = randomUUID();
  const passwordHash = await bcrypt.hash(password, 4);
  const account = async (name: string, role: Role) => {
    const user = await prisma.user.create({ data: { name: `Conversation ${name}`, email: `${randomUUID()}@example.invalid`, password: passwordHash, role } });
    ids.push(user.id);
    const response = await request("/api/auth/login", "", "POST", { identifier: user.email, password: await fixturePassword(user.email!, password) });
    assert.equal(response.status, 200);
    return { ...user, cookie: response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ") };
  };
  const advisor = await account("Advisor", Role.ADVISOR);
  const reporter = await account("Reporter", Role.ADVISOR);
  const student = await account("Student", Role.STUDENT);
  await prisma.studentAdvisorAssignment.create({ data: { studentId: student.id, advisorId: advisor.id } });

  const records = `/api/advisor/students/${student.id}/care-records`;
  const talk = (body: object, cookie = advisor.cookie) => request(records, cookie, "POST", { contactType: "โทรศัพท์", note: "PRIVATE-SUMMARY", ...body });
  const alertOf = (id: string) => prisma.alert.findUniqueOrThrow({ where: { id } });
  const observe = async () => {
    const response = await request("/api/advisor/observation-records", reporter.cookie, "POST", {
      studentId: student.id, observedAt: new Date().toISOString(), category: "Fixture", details: "Fixture details", severity: "MEDIUM",
    });
    assert.equal(response.status, 201);
    return prisma.alert.findFirstOrThrow({ where: { recipientUserId: advisor.id, type: AlertType.BEHAVIOR_REPORTED }, orderBy: { createdAt: "desc" } });
  };
  const consult = (teacherId: string, data: Partial<Prisma.ConsultationRequestUncheckedCreateInput>) => prisma.consultationRequest.create({ data: {
    studentId: student.id, teacherId, teacherKind: CareTeacherKind.ADVISOR, topic: "Fixture topic", status: ConsultationRequestStatus.AWAITING_OUTCOME,
    scheduledAt: new Date(Date.now() - HOUR), scheduleLocation: "Fixture room", ...data,
  } });
  const recordCount = () => prisma.careRecord.count({ where: { studentId: student.id } });

  await t.test("จดครั้งเดียวปิดเรื่องที่เลือก และแต่ละคนเห็นเฉพาะข้อความของตัวเอง", async () => {
    const [seen, left] = [await observe(), await observe()];
    const consultation = await consult(advisor.id, {});
    const response = await talk({
      closeAlertIds: [seen.id], closeConsultationIds: [consultation.id], reporterNote: "TO-REPORTER", studentNote: "TO-STUDENT",
    });
    assert.equal(response.status, 201);
    const closed = await alertOf(seen.id);
    assert.deepEqual([closed.status, closed.resolutionNote], ["CLOSED", "TO-REPORTER"]);
    assert.ok(closed.acknowledgedAt && closed.closedAt);
    assert.equal((await alertOf(left.id)).status, "OPEN");

    const reporterView = await (await request("/api/advisor/observation-records", reporter.cookie)).text();
    assert.ok(reporterView.includes("TO-REPORTER"));
    assert.ok(!["PRIVATE-SUMMARY", "TO-STUDENT"].some((text) => reporterView.includes(text)));
    const studentView = await (await request("/api/student/consultation-requests", student.cookie)).text();
    assert.ok(studentView.includes("TO-STUDENT") && studentView.includes('"CLOSED"'));
    assert.ok(!["PRIVATE-SUMMARY", "TO-REPORTER"].some((text) => studentView.includes(text)));
    const history = await (await request(`/api/advisor/students/${student.id}/history`, advisor.cookie)).text();
    assert.ok(history.includes("PRIVATE-SUMMARY"));
    assert.equal(await prisma.alert.count({ where: { recipientUserId: student.id, sourceId: consultation.id } }), 1);

    // ไม่เขียนถึงผู้แจ้ง ผู้แจ้งเห็นเพียงว่าติดตามแล้ว และประวัติไม่ขึ้นซ้ำ
    assert.equal((await talk({ closeAlertIds: [left.id] })).status, 201);
    assert.equal((await alertOf(left.id)).resolutionNote, "พูดคุยและติดตามแล้ว");
    assert.ok(!(await (await request(`/api/advisor/students/${student.id}/history`, advisor.cookie)).text()).includes("พูดคุยและติดตามแล้ว"));
  });

  await t.test("ถ้ามีเรื่องใดปิดไม่ได้ ต้องไม่บันทึกอะไรเลย", async () => {
    const mine = await observe();
    const foreign = await prisma.alert.create({ data: {
      recipientUserId: reporter.id, studentId: student.id, type: AlertType.BEHAVIOR_REPORTED, title: "Fixture", message: "Fixture",
    } });
    const pending = await consult(advisor.id, { status: ConsultationRequestStatus.PENDING, scheduledAt: null });
    const before = await recordCount();
    for (const body of [
      { closeAlertIds: [mine.id, foreign.id] },
      { closeAlertIds: [mine.id], closeConsultationIds: [pending.id] },
      { closeAlertIds: [mine.id, randomUUID()] },
    ]) assert.equal((await talk(body)).status, 409);
    assert.equal((await talk({ contactType: "ยังติดต่อไม่ได้", closeAlertIds: [mine.id] })).status, 400);
    assert.equal((await talk({ note: " " })).status, 400);
    assert.equal((await talk({ closeAlertIds: [foreign.id] }, reporter.cookie)).status, 403);
    assert.equal(await recordCount(), before);
    assert.deepEqual([(await alertOf(mine.id)).status, (await alertOf(foreign.id)).status], ["OPEN", "OPEN"]);
    await prisma.consultationRequest.delete({ where: { id: pending.id } });
  });

  await t.test("แจ้งเตือนผลประเมินปิดเมื่อติดต่อได้จริงเท่านั้น", async () => {
    const sourceId = randomUUID();
    const screening = (recipientUserId: string, sourceType: string, source = sourceId) => prisma.alert.create({ data: {
      recipientUserId, studentId: student.id, type: AlertType.HIGH_RISK_SCREENING, priority: AlertPriority.HIGH,
      title: "Fixture", message: "Fixture", sourceType, sourceId: source,
    } });
    const own = await screening(advisor.id, "SurveyResponse");
    const copy = await screening(reporter.id, "SurveyResponse");
    const otherHelp = await screening(reporter.id, "SurveyHelpRequest", randomUUID());
    const states = async () => Promise.all([own, copy, otherHelp].map(async ({ id }) => (await alertOf(id)).status));
    assert.equal((await talk({ contactType: "ยังติดต่อไม่ได้" })).status, 201);
    assert.deepEqual(await states(), ["ACKNOWLEDGED", "OPEN", "OPEN"]);
    assert.equal((await talk({})).status, 201);
    assert.deepEqual(await states(), ["CLOSED", "CLOSED", "OPEN"]);
  });

  await t.test("ส่งต่อแล้วปิดเฉพาะเรื่องที่ส่งต่อ", async () => {
    const [referred, other] = [await observe(), await observe()];
    const path = `/api/advisor/students/${student.id}/referrals`;
    const body = { target: "COUNSELING_CENTER", reason: "Fixture referral" };
    assert.equal((await request(path, advisor.cookie, "POST", { ...body, closeAlertIds: [randomUUID()] })).status, 409);
    assert.equal(await prisma.caseReferral.count({ where: { studentId: student.id } }), 0);
    assert.equal((await request(path, advisor.cookie, "POST", { ...body, closeAlertIds: [referred.id] })).status, 201);
    const closed = await alertOf(referred.id);
    assert.deepEqual([closed.status, closed.resolutionNote], ["CLOSED", "ส่งต่อให้ทีมสุขภาพจิตแล้ว"]);
    assert.equal((await alertOf(other.id)).status, "OPEN");
  });

  await t.test("ส่งต่อจากคำขอปรึกษาปิดคำขอ แต่คงนัดที่ยังไม่ถึงเวลา", async () => {
    const kind = { teacherKind: CareTeacherKind.INSTRUCTOR };
    const accepted = await consult(reporter.id, { ...kind, status: ConsultationRequestStatus.ACCEPTED, scheduledAt: null });
    const upcoming = await consult(reporter.id, { ...kind, status: ConsultationRequestStatus.SCHEDULED, scheduledAt: new Date(Date.now() + 48 * HOUR) });
    await prisma.caseReferral.deleteMany({ where: { studentId: student.id } });
    const refer = (id: string, target: string) => request(`/api/advisor/consultation-requests/${id}/referrals`, reporter.cookie, "POST", { target, reason: "Fixture" });
    assert.equal((await refer(accepted.id, "COUNSELING_CENTER")).status, 201);
    assert.equal((await refer(upcoming.id, "STUDENT_DEVELOPMENT")).status, 201);
    const state = async (id: string) => prisma.consultationRequest.findUniqueOrThrow({ where: { id }, select: { status: true, advisorNote: true } });
    const done = await state(accepted.id);
    assert.equal(done.status, "CLOSED");
    assert.ok(done.advisorNote && !done.advisorNote.includes("สุขภาพจิต"));
    assert.equal((await state(upcoming.id)).status, "SCHEDULED");
  });

  await t.test("ตั้งวันติดตามแล้วเตือนที่ปรึกษาเมื่อครบกำหนด และหยุดเมื่อได้คุย นัด หรือส่งต่อ", async () => {
    const { listOverdueWork } = await import("../src/lib/overdue-work");
    const DAY = 24 * HOUR;
    await prisma.consultationRequest.deleteMany({ where: { studentId: student.id } });
    await prisma.caseReferral.deleteMany({ where: { studentId: student.id } });
    const mine = async () => {
      const { students } = await (await request("/api/advisor/students", advisor.cookie)).json() as { students: { id: string; nextFollowUpDueAt: string | null; lastProgress: string | null }[] };
      return students.find(({ id }) => id === student.id)!;
    };
    const dueIn = async (days: number) => (await listOverdueWork(new Date(Date.now() + days * DAY)))
      .filter((item) => item.kind === "ADVISOR_FOLLOW_UP_DUE" && item.student.id === student.id).map(({ owner }) => owner?.id);

    assert.equal((await talk({ nextFollowUpDays: 5 })).status, 400);
    assert.equal((await talk({ contactType: "ยังติดต่อไม่ได้", nextFollowUpDays: 7 })).status, 400);
    assert.equal((await talk({ nextFollowUpDays: 14, progress: "BETTER" })).status, 201);
    const planned = await mine();
    assert.ok(planned.nextFollowUpDueAt && planned.lastProgress === "BETTER");
    assert.deepEqual([await dueIn(10), await dueIn(15)], [[], [advisor.id]]);
    // ติดต่อไม่ได้ วันเดิมยังอยู่
    assert.equal((await talk({ contactType: "ยังติดต่อไม่ได้" })).status, 201);
    assert.equal((await mine()).nextFollowUpDueAt, planned.nextFollowUpDueAt);

    const appointments = `/api/advisor/students/${student.id}/appointments`;
    const visit = { scheduledAt: new Date(Date.now() + 20 * DAY).toISOString(), scheduleLocation: "Fixture room", channel: "IN_PERSON" };
    assert.equal((await request(appointments, reporter.cookie, "POST", visit)).status, 403);
    assert.equal((await request(appointments, student.cookie, "POST", visit)).status, 403);
    assert.equal((await request(appointments, advisor.cookie, "POST", { ...visit, scheduledAt: new Date(Date.now() - HOUR).toISOString() })).status, 400);
    assert.deepEqual((await Promise.all([0, 1].map(() => request(appointments, advisor.cookie, "POST", visit)))).map(({ status }) => status).sort(), [201, 409]);
    assert.deepEqual(await dueIn(15), [], "มีนัดรออยู่จึงไม่เตือนซ้ำ");
    const booked = await prisma.consultationRequest.findFirstOrThrow({ where: { studentId: student.id, teacherId: advisor.id } });
    assert.equal(await prisma.alert.count({ where: { recipientUserId: student.id, sourceId: booked.id } }), 1);
    const { findStudentConsultationConflict } = await import("../src/lib/student-counseling-request");
    assert.equal(await findStudentConsultationConflict(prisma, student.id, "specialist"), null, "นัดจากอาจารย์ไม่กั้นการขอพบผู้เชี่ยวชาญ");
    assert.ok(await findStudentConsultationConflict(prisma, student.id, "advisor"));
    await prisma.consultationRequest.delete({ where: { id: booked.id } });

    assert.equal((await talk({})).status, 201);
    assert.deepEqual([(await mine()).nextFollowUpDueAt, await dueIn(60)], [null, []]);
    assert.equal((await talk({ nextFollowUpDays: 7 })).status, 201);
    assert.equal((await request(`/api/advisor/students/${student.id}/referrals`, advisor.cookie, "POST", { target: "STUDENT_DEVELOPMENT", reason: "Fixture" })).status, 201);
    assert.equal((await mine()).nextFollowUpDueAt, null);
  });
});
