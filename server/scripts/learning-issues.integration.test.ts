import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

test("แจ้งปัญหาการเรียน วางแผนช่วยเหลือ และตั้งภาคเรียนผ่าน API ตามสิทธิ์", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();

  const mails: { to: string; subject: string; text: string }[] = [];
  const mailbox = createServer((incoming, outgoing) => {
    let body = "";
    incoming.on("data", (chunk) => { body += chunk; });
    incoming.on("end", () => {
      mails.push(JSON.parse(body));
      outgoing.writeHead(202).end();
    });
  }).listen(0, "127.0.0.1");
  t.after(() => {
    mailbox.closeAllConnections();
    mailbox.close();
  });
  await once(mailbox, "listening");
  const mailAddress = mailbox.address();
  assert.ok(mailAddress && typeof mailAddress !== "string");
  process.env.EMAIL_PROVIDER = "http";
  process.env.EMAIL_HTTP_URL = `http://127.0.0.1:${mailAddress.port}`;
  const inbox = async (address: string, count: number) => {
    const mine = () => mails.filter(({ to }) => to === address);
    for (let wait = 0; wait < 60 && mine().length < count; wait++) await sleep(50);
    return mine();
  };

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { defaultTermStarts } = await import("../src/lib/academic-calendar");
  const server = app.listen(0, "127.0.0.1");
  const userIds: string[] = [];
  /** ปีที่ไกลจากปัจจุบัน ชุดทดสอบอื่นจึงไม่ใช้ */
  const academicYear = 2590;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      await prisma.$transaction(async (tx) => {
        await tx.academicTermCalendar.deleteMany({ where: { academicYear } });
        await tx.learningIssue.deleteMany({ where: { studentId: { in: userIds } } });
        await tx.alert.deleteMany({ where: { recipientUserId: { in: userIds } } });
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
  const call = async (cookie: string, method: string, path: string, body?: unknown) => {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method, headers: { cookie, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, headers: response.headers, data: await response.json().catch(() => null) };
  };

  const fixtureKey = randomUUID();
  const password = `Fixture-${randomUUID()}`;
  const hash = await bcrypt.hash(password, 4);
  const signUp = async (label: string, role: Role) => {
    const user = await prisma.user.create({
      data: { role, email: `${randomUUID()}@test.invalid`, password: hash, name: `${fixtureKey} ${label}`, studyYear: role === Role.STUDENT ? 2 : null },
    });
    userIds.push(user.id);
    const login = await call("", "POST", "/api/auth/login", { identifier: user.email, password: await fixturePassword(user.email!, password) });
    assert.equal(login.status, 200);
    return { ...user, email: user.email!, cookie: login.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ") };
  };
  const advisor = await signUp("Advisor", Role.ADVISOR);
  const teacher = await signUp("Teacher", Role.ADVISOR);
  const outsider = await signUp("Outsider", Role.ADVISOR);
  const student = await signUp("Student", Role.STUDENT);
  const orphan = await signUp("Orphan", Role.STUDENT);
  const admin = await signUp("Admin", Role.ADMIN);
  const executive = await signUp("Executive", Role.EXECUTIVE);
  await prisma.studentAdvisorAssignment.create({ data: { studentId: student.id, advisorId: advisor.id } });

  const issuesPath = "/api/advisor/learning-issues";
  const secret = `ความลับ ${randomUUID()}`;
  const report = {
    type: "PRACTICE", students: [{ studentId: student.id, absenceCount: 3 }], category: "ABSENCE", courseCode: "NU 111", courseName: "ฝึกปฏิบัติตัวอย่าง",
    practiceSite: "หอผู้ป่วยตัวอย่าง", occurredAt: "2026-07-01", details: secret,
  };
  let issueId = "";
  const issueOf = (data: { issues: Array<Record<string, unknown> & { id: string; steps: Array<{ id: string; doneAt: string | null; result: string | null }> }> }, id = issueId) =>
    data.issues.find((issue) => issue.id === id);

  await t.test("LI-IT-01 อาจารย์ผู้สอนแจ้งแล้วที่ปรึกษาเห็นเรื่อง และอีเมลไม่มีข้อมูลนักศึกษา", async () => {
    const created = await call(teacher.cookie, "POST", issuesPath, report);
    assert.equal(created.status, 201);
    issueId = created.data.ids[0];
    const own = issueOf(created.data);
    assert.deepEqual([own?.isReporter, own?.isAdvisee, own?.isResponsible], [true, false, false]);

    const seen = issueOf((await call(advisor.cookie, "GET", issuesPath)).data);
    assert.deepEqual([seen?.isAdvisee, seen?.isResponsible, seen?.reporterName, seen?.details, seen?.absenceCount], [true, true, teacher.name, secret, 3]);
    const [mail] = await inbox(advisor.email, 1);
    assert.doesNotMatch(mail.subject + mail.text, new RegExp(`${fixtureKey}|ความลับ|NU 111`));
    assert.equal((await inbox(teacher.email, 0)).length, 0);

    const roster = await call(advisor.cookie, "GET", "/api/advisor/students");
    assert.equal(roster.data.students.find((row: { id: string }) => row.id === student.id).openLearningIssueCount, 1);
    const history = await call(advisor.cookie, "GET", `/api/advisor/students/${student.id}/history`);
    assert.ok(history.data.history.some((item: { id: string; kind: string }) => item.id === issueId && item.kind === "LEARNING"));
  });

  await t.test("LI-IT-02 ข้อความที่แจ้งเก็บแบบเข้ารหัส", async () => {
    const [row] = await prisma.$queryRaw<{ details: string }[]>`SELECT details FROM "LearningIssue" WHERE id = ${issueId}`;
    assert.ok(!row.details.includes("ความลับ"));
  });

  await t.test("LI-IT-03 คนที่ไม่เกี่ยวข้องและนักศึกษาเข้าถึงหรือแก้ไม่ได้", async () => {
    assert.equal(issueOf((await call(outsider.cookie, "GET", issuesPath)).data), undefined);
    const step = { title: "นัดคุย", owner: "ADVISOR" };
    assert.equal((await call(outsider.cookie, "POST", `${issuesPath}/${issueId}/steps`, { steps: [step] })).status, 404);
    assert.equal((await call(outsider.cookie, "POST", `${issuesPath}/${issueId}/resolve`, { note: "ปิด" })).status, 404);
    for (const actor of [student, admin, executive]) assert.equal((await call(actor.cookie, "GET", issuesPath)).status, 403);
    assert.equal((await call("", "GET", issuesPath)).status, 401);
    assert.equal((await call(teacher.cookie, "POST", issuesPath, { ...report, reporterId: advisor.id })).status, 400);
    assert.equal((await call(teacher.cookie, "POST", issuesPath, { ...report, students: [{ studentId: advisor.id, absenceCount: 1 }] })).status, 404);
  });

  await t.test("LI-IT-04 นักศึกษาเห็นเฉพาะแผน และได้รับแจ้งครั้งเดียวจนกว่าจะอ่าน", async () => {
    const dashboard = async () => (await call(student.cookie, "GET", "/api/student/dashboard")).data;
    assert.deepEqual((await dashboard()).learningPlans, []);
    const steps = `${issuesPath}/${issueId}/steps`;
    const added = await call(advisor.cookie, "POST", steps, { steps: [
      { title: "ฝึกชดเชย", owner: "STUDENT", dueAt: "2099-01-01" }, { title: "ส่งเอกสารขอฝึกชดเชย", owner: "REGISTRAR" },
    ] });
    assert.equal(added.status, 201);
    assert.deepEqual(issueOf(added.data)?.advisorNames, [advisor.name]);
    assert.equal(issueOf(added.data)?.steps.length, 2);

    const data = await dashboard();
    assert.deepEqual(data.learningPlans[0].steps.map((step: { title: string; owner: string }) => [step.title, step.owner]),
      [["ฝึกชดเชย", "STUDENT"], ["ส่งเอกสารขอฝึกชดเชย", "REGISTRAR"]]);
    assert.doesNotMatch(JSON.stringify(data.learningPlans), /ความลับ|ABSENCE|result|reporter/);
    const updates = await call(student.cookie, "GET", "/api/alerts/student-updates");
    assert.equal(updates.data.updates.filter((update: { sourceType: string }) => update.sourceType === "LearningIssue").length, 1);
    assert.equal((await inbox(student.email, 1)).length, 1);
  });

  await t.test("LI-IT-08 นักศึกษากดว่าทำแล้วได้เฉพาะขั้นตอนของตน และที่ปรึกษาเห็นทันที", async () => {
    const [own, registrar] = issueOf((await call(advisor.cookie, "GET", issuesPath)).data)!.steps;
    const donePath = (id: string) => `/api/student/learning-plans/${issueId}/steps/${id}/done`;
    assert.equal((await call(orphan.cookie, "POST", donePath(own.id))).status, 409);
    assert.equal((await call(advisor.cookie, "POST", donePath(own.id))).status, 403);
    assert.equal((await call(student.cookie, "POST", donePath(registrar.id))).status, 409);
    // ที่ปรึกษาและผู้แจ้งกดแทนนักศึกษาไม่ได้ ผู้แจ้งลบขั้นตอนไม่ได้
    for (const person of [advisor, teacher]) assert.equal((await call(person.cookie, "PATCH", `${issuesPath}/${issueId}/steps/${own.id}`, { done: true })).status, 409);
    assert.equal((await call(teacher.cookie, "DELETE", `${issuesPath}/${issueId}/steps/${registrar.id}`)).status, 409);
    const done = await call(student.cookie, "POST", donePath(own.id));
    assert.equal(done.status, 200);
    assert.ok(done.data.learningPlans[0].steps[0].doneAt);
    assert.ok(issueOf((await call(advisor.cookie, "GET", issuesPath)).data)!.steps[0].doneAt);
    assert.equal((await call(student.cookie, "POST", donePath(own.id))).status, 409);
    assert.equal((await call(advisor.cookie, "PATCH", `${issuesPath}/${issueId}/steps/${own.id}`, { done: false })).status, 200);
  });

  await t.test("LI-IT-05 บันทึกผล เปิดกลับ ลบได้เฉพาะขั้นที่ยังไม่ทำ แล้วปิดเรื่อง", async () => {
    const [, second] = issueOf((await call(advisor.cookie, "GET", issuesPath)).data)!.steps;
    const stepPath = (id: string) => `${issuesPath}/${issueId}/steps/${id}`;
    const done = await call(advisor.cookie, "PATCH", stepPath(second.id), { done: true, result: "ยื่นเอกสารแล้ว" });
    assert.equal(issueOf(done.data)?.steps[1].result, "ยื่นเอกสารแล้ว");
    assert.equal((await call(advisor.cookie, "PATCH", stepPath(second.id), { done: true })).status, 409);
    assert.equal((await call(advisor.cookie, "DELETE", stepPath(second.id))).status, 409);
    const reopened = await call(advisor.cookie, "PATCH", stepPath(second.id), { done: false });
    assert.deepEqual([issueOf(reopened.data)?.steps[1].doneAt, issueOf(reopened.data)?.steps[1].result], [null, null]);
    assert.equal(issueOf((await call(advisor.cookie, "DELETE", stepPath(second.id))).data)?.steps.length, 1);

    const resolved = await Promise.all([1, 2].map(() => call(advisor.cookie, "POST", `${issuesPath}/${issueId}/resolve`, { note: "ฝึกชดเชยครบ" })));
    assert.deepEqual(resolved.map(({ status }) => status).sort(), [200, 409]);
    const closed = issueOf((await call(teacher.cookie, "GET", issuesPath)).data);
    assert.deepEqual([closed?.resolvedByName, closed?.resolutionNote], [advisor.name, "ฝึกชดเชยครบ"]);
    assert.equal((await call(advisor.cookie, "POST", `${issuesPath}/${issueId}/steps`, { steps: [{ title: "เพิ่ม", owner: "STUDENT" }] })).status, 409);
    assert.match((await inbox(teacher.email, 1))[0].subject, /ปิดแล้ว/);
    assert.deepEqual((await call(student.cookie, "GET", "/api/student/dashboard")).data.learningPlans, []);
  });

  await t.test("LI-IT-06 เปลี่ยนที่ปรึกษาแล้วคนใหม่เห็นเรื่องที่ยังไม่จบ คนเดิมไม่เห็น", async () => {
    const created = await call(teacher.cookie, "POST", issuesPath, { ...report, students: [{ studentId: orphan.id, absenceCount: 2 }], type: "COURSE", practiceSite: undefined });
    assert.match(created.data.message, /ยังไม่มีอาจารย์ที่ปรึกษา/);
    assert.equal(issueOf(created.data, created.data.ids[0])?.isResponsible, true);
    assert.equal(issueOf((await call(advisor.cookie, "GET", issuesPath)).data, created.data.ids[0]), undefined);
    const assignment = await prisma.studentAdvisorAssignment.create({ data: { studentId: orphan.id, advisorId: outsider.id } });
    assert.ok(issueOf((await call(outsider.cookie, "GET", issuesPath)).data, created.data.ids[0]));
    await prisma.studentAdvisorAssignment.update({ where: { id: assignment.id }, data: { isActive: false } });
    assert.equal(issueOf((await call(outsider.cookie, "GET", issuesPath)).data, created.data.ids[0]), undefined);
  });

  await t.test("LI-IT-09 ที่ปรึกษาบันทึกเองแล้วเลือกอาจารย์ผู้สอน คนนั้นเห็นและทำได้เฉพาะส่วนของตน", async () => {
    const created = await call(advisor.cookie, "POST", issuesPath, { ...report, type: "COURSE", practiceSite: undefined });
    const id = created.data.ids[0] as string;
    assert.deepEqual([issueOf(created.data, id)?.instructorName, issueOf(created.data, id)?.isInstructor], [null, true]);
    const found = await call(advisor.cookie, "GET", `${issuesPath}/teachers?search=${encodeURIComponent(`${fixtureKey} Outsider`)}`);
    assert.deepEqual(found.data.teachers.map((row: { id: string }) => row.id), [outsider.id]);
    assert.equal((await call(student.cookie, "GET", `${issuesPath}/teachers?search=a`)).status, 403);

    const before = (await inbox(outsider.email, 0)).length;
    const planned = await call(advisor.cookie, "POST", `${issuesPath}/${id}/steps`, {
      instructorId: outsider.id, steps: [{ title: "นัดทบทวน", owner: "INSTRUCTOR" }, { title: "คุยกัน", owner: "ADVISOR" }],
    });
    assert.equal(planned.status, 201);
    assert.deepEqual([issueOf(planned.data, id)?.instructorName, issueOf(planned.data, id)?.isInstructor], [outsider.name, false]);
    assert.doesNotMatch(JSON.stringify((await inbox(outsider.email, before + 1)).at(-1)), new RegExp(`${fixtureKey} Student|ความลับ|NU 111`));

    const seen = issueOf((await call(outsider.cookie, "GET", issuesPath)).data, id);
    assert.deepEqual([seen?.isInstructor, seen?.isReporter, seen?.isAdvisee, seen?.isResponsible], [true, false, false, false]);
    const [teach, talk] = seen!.steps;
    const stepPath = (stepId: string) => `${issuesPath}/${id}/steps/${stepId}`;
    assert.equal((await call(outsider.cookie, "PATCH", stepPath(talk.id), { done: true })).status, 409);
    assert.equal((await call(advisor.cookie, "PATCH", stepPath(teach.id), { done: true })).status, 409);
    assert.equal((await call(outsider.cookie, "PATCH", stepPath(teach.id), { done: true, result: "ทบทวนแล้ว" })).status, 200);
    assert.equal((await call(outsider.cookie, "POST", `${issuesPath}/${id}/steps`, { steps: [{ title: "เพิ่ม", owner: "STUDENT" }] })).status, 403);
    assert.equal((await call(outsider.cookie, "POST", `${issuesPath}/${id}/resolve`, { note: "ปิด" })).status, 403);
    assert.equal((await call(outsider.cookie, "PUT", `${issuesPath}/${id}/instructor`, { instructorId: teacher.id })).status, 403);

    // เปลี่ยนคนแล้วคนเดิมไม่เห็นเรื่องนี้อีก
    for (const [instructorId, status] of [[advisor.id, 200], [student.id, 404], [teacher.id, 200]] as const) {
      assert.equal((await call(advisor.cookie, "PUT", `${issuesPath}/${id}/instructor`, { instructorId })).status, status);
    }
    assert.equal(issueOf((await call(outsider.cookie, "GET", issuesPath)).data, id), undefined);
    assert.equal(issueOf((await call(teacher.cookie, "GET", issuesPath)).data, id)?.isInstructor, true);
    assert.equal((await call(advisor.cookie, "PUT", `${issuesPath}/${id}/instructor`, { instructorId: null })).status, 200);
    assert.equal(issueOf((await call(teacher.cookie, "GET", issuesPath)).data, id), undefined);
  });

  await t.test("LI-IT-10 แจ้งหลายคนพร้อมกัน ได้คนละเรื่องพร้อมจำนวนครั้งของตน และไม่บันทึกเลยถ้ามีคนที่ไม่พบ", async () => {
    const before = (await call(teacher.cookie, "GET", issuesPath)).data.issues.length;
    const many = (students: unknown[]) => call(teacher.cookie, "POST", issuesPath, { ...report, students });
    assert.equal((await many([{ studentId: student.id, absenceCount: 4 }, { studentId: advisor.id, absenceCount: 4 }])).status, 404);
    assert.equal((await call(teacher.cookie, "GET", issuesPath)).data.issues.length, before);
    const created = await many([{ studentId: student.id, absenceCount: 4 }, { studentId: orphan.id, absenceCount: 6 }]);
    assert.equal(created.status, 201);
    assert.match(created.data.message, /2 คน.*1 คนที่ยังไม่มีอาจารย์ที่ปรึกษา/);
    assert.deepEqual(created.data.ids.map((id: string) => issueOf(created.data, id)?.absenceCount), [4, 6]);
    const seen = (await call(advisor.cookie, "GET", issuesPath)).data;
    assert.ok(issueOf(seen, created.data.ids[0]));
    assert.equal(issueOf(seen, created.data.ids[1]), undefined);
  });

  await t.test("LI-IT-07 รายงานตามช่วงเวลานับคนที่มีปัญหาการเรียนโดยไม่มีข้อมูลรายบุคคล", async () => {
    const { status, data } = await call(executive.cookie, "GET", "/api/executive/period-report?kind=month&value=2026-07&studyYear=2");
    assert.equal(status, 200);
    assert.ok(data.overall.learningIssues >= 2);
    assert.doesNotMatch(JSON.stringify(data), new RegExp(`${fixtureKey}|ความลับ`));
  });

  await t.test("AC-IT-01 เฉพาะผู้ดูแลระบบตั้งวันเริ่มภาคได้ และปฏิเสธวันที่ทับกัน", async () => {
    const path = `/api/admin/system/academic-calendar/${academicYear}`;
    const starts = { ...defaultTermStarts(academicYear), first: "2047-06-24" };
    for (const actor of [executive, advisor, student]) assert.equal((await call(actor.cookie, "PUT", path, starts)).status, 403);
    assert.match((await call(admin.cookie, "PUT", path, { ...starts, second: "2047-06-01" })).data.message, /ภาคปลาย/);
    assert.equal((await call(admin.cookie, "PUT", path, { ...starts, extra: 1 })).status, 400);
    assert.equal((await call(admin.cookie, "PUT", "/api/admin/system/academic-calendar/2047", starts)).status, 400);
    assert.equal((await call(admin.cookie, "PUT", path, starts)).status, 200);
    const audit = await prisma.auditLog.findFirst({ where: { actorUserId: admin.id, action: "admin.academic-calendar.update" } });
    assert.match(audit?.description ?? "", /2047-06-24/);
  });

  await t.test("AC-IT-02 รายงานใช้วันที่ที่ตั้งไว้ และตัวเลือกอ่านได้เฉพาะผู้บริหารกับผู้ดูแลระบบ", async () => {
    const { data } = await call(executive.cookie, "GET", `/api/executive/period-report?kind=term&value=${academicYear}-1`);
    assert.equal(data.from, "2047-06-23T17:00:00.000Z");
    const options = await call(admin.cookie, "GET", "/api/admin/reports/period/options");
    assert.deepEqual(Object.keys(options.data), ["month", "term", "year"]);
    assert.equal((await call(executive.cookie, "GET", "/api/executive/period-report/options")).status, 200);
    assert.equal((await call(advisor.cookie, "GET", "/api/executive/period-report/options")).status, 403);
  });
});
