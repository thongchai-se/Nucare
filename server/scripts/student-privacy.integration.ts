import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { validateTestDatabaseEnvironment } from "./test-database-env";

/** ตรวจความยินยอม การส่งออก และการลบบัญชีที่ปิดครบกำหนดจาก Express พร้อม PostgreSQL สำหรับทดสอบเท่านั้น */
async function main() {
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.ENABLE_DEFAULT_USER_SEED = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.AUTH_RATE_LIMIT_MAX = "50";
  process.env.EMAIL_PROVIDER = "console";
  process.env.CHAT_PROVIDER = "mock";
  process.env.STUDENT_AI_CHAT_ENABLED = "true";
  const uploadRoot = await mkdtemp(path.join(tmpdir(), "nucare-privacy-test-"));
  process.env.UPLOADS_DIR = uploadRoot;
  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { uploadOwnerKey } = await import("../src/lib/upload-storage");
  const { welfareStatusUpdateWhere } = await import("../src/lib/student-development-welfare-note");
  const { purgeExpiredStudentAccounts } = await import("../src/lib/student-erasure");
  const { accountRetentionCutoff } = await import("../src/lib/account-retention");
  const { writeTrafficLog } = await import("../src/lib/traffic-log");
  const { requireHealthDataConsentForWrite, HealthDataConsentRequiredError } = await import("../src/lib/health-data-consent");
  const http = app.listen(0, "127.0.0.1");
  const fixtureIds: string[] = [];
  const requestIds: string[] = [];
  const trafficIds: string[] = [];
  const auditBefore = new Date();

  try {
    await once(http, "listening");
    const address = http.address();
    assert.ok(address && typeof address !== "string");
    const origin = `http://127.0.0.1:${address.port}`;
    const request = async (method: string, endpoint: string, expected: number, cookie = "", body?: object) => {
      const res = await fetch(origin + endpoint, {
        method, headers: { cookie, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      assert.equal(res.status, expected, `${method} ${endpoint}`);
      return res;
    };
    const credential = randomUUID();
    const privacyStudentId = String(Date.now()).slice(-9) + "-" + String(Math.floor(Math.random() * 10));
    const password = await bcrypt.hash(credential, 4);
    const account = async (role: Role) => {
      const fixture = await prisma.user.create({
        data: { role, name: "Student Privacy Fixture", email: `${randomUUID()}@test.invalid`, password },
      });
      fixtureIds.push(fixture.id);
      const loggedIn = await request("POST", "/api/auth/login", 200, "", { identifier: fixture.email!, password: credential });
      return { id: fixture.id, email: fixture.email, cookie: loggedIn.headers.getSetCookie().map((part) => part.split(";", 1)[0]).join("; ") };
    };

    const student = await account(Role.STUDENT);
    const other = await account(Role.STUDENT);
    const admin = await account(Role.ADMIN);
    const advisor = await account(Role.ADVISOR);
    const specialist = await account(Role.MENTAL_HEALTH);
    const replacement = await account(Role.MENTAL_HEALTH);
    const previousCoordinator = await account(Role.STUDENT_DEVELOPMENT);
    const nextCoordinator = await account(Role.STUDENT_DEVELOPMENT);
    const consentPath = "/api/student/me/health-consent";
    const exportPath = "/api/student/me/data-export";
    const startPath = "/api/student/surveys/start";
    const chatPath = "/api/student/chat";
    const message = { personaId: "peer-female", content: "ข้อความสังเคราะห์สำหรับทดสอบ" };

    await request("GET", exportPath, 401);
    await request("GET", exportPath, 403, advisor.cookie);
    await request("GET", "/api/student/me/erasure-request", 404, student.cookie);
    await request("GET", "/api/admin/erasure-requests", 404, admin.cookie);
    const check = await (await request("GET", consentPath, 200, student.cookie)).json();
    assert.equal(check.granted, false);
    const missingConsent = await request("GET", startPath, 403, student.cookie);
    assert.equal((await missingConsent.json()).code, "HEALTH_DATA_CONSENT_REQUIRED");
    assert.equal((await (await request("POST", chatPath, 403, student.cookie, message)).json()).code, "HEALTH_DATA_CONSENT_REQUIRED");
    await request("PUT", consentPath, 409, student.cookie, { version: "old", granted: true });
    await request("PUT", consentPath, 400, student.cookie, { version: check.version, granted: true, studentId: other.id });
    await request("PUT", consentPath, 200, student.cookie, { version: check.version, granted: true });
    await request("GET", startPath, 200, student.cookie);
    await request("POST", chatPath, 200, student.cookie, message);
    await request("PUT", consentPath, 200, student.cookie, { version: check.version, granted: false });
    await request("GET", startPath, 403, student.cookie);
    await request("POST", chatPath, 403, student.cookie, message);
    await assert.rejects(prisma.$transaction((tx) => requireHealthDataConsentForWrite(tx, student.id)),
      HealthDataConsentRequiredError);

    const sos = await prisma.emergencyCase.create({
      data: { studentId: student.id, reportedByUserId: student.id, summary: "Private SOS text" },
    });
    const sosPath = "/api/mental-health/emergency-cases/" + sos.id + "/status";
    const inProgress = { status: "IN_PROGRESS" };
    await request("PATCH", sosPath, 200, specialist.cookie, inProgress);
    await prisma.auditLog.deleteMany({ where: { entityType: "EmergencyCase", entityId: sos.id } });
    await request("PATCH", sosPath, 403, replacement.cookie, { status: "RESOLVED" });
    assert.equal((await prisma.emergencyCase.findUniqueOrThrow({ where: { id: sos.id } })).ownerUserId, specialist.id);
    await prisma.user.delete({ where: { id: specialist.id } });
    assert.equal((await prisma.emergencyCase.findUniqueOrThrow({ where: { id: sos.id } })).ownerUserId, null);
    const takeover = await (await request("PATCH", sosPath, 200, replacement.cookie, inProgress)).json();
    assert.equal(takeover.emergencyCase.summary, "Private SOS text");
    assert.equal(await prisma.auditLog.count({ where: {
      entityId: sos.id, actorUserId: replacement.id, description: { startsWith: "status=IN_PROGRESS op=takeover" },
    } }), 1);

    const welfare = await prisma.caseReferral.create({ data: {
      studentId: student.id, target: "STUDENT_DEVELOPMENT", status: "ACCEPTED",
      acceptedByUserId: previousCoordinator.id, reason: "Private welfare reason",
    } });
    const previousClose = welfareStatusUpdateWhere(welfare.id, welfare.status, previousCoordinator.id);
    await request("POST", "/api/student-development/referrals/" + welfare.id + "/claim", 200, nextCoordinator.cookie);
    assert.equal((await prisma.caseReferral.updateMany({ where: previousClose, data: { status: "CLOSED" } })).count, 0);
    const welfarePath = "/api/student-development/referrals/" + welfare.id + "/status";
    const closeWelfare = { status: "CLOSED", closedReason: "Private closure reason" };
    await request("PATCH", welfarePath, 403, previousCoordinator.cookie, closeWelfare);
    await request("PATCH", welfarePath, 200, nextCoordinator.cookie, closeWelfare);

    await prisma.consultationRequest.createMany({ data: [
      { studentId: student.id, teacherId: advisor.id, topic: "My synthetic request", advisorNote: "Private staff text" },
      { studentId: other.id, teacherId: advisor.id, topic: "Someone else's synthetic request" },
    ] });
    await prisma.caseReferral.createMany({ data: [
      { studentId: student.id, requestedSpecialistId: replacement.id, target: "COUNSELING_CENTER",
        reason: "นักศึกษาขอปรึกษาผู้เชี่ยวชาญ", studentRequestNote: "My specialist note", staffNote: "Private specialist note" },
      { studentId: student.id, advisorId: advisor.id, target: "COUNSELING_CENTER", reason: "Staff-initiated referral" },
      { studentId: other.id, requestedSpecialistId: replacement.id, target: "COUNSELING_CENTER",
        reason: "นักศึกษาขอปรึกษาผู้เชี่ยวชาญ", studentRequestNote: "Someone else's specialist note" },
    ] });
    const room = await prisma.openConsultationRoom.create({ data: {
      studentId: student.id, specialistId: replacement.id, mode: "ANONYMOUS", expiresAt: new Date(Date.now() + 60_000),
    } });
    await prisma.openConsultationMessage.createMany({ data: [
      { roomId: room.id, sequence: 1, author: "STUDENT", clientMessageId: randomUUID(), body: "My open message" },
      { roomId: room.id, sequence: 2, author: "SPECIALIST", clientMessageId: randomUUID(), body: "Private open message" },
    ] });
    const download = await request("GET", exportPath, 200, student.cookie);
    assert.match(download.headers.get("content-disposition") ?? "", /^attachment;/);
    assert.equal(download.headers.get("cache-control"), "no-store");
    const data = await download.json();
    assert.equal(data.profile.email, student.email);
    assert.deepEqual(data.consents.healthData.map(({ granted }: { granted: boolean }) => granted), [true, false]);
    assert.equal(data.consultationRequests.length, 1);
    assert.equal(data.consultationRequests[0].topic, "My synthetic request");
    assert.deepEqual(data.counselingRequests.map((item: { studentRequestNote: string }) => item.studentRequestNote), ["My specialist note"]);
    assert.equal(data.openConsultationRequest.id, room.id);
    assert.deepEqual(data.chatHistory.openConsultationMessages.map((item: { body: string }) => item.body), ["My open message"]);
    assert.doesNotMatch(JSON.stringify(data), /Private staff text|password|Someone else's|Private specialist note|Private open message|Staff-initiated referral/);
    await request("GET", exportPath, 200, student.cookie);
    await request("GET", exportPath, 200, student.cookie);
    await request("GET", exportPath, 429, student.cookie);

    const ownerFolder = path.join(uploadRoot, "profiles", uploadOwnerKey(student.id));
    await mkdir(ownerFolder, { recursive: true });
    const file = path.join(ownerFolder, "fixture-profile.json");
    await writeFile(file, "{}");
    assert.equal(await prisma.auditLog.count({ where: { actorUserId: student.id, action: "student.data-export.download" } }), 3);
    const exactAudit = await prisma.auditLog.findFirstOrThrow({ where: { actorUserId: student.id, action: "student.data-export.download" } });

    const traffic = await prisma.trafficLog.create({ data: {
      actorUserId: student.id, ipAddress: "192.0.2.10", userAgent: "Fixture Agent", method: "GET",
      path: "/api/test/" + encodeURIComponent(student.email!), statusCode: 200,
    } });
    const referenceTraffic = await prisma.trafficLog.create({ data: {
      actorUserId: advisor.id, method: "GET", path: "/api/test/" + student.id, statusCode: 200,
    } });
    trafficIds.push(traffic.id, referenceTraffic.id);

    const closeAccount = (id: string, deactivatedAt: Date | null) =>
      prisma.user.update({ where: { id }, data: { isActive: false, deactivatedAt } });
    const cutoff = accountRetentionCutoff();
    const exists = async (id: string) => (await prisma.user.count({ where: { id } })) === 1;
    const closeBody = (status: string) => ({
      studentId: privacyStudentId, name: "Student Privacy Fixture", email: other.email, studyYear: 4, section: "1", status,
    });
    // ปิดผ่าน API แล้วบันทึกซ้ำต้องไม่เลื่อนวันปิด ส่วนการเปิดใหม่ต้องล้างวันปิด
    await request("PUT", "/api/admin/students/" + other.id, 200, admin.cookie, closeBody("inactive"));
    const closedAt = (await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).deactivatedAt;
    assert.ok(closedAt);
    await request("PUT", "/api/admin/students/" + other.id, 200, admin.cookie, closeBody("inactive"));
    assert.deepEqual((await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).deactivatedAt, closedAt);
    const roster = async (status: string) =>
      (await (await request("GET", "/api/admin/roster?directory=students&status=" + status + "&search=" + privacyStudentId, 200, admin.cookie)).json()).users;
    assert.equal((await roster("inactive"))[0].deletionDate.slice(0, 4), String(closedAt.getUTCFullYear() + 2));
    assert.equal((await roster("expiring")).length, 0);

    // ยังไม่ครบกำหนด ไม่มีวันปิด และยังมีเคสค้าง ต้องไม่ถูกลบ
    await closeAccount(student.id, new Date(cutoff.getTime() + 60_000));
    await purgeExpiredStudentAccounts(prisma, cutoff);
    assert.ok(await exists(student.id));
    await closeAccount(student.id, null);
    await purgeExpiredStudentAccounts(prisma, cutoff);
    assert.ok(await exists(student.id));
    await closeAccount(student.id, cutoff);
    await purgeExpiredStudentAccounts(prisma, cutoff);
    assert.ok(await exists(student.id));
    await prisma.user.update({ where: { id: other.id }, data: { deactivatedAt: cutoff } });
    assert.equal((await roster("expiring")).length, 1);
    await request("PUT", "/api/admin/students/" + other.id, 200, admin.cookie, closeBody("active"));
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).deactivatedAt, null);

    await prisma.consultationRequest.updateMany({ where: { studentId: student.id }, data: { status: "CLOSED" } });
    await prisma.caseReferral.updateMany({ where: { studentId: student.id }, data: { status: "CLOSED" } });
    await prisma.emergencyCase.updateMany({ where: { studentId: student.id }, data: { status: "RESOLVED" } });
    assert.equal(await purgeExpiredStudentAccounts(prisma, cutoff), 1);
    const anonymizedTraffic = await prisma.trafficLog.findUniqueOrThrow({ where: { id: traffic.id } });
    assert.equal(anonymizedTraffic.actorUserId, null);
    assert.equal(anonymizedTraffic.ipAddress, null);
    assert.equal(anonymizedTraffic.userAgent, null);
    assert.equal(anonymizedTraffic.path, "/subject-erased");
    const anonymizedReference = await prisma.trafficLog.findUniqueOrThrow({ where: { id: referenceTraffic.id } });
    assert.equal(anonymizedReference.actorUserId, advisor.id);
    assert.equal(anonymizedReference.path, "/subject-erased");
    await writeTrafficLog({ actorUserId: student.id, method: "GET", path: "/api/test/" + student.id, statusCode: 200 });
    assert.equal(await prisma.trafficLog.count({ where: { actorUserId: student.id } }), 0);
    await request("GET", consentPath, 401, student.cookie);
    assert.equal(await prisma.user.count({ where: { id: student.id } }), 0);
    assert.equal(await prisma.consultationRequest.count({ where: { studentId: student.id } }), 0);
    assert.equal(await prisma.healthDataConsent.count({ where: { studentId: student.id } }), 0);
    const record = await prisma.erasureRequest.findFirstOrThrow({ where: { createdAt: { gte: auditBefore } }, orderBy: { createdAt: "desc" } });
    requestIds.push(record.id);
    assert.equal(record.profileCleanupKey, null);
    assert.equal(record.studentId, null);
    assert.equal(record.reason, null);
    assert.equal(record.status, "APPROVED");
    const survivingAudit = await prisma.auditLog.findUniqueOrThrow({ where: { id: exactAudit.id } });
    assert.equal(survivingAudit.actorUserId, null);
    assert.equal(survivingAudit.ipAddress, null);
    assert.equal(survivingAudit.description, "subject_erased");
    await assert.rejects(readFile(file), { code: "ENOENT" });
    assert.equal(await prisma.user.count({ where: { id: other.id } }), 1);

    console.info("Student privacy integration passed");
  } finally {
    await new Promise<void>((resolve, reject) => http.close((error) => error ? reject(error) : resolve()));
    await prisma.auditLog.deleteMany({
      where: { createdAt: { gte: auditBefore }, OR: [{ actorUserId: { in: fixtureIds } }, { entityId: { in: requestIds } }] },
    });
    await prisma.erasureRequest.deleteMany({ where: { id: { in: requestIds } } });
    await prisma.trafficLog.deleteMany({ where: { id: { in: trafficIds } } });
    // คำขอปรึกษาและเคสอ้างถึงเจ้าหน้าที่ จึงต้องลบก่อนบัญชี
    await prisma.consultationRequest.deleteMany({ where: { studentId: { in: fixtureIds } } });
    await prisma.caseReferral.deleteMany({ where: { studentId: { in: fixtureIds } } });
    await prisma.user.deleteMany({ where: { id: { in: fixtureIds } } });
    await prisma.$disconnect();
    await rm(uploadRoot, { recursive: true, force: true });
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
