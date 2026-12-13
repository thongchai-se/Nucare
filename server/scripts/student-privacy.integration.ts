import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { validateTestDatabaseEnvironment } from "./test-database-env";

/** ตรวจความยินยอม การส่งออก และการอนุมัติลบจาก Express พร้อม PostgreSQL สำหรับทดสอบเท่านั้น */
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
    const erasurePath = "/api/student/me/erasure-request";
    const exportPath = "/api/student/me/data-export";
    const adminPath = "/api/admin/erasure-requests";
    const startPath = "/api/student/surveys/start";
    const chatPath = "/api/student/chat";
    const message = { personaId: "peer-female", content: "ข้อความสังเคราะห์สำหรับทดสอบ" };

    await request("GET", exportPath, 401);
    await request("GET", exportPath, 403, advisor.cookie);
    await request("GET", adminPath, 403, student.cookie);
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
      entityId: sos.id, actorUserId: replacement.id, description: "status=IN_PROGRESS op=takeover",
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
        reason: "นิสิตขอปรึกษาผู้เชี่ยวชาญ", studentRequestNote: "My specialist note", staffNote: "Private specialist note" },
      { studentId: student.id, advisorId: advisor.id, target: "COUNSELING_CENTER", reason: "Staff-initiated referral" },
      { studentId: other.id, requestedSpecialistId: replacement.id, target: "COUNSELING_CENTER",
        reason: "นิสิตขอปรึกษาผู้เชี่ยวชาญ", studentRequestNote: "Someone else's specialist note" },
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
    const rejected = await request("POST", erasurePath, 201, other.cookie, { reason: "Synthetic review refusal" });
    const rejectedId = (await rejected.json()).request.id as string;
    requestIds.push(rejectedId);
    await request("PATCH", `${adminPath}/${rejectedId}`, 200, admin.cookie, { status: "REJECTED", reason: "Synthetic decision" });
    const rejectedStatus = await (await request("GET", erasurePath, 200, other.cookie)).json();
    assert.equal(rejectedStatus.request.status, "REJECTED");

    const submitted = await request("POST", erasurePath, 201, student.cookie, { reason: "Synthetic deletion request" });
    const requestId = (await submitted.json()).request.id as string;
    requestIds.push(requestId);
    await request("POST", erasurePath, 409, student.cookie, { reason: "Duplicate" });
    const reviewList = await (await request("GET", adminPath, 200, admin.cookie)).json();
    assert.ok(reviewList.requests.some(({ id }: { id: string }) => id === requestId));
    assert.equal(await prisma.auditLog.count({ where: { actorUserId: student.id, action: "student.data-export.download" } }), 3);
    const exactAudit = await prisma.auditLog.findFirstOrThrow({ where: { actorUserId: student.id, action: "student.erasure.request" } });

    await request("PATCH", `${adminPath}/${requestId}`, 403, advisor.cookie, { status: "APPROVED" });
    const traffic = await prisma.trafficLog.create({ data: {
      actorUserId: student.id, ipAddress: "192.0.2.10", userAgent: "Fixture Agent", method: "GET",
      path: "/api/test/" + encodeURIComponent(student.email!), statusCode: 200,
    } });
    const referenceTraffic = await prisma.trafficLog.create({ data: {
      actorUserId: advisor.id, method: "GET", path: "/api/test/" + student.id, statusCode: 200,
    } });
    trafficIds.push(traffic.id, referenceTraffic.id);
    const approval = await (await request("PATCH", adminPath + "/" + requestId, 200, admin.cookie, { status: "APPROVED" })).json();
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
    assert.equal(approval.filesPending, false);
    await request("GET", consentPath, 401, student.cookie);
    await request("PATCH", `${adminPath}/${requestId}`, 409, admin.cookie, { status: "APPROVED" });
    assert.equal(await prisma.user.count({ where: { id: student.id } }), 0);
    assert.equal(await prisma.consultationRequest.count({ where: { studentId: student.id } }), 0);
    assert.equal(await prisma.healthDataConsent.count({ where: { studentId: student.id } }), 0);
    const record = await prisma.erasureRequest.findUniqueOrThrow({ where: { id: requestId } });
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
    await prisma.user.deleteMany({ where: { id: { in: fixtureIds } } });
    await prisma.$disconnect();
    await rm(uploadRoot, { recursive: true, force: true });
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
