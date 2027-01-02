import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { Role, type Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

type Person = { id: string; name: string; email: string; cookie: string };

test("คำขอข้อมูลส่วนบุคคล ประวัติความยินยอม อีเมลประกาศ ค่าตั้งเว็บ แจ้งงานพัฒนานักศึกษา และ Audit Log", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  Object.assign(process.env, {
    NODE_ENV: "test", AUTH_COOKIE_SECURE: "false", STUDENT_AI_CHAT_ENABLED: "true", CHAT_PROVIDER: "mock", API_WRITE_RATE_LIMIT_MAX: "200",
    JWT_ACCESS_SECRET: randomUUID(), JWT_REFRESH_SECRET: randomUUID(),
    FIELD_ENCRYPTION_KEYS: `test:${Buffer.alloc(32, 7).toString("base64")}`,
  });

  const uploads = await mkdtemp(join(tmpdir(), "nucare-tor-test-"));
  process.env.UPLOADS_DIR = uploads;
  t.after(() => rm(uploads, { recursive: true, force: true }));

  const mails: { to: string; subject: string; text: string; html: string | null }[] = [];
  const mailbox = createServer((incoming, outgoing) => {
    let body = "";
    incoming.on("data", (chunk) => { body += chunk; });
    incoming.on("end", () => { mails.push(JSON.parse(body)); outgoing.writeHead(202).end(); });
  }).listen(0, "127.0.0.1");
  t.after(() => { mailbox.closeAllConnections(); mailbox.close(); });
  await once(mailbox, "listening");
  const mailAddress = mailbox.address();
  assert.ok(mailAddress && typeof mailAddress !== "string");
  process.env.EMAIL_PROVIDER = "http";
  process.env.EMAIL_HTTP_URL = `http://127.0.0.1:${mailAddress.port}`;

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const userIds: string[] = [];
  const started = new Date();
  const accessIssuer = `https://${randomUUID()}.invalid`;
  const savedSettings = await prisma.siteSettings.findUnique({
    where: { id: "default" }, select: { gaMeasurementId: true, seoPages: true, advisorGuideUrl: true, mentalHealthGuideUrl: true, hiddenHomeSections: true },
  });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      await prisma.siteSettings.updateMany({ where: { id: "default" }, data: {
        gaMeasurementId: "", advisorGuideUrl: "", mentalHealthGuideUrl: "", hiddenHomeSections: [], ...savedSettings, seoPages: (savedSettings?.seoPages ?? undefined) as Prisma.InputJsonValue | undefined,
      } });
      const mine = { in: userIds };
      await prisma.alert.deleteMany({ where: { OR: [{ recipientUserId: mine }, { studentId: mine }] } });
      await prisma.consultationRequest.deleteMany({ where: { studentId: mine } });
      await prisma.studentAdvisorAssignment.deleteMany({ where: { studentId: mine } });
      await prisma.consentRecord.deleteMany({ where: { createdAt: { gte: started }, anonymousId: { startsWith: "tor-fixture-" } } });
      await prisma.accessRequest.deleteMany({ where: { ssoIssuer: accessIssuer } });
      await prisma.emailBlast.deleteMany({ where: { createdAt: { gte: started } } });
      await prisma.erasureRequest.deleteMany({ where: { createdAt: { gte: started } } });
      await prisma.siteMediaItem.deleteMany({ where: { createdByUserId: mine } });
      await prisma.serviceEvaluation.deleteMany({ where: { createdAt: { gte: started } } });
      await prisma.auditLog.deleteMany({ where: { createdAt: { gte: started } } });
      await prisma.trafficLog.deleteMany({ where: { createdAt: { gte: started } } });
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
  const signUp = async (label: string, role: Role, studyYear: number | null = null): Promise<Person> => {
    const user = await prisma.user.create({ data: { role, email: `${randomUUID()}@test.invalid`, password: hash, name: `${key} ${label}`, studyYear } });
    userIds.push(user.id);
    const login = await call("", "POST", "/api/auth/login", { identifier: user.email, password: await fixturePassword(user.email!, password) });
    assert.equal(login.status, 200);
    return { id: user.id, name: user.name, email: user.email!, cookie: login.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ") };
  };
  const audits = (action: string) => prisma.auditLog.findMany({ where: { action, createdAt: { gte: started } } });

  const student = await signUp("Student", Role.STUDENT, 7);
  const leaver = await signUp("Leaver", Role.STUDENT, 7);
  const admin = await signUp("Admin", Role.ADMIN);
  const advisor = await signUp("Advisor", Role.ADVISOR);
  const developer = await signUp("Developer", Role.STUDENT_DEVELOPMENT);
  const mine = "/api/student/me/privacy-requests";
  const queue = "/api/admin/privacy-requests";

  await t.test("นักศึกษาส่งคำขอแก้ไข แอดมินดำเนินการ และข้อความเก็บแบบเข้ารหัส", async () => {
    assert.equal((await call("", "GET", mine)).status, 401);
    assert.equal((await call(advisor.cookie, "POST", mine, { kind: "correction", reason: "x" })).status, 403);
    for (const outsider of [student, advisor, developer]) assert.equal((await call(outsider.cookie, "GET", queue)).status, 403);

    const reason = "ชื่อสะกดผิด กรุณาแก้เป็นชื่อสังเคราะห์";
    const sent = await call(student.cookie, "POST", mine, { kind: "correction", reason });
    assert.equal(sent.status, 201);
    assert.equal((await call(student.cookie, "POST", mine, { kind: "correction", reason })).status, 409);
    const [stored] = await prisma.$queryRaw<{ reason: string }[]>`SELECT "reason" FROM "DataCorrectionRequest" WHERE id = ${sent.data.request.id}`;
    assert.match(stored.reason, /^enc:v1:/);

    const list = await call(admin.cookie, "GET", `${queue}?kind=correction`);
    const row = list.data.requests.find(({ id }: { id: string }) => id === sent.data.request.id);
    assert.equal(row.reason, reason);
    assert.equal(row.student.name, student.name);
    assert.ok((await call(admin.cookie, "GET", `${queue}/pending-count`)).data.pending.correction >= 1);
    assert.equal((await call(admin.cookie, "PATCH", `${queue}/correction/${row.id}`, { status: "REJECTED" })).status, 400);
    assert.equal((await call(admin.cookie, "PATCH", `${queue}/correction/${row.id}`, { status: "APPROVED" })).status, 200);
    assert.equal((await call(admin.cookie, "PATCH", `${queue}/correction/${row.id}`, { status: "APPROVED" })).status, 409);
    assert.equal((await call(student.cookie, "GET", mine)).data.correction.status, "APPROVED");
    const updates = await call(student.cookie, "GET", "/api/alerts/student-updates");
    assert.equal(updates.data.updates[0].sourceType, "PrivacyRequest");
  });

  await t.test("คำขอลบถูกกันไว้ขณะมีเคสค้าง ไม่อนุมัติแล้วเห็นเหตุผล และอนุมัติแล้วบัญชีหายไป", async () => {
    const consent = await call(leaver.cookie, "GET", "/api/student/me/health-consent");
    assert.equal((await call(leaver.cookie, "PUT", "/api/student/me/health-consent", { version: consent.data.version, granted: true })).status, 200);
    const first = await call(leaver.cookie, "POST", mine, { kind: "erasure", reason: "ลาออกแล้ว" });
    assert.equal(first.status, 201);
    const request = await prisma.consultationRequest.create({ data: { studentId: leaver.id, teacherId: advisor.id, topic: "Synthetic" } });
    const blocked = await call(admin.cookie, "PATCH", `${queue}/erasure/${first.data.request.id}`, { status: "APPROVED" });
    assert.equal(blocked.status, 409);
    assert.match(blocked.data.message, /เคส/);
    assert.equal(await prisma.user.count({ where: { id: leaver.id } }), 1);
    assert.equal((await call(admin.cookie, "PATCH", `${queue}/erasure/${first.data.request.id}`, { status: "REJECTED", reason: "ยังมีเคส" })).status, 200);
    assert.equal((await call(leaver.cookie, "GET", mine)).data.erasure.reviewReason, "ยังมีเคส");

    await prisma.consultationRequest.update({ where: { id: request.id }, data: { status: "CLOSED" } });
    const second = await call(leaver.cookie, "POST", mine, { kind: "erasure", reason: "ลาออกแล้ว" });
    await call(leaver.cookie, "POST", mine, { kind: "correction", reason: "Synthetic" });
    assert.deepEqual((await call(admin.cookie, "PATCH", `${queue}/erasure/${second.data.request.id}`, { status: "APPROVED" })).data, { filesPending: false });
    assert.equal(await prisma.user.count({ where: { id: leaver.id } }), 0);
    assert.equal(await prisma.dataCorrectionRequest.count({ where: { studentId: leaver.id } }), 0);
    const record = await prisma.erasureRequest.findUniqueOrThrow({ where: { id: second.data.request.id } });
    assert.deepEqual([record.studentId, record.reason, record.reviewReason, record.status], [null, null, null, "APPROVED"]);
    assert.equal((await call(leaver.cookie, "GET", mine)).status, 401);
    assert.equal((await audits("admin.erasure.approve")).length, 1);
  });

  await t.test("แอดมินอ่านประวัติความยินยอมได้คนเดียวและค้นจากชื่อได้", async () => {
    const consent = await call(student.cookie, "GET", "/api/student/me/health-consent");
    for (const granted of [true, false, true]) {
      assert.equal((await call(student.cookie, "PUT", "/api/student/me/health-consent", { version: consent.data.version, granted })).status, 200);
    }
    const { CONSENT_POLICY_VERSION } = await import("../src/controllers/consent.controller");
    const cookieConsent = { anonymousId: `tor-fixture-${key}`, status: "necessary_only", analytics: false, policyVersion: CONSENT_POLICY_VERSION };
    assert.equal((await call(student.cookie, "POST", "/api/consent", cookieConsent)).status, 201);

    const path = "/api/admin/consent-logs";
    for (const outsider of [student, advisor, developer]) assert.equal((await call(outsider.cookie, "GET", path)).status, 403);
    const health = await call(admin.cookie, "GET", `${path}?kind=health&search=${encodeURIComponent(student.name)}`);
    assert.deepEqual(health.data.logs.map(({ granted }: { granted: boolean }) => granted), [true, false, true]);
    const cookie = await call(admin.cookie, "GET", `${path}?kind=cookie&search=${encodeURIComponent(student.name)}`);
    assert.equal(cookie.data.total, 1);
    assert.equal(cookie.data.logs[0].status, "necessary_only");
    assert.equal(cookie.data.logs[0].owner.name, student.name);
    assert.equal((await call(admin.cookie, "GET", `${path}?kind=other`)).status, 400);
  });

  await t.test("อีเมลประกาศส่งแยกคนเฉพาะกลุ่ม ปิดบัญชีแล้วไม่ได้รับ และส่งซ้อนกันไม่ได้", async () => {
    const closed = await signUp("Closed", Role.STUDENT, 7);
    await prisma.user.update({ where: { id: closed.id }, data: { isActive: false } });
    const path = "/api/admin/email-blasts";
    const blast = { audience: "year-7", subject: `ประกาศ ${key}`, body: "เรียนนักศึกษา\n\n<b>ทดสอบ</b>" };
    assert.equal((await call(developer.cookie, "POST", path, blast)).status, 403);
    assert.equal((await call(admin.cookie, "POST", path, { ...blast, audience: "year-0" })).status, 400);
    const preview = await call(admin.cookie, "GET", `${path}/recipients?audience=year-7`);
    const both = await Promise.all([call(admin.cookie, "POST", path, blast), call(admin.cookie, "POST", path, blast)]);
    // คำขอที่สองต้องรอหรือถูกปฏิเสธ ถ้ารอบแรกส่งจบก่อนจึงเริ่มรอบใหม่ได้
    assert.ok(both.some(({ status }) => status === 202));
    assert.ok(both.every(({ status }) => status === 202 || status === 409));
    const rounds = both.filter(({ status }) => status === 202).length;
    const arrived = () => mails.filter(({ subject }) => subject === blast.subject);
    for (let wait = 0; wait < 60 && arrived().length < preview.data.recipients * rounds; wait++) await sleep(50);
    assert.equal(arrived().filter(({ to }) => to === student.email).length, rounds);
    assert.equal(arrived().some(({ to }) => [closed.email, admin.email, advisor.email].includes(to)), false);
    assert.doesNotMatch(arrived()[0].html ?? "", /<b>/);
    let history = await call(admin.cookie, "GET", path);
    for (let wait = 0; wait < 40 && history.data.blasts[0].status !== "COMPLETED"; wait++) {
      await sleep(50);
      history = await call(admin.cookie, "GET", path);
    }
    assert.equal(history.data.blasts[0].sentCount, preview.data.recipients);
    assert.equal(history.data.blasts[0].failedCount, 0);
    assert.equal(history.data.blasts[0].actorName, admin.name);

    const running = await prisma.emailBlast.create({ data: { subject: "กำลังส่ง", body: "x", audience: "students", recipientCount: 1, actorUserId: admin.id } });
    assert.equal((await call(admin.cookie, "POST", path, blast)).status, 409);
    await prisma.emailBlast.delete({ where: { id: running.id } });
    process.env.EMAIL_PROVIDER = "disabled";
    assert.equal((await call(admin.cookie, "POST", path, blast)).status, 503);
    process.env.EMAIL_PROVIDER = "http";
  });

  await t.test("แอดมินตั้ง SEO และ Google Analytics และตั้งเบอร์อาจารย์ในแชทเองไม่ได้แล้ว", async () => {
    const settings = "/api/admin/system/settings";
    const blank = { title: "", description: "" };
    const patch = {
      gaMeasurementId: "G-FIXTURE1",
      seoPages: { "/": { title: "ชื่อหน้าแรก", description: "คำอธิบาย" }, "/activities": blank, "/videos": blank },
    };
    assert.equal((await call(developer.cookie, "PATCH", settings, patch)).status, 403);
    assert.equal((await call(admin.cookie, "PATCH", settings, { gaMeasurementId: "x" })).status, 400);
    assert.equal((await call(admin.cookie, "PATCH", settings, { counselorPhone: "043-000-000" })).status, 400);
    assert.equal((await call(admin.cookie, "PATCH", settings, patch)).status, 200);
    const open = await call("", "GET", "/api/site-settings/public");
    assert.equal(open.data.gaMeasurementId, "G-FIXTURE1");
    assert.equal(open.data.seoPages["/"].title, "ชื่อหน้าแรก");
  });

  await t.test("แชท AI ส่งเบอร์ที่ปรึกษาของนักศึกษาคนนั้น และผู้เชี่ยวชาญที่สุ่มจากคนที่มีเบอร์", async () => {
    const personas = "/api/student/chat/personas";
    const contacts = async (person: Person) => (await call(person.cookie, "GET", personas)).data.supportContacts;
    const specialists = [await signUp("Specialist One", Role.MENTAL_HEALTH), await signUp("Specialist Two", Role.MENTAL_HEALTH)];
    assert.deepEqual(await contacts(student), { advisors: [], specialist: null });
    assert.equal((await call(advisor.cookie, "GET", personas)).status, 403);

    const assignment = await prisma.studentAdvisorAssignment.create({ data: { studentId: student.id, advisorId: advisor.id } });
    for (const [person, phone] of [[advisor, "0810000001"], [specialists[0]!, "0820000001"], [specialists[1]!, "0820000002"]] as const) {
      assert.equal((await call(person.cookie, "PATCH", "/api/auth/profile", { phone })).status, 200);
    }
    const seen = new Set<string>();
    // โอกาสสุ่มได้คนเดิมทั้ง 30 ครั้งต่ำกว่า 1 ในห้าร้อยล้าน
    for (let round = 0; round < 30; round += 1) {
      const result = await contacts(student);
      assert.deepEqual(result.advisors, [{ name: advisor.name, phone: "0810000001" }]);
      seen.add(result.specialist.phone);
    }
    assert.deepEqual([...seen].sort(), ["0820000001", "0820000002"]);
    const unassigned = await signUp("Unassigned", Role.STUDENT, 1);
    const { data: { version } } = await call(unassigned.cookie, "GET", "/api/student/me/health-consent");
    assert.equal((await call(unassigned.cookie, "PUT", "/api/student/me/health-consent", { version, granted: true })).status, 200);
    assert.deepEqual((await contacts(unassigned)).advisors, []);

    // ปิดบัญชีหรือยกเลิกการมอบหมายแล้วต้องไม่แสดงเบอร์
    await prisma.studentAdvisorAssignment.delete({ where: { id: assignment.id } });
    await prisma.user.updateMany({ where: { id: { in: specialists.map(({ id }) => id) } }, data: { isActive: false } });
    assert.deepEqual(await contacts(student), { advisors: [], specialist: null });
    await prisma.auditLog.deleteMany({ where: { action: "account.profile.update", actorUserId: { in: [advisor.id, ...specialists.map(({ id }) => id)] } } });
  });

  await t.test("ลิงก์วิดีโอสอนใช้งานและส่วนของหน้าแรกตั้งได้โดยแอดมินเท่านั้น", async () => {
    const settings = "/api/admin/system/settings";
    const patch = { advisorGuideUrl: "https://video.invalid/advisor", hiddenHomeSections: ["videos"] };
    assert.equal((await call(advisor.cookie, "PATCH", settings, patch)).status, 403);
    assert.equal((await call(admin.cookie, "PATCH", settings, { advisorGuideUrl: "http://video.invalid" })).status, 400);
    assert.equal((await call(admin.cookie, "PATCH", settings, { hiddenHomeSections: ["emergency"] })).status, 400);
    assert.equal((await call(admin.cookie, "PATCH", settings, patch)).status, 200);
    const { data } = await call("", "GET", "/api/site-settings/public");
    assert.deepEqual([data.advisorGuideUrl, data.mentalHealthGuideUrl, data.hiddenHomeSections], ["https://video.invalid/advisor", "", ["videos"]]);
  });

  await t.test("แอดมินอนุมัติคนที่เข้าด้วย KKU SSO ได้ครั้งเดียว และให้สิทธิ์แอดมินผ่านทางนี้ไม่ได้", async () => {
    const access = "/api/admin/access-requests";
    const ask = async (fields: Partial<Prisma.AccessRequestUncheckedCreateInput>) =>
      (await prisma.accessRequest.create({ data: { ssoIssuer: accessIssuer, ssoSubject: randomUUID(), name: `${key} Applicant`, ...fields } })).id;
    const email = `${randomUUID()}@test.invalid`;
    const newcomer = await ask({ email, studentId: "9900000011" });
    const staff = await ask({ employeeId: `T-${key}` });
    const known = await ask({ email: student.email.toUpperCase() });

    for (const person of [student, advisor, developer]) {
      assert.equal((await call(person.cookie, "GET", access)).status, 403);
      assert.equal((await call(person.cookie, "PATCH", `${access}/${newcomer}`, { status: "REJECTED", reason: "x" })).status, 403);
    }
    const list = await call(admin.cookie, "GET", access);
    assert.equal(list.status, 200);
    assert.ok(list.data.requests.some((request: { id: string }) => request.id === newcomer));
    assert.doesNotMatch(JSON.stringify(list.data), /ssoSubject|ssoIssuer/);

    const studentInput = { status: "APPROVED", role: "STUDENT", name: `${key} Newcomer`, studentId: "990000001-1", studyYear: 1, section: "1" };
    for (const invalid of [
      { status: "APPROVED", role: "ADMIN", name: "Somebody" }, { ...studentInput, studyYear: 8 }, { ...studentInput, section: " " }, { ...studentInput, studentId: "123" },
      { ...studentInput, additionalRoles: ["ADMIN"] }, { status: "REJECTED" }, { status: "PENDING" },
    ]) assert.equal((await call(admin.cookie, "PATCH", `${access}/${newcomer}`, invalid)).status, 400, JSON.stringify(invalid));

    const decisions = await Promise.all([1, 2].map(() => call(admin.cookie, "PATCH", `${access}/${newcomer}`, studentInput)));
    assert.deepEqual(decisions.map(({ status }) => status).sort(), [200, 409]);
    const created = await prisma.user.findMany({ where: { ssoIssuer: accessIssuer } });
    userIds.push(...created.map(({ id }) => id));
    assert.equal(created.length, 1);
    assert.deepEqual([created[0].role, created[0].additionalRoles, created[0].studentId, created[0].studyYear, created[0].email, created[0].password],
      [Role.STUDENT, [], "990000001-1", 1, email, null]);

    // อีเมลซ้ำกับบัญชีเดิมต้องไม่สร้างบัญชี และคำขอยังรออยู่
    const duplicate = await call(admin.cookie, "PATCH", `${access}/${known}`, { status: "APPROVED", role: "ADVISOR", name: "Duplicate Person" });
    assert.equal(duplicate.status, 409);
    assert.equal((await prisma.accessRequest.findUniqueOrThrow({ where: { id: known } })).status, "PENDING");

    // ปฏิเสธแล้วกลับมาอนุมัติได้
    assert.equal((await call(admin.cookie, "PATCH", `${access}/${staff}`, { status: "REJECTED", reason: "ไม่ใช่บุคลากรคณะ" })).status, 200);
    assert.equal((await call(admin.cookie, "PATCH", `${access}/${staff}`, { status: "REJECTED", reason: "ซ้ำ" })).status, 409);
    assert.equal((await call(admin.cookie, "PATCH", `${access}/${staff}`, { status: "APPROVED", role: "ADVISOR", name: `${key} Teacher` })).status, 200);
    const teacher = await prisma.user.findFirstOrThrow({ where: { ssoIssuer: accessIssuer, role: Role.ADVISOR } });
    userIds.push(teacher.id);
    assert.equal(teacher.employeeId, `T-${key}`);

    assert.equal((await call(admin.cookie, "GET", `${access}/pending-count`)).data.pending >= 1, true);
    for (let wait = 0; wait < 20 && !mails.some((mail) => mail.to === email); wait += 1) await sleep(50);
    const mail = mails.find((item) => item.to === email);
    assert.ok(mail);
    assert.doesNotMatch(mail.text, /STUDENT|990000001/);
    assert.equal((await audits("admin.access-request.approve")).length, 2);
    assert.doesNotMatch(JSON.stringify(await audits("admin.access-request.reject")), /ไม่ใช่บุคลากรคณะ/);
  });

  await t.test("นักศึกษาเห็นผลประเมินย้อนหลังของตนเท่านั้น", async () => {
    assert.equal((await call("", "GET", "/api/student/surveys/results")).status, 401);
    assert.equal((await call(advisor.cookie, "GET", "/api/student/surveys/results")).status, 403);
    assert.deepEqual((await call(student.cookie, "GET", "/api/student/surveys/results")).data, { results: [] });
  });

  await t.test("คำขอปรึกษาอาจารย์แจ้งงานพัฒนานักศึกษาด้วย และปิดเองเมื่อคำขอจบ", async () => {
    await prisma.studentAdvisorAssignment.create({ data: { studentId: student.id, advisorId: advisor.id } });
    const made = await call(student.cookie, "POST", "/api/student/consultation-requests", {
      teacherId: advisor.id, teacherKind: "ADVISOR", topic: "สุขภาพใจและความเครียด", preferredChannel: "ONLINE", note: "รายละเอียดลับ",
    });
    assert.equal(made.status, 201, JSON.stringify(made.data));
    const inbox = await call(developer.cookie, "GET", "/api/alerts/me");
    const notice = inbox.data.alerts.find(({ sourceId }: { sourceId: string }) => sourceId === made.data.request.id);
    assert.equal(notice.sourceType, "ConsultationNotice");
    assert.match(notice.message, new RegExp(advisor.name));
    assert.doesNotMatch(JSON.stringify(notice), /สุขภาพใจ|รายละเอียดลับ/);
    const staffMail = () => mails.filter(({ to }) => to === developer.email);
    for (let wait = 0; wait < 60 && !staffMail().length; wait++) await sleep(50);
    assert.equal(staffMail().length, 1);
    assert.doesNotMatch(JSON.stringify(staffMail()), new RegExp(key));

    const { followUpConsultations } = await import("../src/lib/consultation-reminder");
    const state = async () => (await prisma.alert.findUniqueOrThrow({ where: { id: notice.id } })).status;
    await followUpConsultations();
    assert.equal(await state(), "OPEN");
    const cancelled = await call(student.cookie, "POST", `/api/student/consultation-requests/${made.data.request.id}/cancel`, { reason: "x" });
    assert.equal(cancelled.status, 400);
    await prisma.consultationRequest.update({ where: { id: made.data.request.id }, data: { status: "ACCEPTED" } });
    await followUpConsultations();
    assert.equal(await state(), "CLOSED");
  });

  await t.test("สื่อหน้าเว็บ แบบประเมินบริการ และโปรไฟล์มี Audit Log โดยไม่เก็บเนื้อหา", async () => {
    const base = "/api/student-development";
    const video = await call(developer.cookie, "POST", `${base}/site-media`, {
      slot: "HOME_VIDEO", title: `คลิป ${key}`, href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", isActive: false,
    });
    assert.equal(video.status, 201, JSON.stringify(video.data));
    const id = video.data.item.id;
    assert.equal((await call(developer.cookie, "PUT", `${base}/site-media/${id}`, { title: `คลิปใหม่ ${key}` })).status, 200);
    assert.equal((await call(developer.cookie, "PUT", `${base}/site-media/reorder`, { slot: "HOME_VIDEO", orderedIds: [id] })).status, 200);
    assert.equal((await call(developer.cookie, "DELETE", `${base}/site-media/${id}`)).status, 200);
    for (const action of ["create", "update", "reorder", "delete"]) {
      const [entry] = await audits(`site-media.${action}`);
      assert.equal(entry?.actorUserId, developer.id, action);
      assert.doesNotMatch(entry.description ?? "", new RegExp(key));
    }

    const draft = { title: `แบบ ${key}`, description: "", questions: ["พอใจหรือไม่"], audienceRoles: ["STUDENT"], collectComment: true };
    const form = await call(developer.cookie, "POST", `${base}/service-evaluations`, draft);
    assert.equal(form.status, 201, JSON.stringify(form.data));
    assert.equal((await audits("service-evaluation.create"))[0].entityId, form.data.id);
    const { revision } = await prisma.serviceEvaluation.findUniqueOrThrow({ where: { id: form.data.id } });
    assert.equal((await call(developer.cookie, "PATCH", `${base}/service-evaluations/${form.data.id}/status`, { action: "publish", revision })).status, 204);
    const comment = `ความเห็น ${key}`;
    assert.equal((await call(student.cookie, "POST", `/api/service-evaluations/${form.data.id}/responses?role=STUDENT`, { scores: [5], comment })).status, 204);
    assert.equal((await audits("service-evaluation.status"))[0].actorUserId, developer.id);
    // บันทึกว่ามีคนตอบ แต่ต้องโยงกลับไปหาผู้ตอบหรือความเห็นไม่ได้
    const [response] = await audits("service-evaluation.respond");
    assert.equal(response.entityId, form.data.id);
    assert.deepEqual([response.actorUserId, response.ipAddress], [null, null]);
    assert.doesNotMatch(JSON.stringify(response), new RegExp(`${key}|${student.id}`));

    assert.equal((await call(student.cookie, "PATCH", "/api/auth/profile", { phone: "0812345678" })).status, 200);
    const [profile] = await audits("account.profile.update");
    assert.equal(profile.actorUserId, student.id);
    assert.match(profile.description ?? "", /phone=set/);
    assert.doesNotMatch(profile.description ?? "", /0812345678/);
  });
});
