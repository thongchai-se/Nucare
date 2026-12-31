import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import bcrypt from "bcryptjs";
import { Prisma, Role, type SiteSettings } from "@prisma/client";
import { validateTestDatabaseEnvironment } from "./test-database-env";

/** ใช้ฐานทดสอบบน local service เท่านั้นก่อน import แอปที่เปิด Prisma */
function configureIntegrationEnvironment(): void {
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.ENABLE_DEFAULT_USER_SEED = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.EMAIL_PROVIDER = "console";
  process.env.CHAT_PROVIDER = "mock";
  process.env.EXECUTIVE_DETAILS_ENABLED = "false";
  process.env.STUDENT_AI_CHAT_ENABLED = "false";
  process.env.TRUST_PROXY_HOPS = "1";
  process.env.AUTH_RATE_LIMIT_MAX = "2";
  process.env.API_WRITE_RATE_LIMIT_MAX = "200";
  process.env.CONSULTATION_REQUEST_RATE_LIMIT_MAX = "50";
  process.env.SPECIALIST_REQUEST_ESCALATION_HOURS = "8";
  process.env.HIGH_RISK_ESCALATION_HOURS = "2";
}

/** ทดสอบเส้นทางหลักและการปิดรับเคส SOS ใหม่ด้วยข้อมูลสังเคราะห์ */
async function main() {
  configureIntegrationEnvironment();
  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { HEALTH_DATA_CONSENT_VERSION } = await import("../src/lib/health-data-consent");
  const grantHealthConsent = (studentId: string) => prisma.healthDataConsent.create({
    data: { studentId, version: HEALTH_DATA_CONSENT_VERSION, granted: true },
  });
  const { SITE_SETTINGS_ID } = await import("../src/lib/site-settings");
  const { deleteSiteMediaImage } = await import("../src/lib/site-media");
  const { lockActiveAdminChanges } = await import("../src/lib/active-admin-lock");
  const { buildActiveAdminCountWhere } = await import("../src/lib/roles");
  const { listExecutiveReferralCases } = await import("../src/lib/executive-referral-cases");
  const { WELFARE_REFERRAL_LABEL } = await import("../src/lib/student-development-case-view");
  const { claimScreeningReminder, dueScreenings, recordHighRiskScreening } = await import("../src/lib/high-risk-screening-notify");
  const http = app.listen(0, "127.0.0.1");
  const fixtureIds: string[] = [];
  const rosterFixtureTag = `roster-${randomUUID()}`;
  let settingsBefore: SiteSettings | null = null;
  let announcementImageFile: string | undefined;
  const fixtureSurveyIds: string[] = [];
  try {
    await once(http, "listening");
    const address = http.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;
    const temporary = "Test-only-initial-credential";
    const password = await bcrypt.hash(temporary, 4);
    const createFixture = async (role: Role, mustChangePassword = false) => {
      const user = await prisma.user.create({
        data: { role, name: "Integration fixture", email: `${randomUUID()}@test.invalid`, password, mustChangePassword },
      });
      fixtureIds.push(user.id);
      return user;
    };
    const request = (
      path: string, cookie = "", body?: unknown, method = body === undefined ? "GET" : "POST",
      proxyAddress = "192.0.2.10",
    ) => fetch(base + path, {
      method,
      headers: { cookie, "Content-Type": "application/json", "X-Forwarded-For": proxyAddress },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const login = async (email: string | null, input: string) => {
      const response = await request("/api/auth/login", "", { identifier: email, password: input });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const cookies = response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
      assert.ok(cookies.includes("accessToken=") && cookies.includes("refreshToken="));
      return { cookies, body: await response.json() };
    };
    const student = await createFixture(Role.STUDENT, true);
    const admin = await createFixture(Role.ADMIN);
    const rejection = { identifier: student.email, password: "fixture-incorrect-password" };
    for (const expected of [401, 401, 429]) {
      assert.equal((await request("/api/auth/login", "", rejection, "POST", "192.0.2.20")).status, expected);
    }
    assert.equal((await request("/api/auth/login", "", rejection, "POST", "192.0.2.21")).status, 401);
    // บัญชีอื่นใน IP เดียวกันยังล็อกอินได้ เพราะเครือข่ายมหาวิทยาลัยใช้ IP ร่วมกัน
    assert.equal((await request(
      "/api/auth/login", "", { ...rejection, identifier: admin.email }, "POST", "192.0.2.20",
    )).status, 401);
    const initial = await login(student.email, temporary);
    assert.equal(initial.body.user.mustChangePassword, true);
    const denied = await request("/api/student/dashboard", initial.cookies);
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).code, "PASSWORD_CHANGE_REQUIRED");
    const changedPassword = "Test-only-new-credential";
    const changed = await request("/api/auth/change-password", initial.cookies, {
      currentPassword: temporary, newPassword: changedPassword,
    });
    assert.equal(changed.status, 200);
    assert.equal((await request("/api/auth/me", initial.cookies)).status, 401);
    assert.equal((await request("/api/auth/refresh", initial.cookies, {})).status, 401);
    const active = await login(student.email, changedPassword);
    assert.equal(active.body.user.mustChangePassword, false);
    const anonymousSession = await request("/api/auth/session");
    assert.equal(anonymousSession.headers.get("cache-control"), "no-store");
    assert.equal((await anonymousSession.json()).user, null);
    const anonymousDashboard = await request("/api/student/dashboard");
    assert.equal(anonymousDashboard.status, 401);
    assert.equal(anonymousDashboard.headers.get("cache-control"), "no-store");
    const dashboard = await request("/api/student/dashboard", active.cookies);
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.headers.get("cache-control"), "no-store");

    const oldCookies = active.cookies;
    const refreshes = await Promise.all([
      request("/api/auth/refresh", oldCookies, {}),
      request("/api/auth/refresh", oldCookies, {}),
    ]);
    assert.deepEqual(refreshes.map((response) => response.status).sort(), [200, 409]);
    const losingRefresh = refreshes.find((response) => response.status === 409)!;
    assert.equal(losingRefresh.headers.getSetCookie().length, 0);
    assert.equal((await losingRefresh.json()).code, "REFRESH_IN_PROGRESS");
    const retiredRefreshOnly = oldCookies.split("; ").find((value) => value.startsWith("refreshToken="));
    const sessionDuringRefresh = await request("/api/auth/session", retiredRefreshOnly);
    assert.equal(sessionDuringRefresh.status, 409);
    assert.equal(sessionDuringRefresh.headers.getSetCookie().length, 0);
    const winner = refreshes.find((response) => response.status === 200)!;
    assert.equal(winner.headers.get("cache-control"), "no-store");
    active.cookies = winner.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
    assert.equal((await request("/api/auth/me", active.cookies)).status, 200);

    assert.equal((await request("/api/student/chat/personas", active.cookies)).status, 403);
    const executive = await createFixture(Role.EXECUTIVE);
    const executiveSession = await login(executive.email, temporary);
    assert.equal((await request("/api/executive/dashboard", executiveSession.cookies)).status, 200);
    // สถิติหน้าแรกเปิดให้ผู้บริหารเท่านั้น และมีแต่ตัวเลขรวม
    const homeSummary = await request("/api/executive/home-summary", executiveSession.cookies);
    assert.equal(homeSummary.status, 200);
    assert.doesNotMatch(await homeSummary.text(), new RegExp(student.id));
    assert.equal((await request("/api/executive/home-summary", active.cookies)).status, 403);
    assert.equal((await request("/api/executive/home-summary")).status, 401);
    // รายงานตามช่วงเวลา: ผู้บริหารและผู้ดูแลระบบเท่านั้น ไม่มีข้อมูลรายบุคคล
    const periodPath = "/api/executive/period-report";
    const periodReport = await request(`${periodPath}?kind=year&value=2568&studyYear=1`, executiveSession.cookies);
    assert.equal(periodReport.status, 200);
    const periodText = await periodReport.text();
    assert.equal(JSON.parse(periodText).months.length, 12);
    assert.doesNotMatch(periodText, new RegExp(student.id));
    assert.equal((await request(`${periodPath}?kind=term&value=2569-4`, executiveSession.cookies)).status, 400);
    assert.equal((await request(`${periodPath}?kind=year&value=2569`, active.cookies)).status, 403);
    assert.equal((await request(`${periodPath}?kind=year&value=2569`)).status, 401);
    assert.equal((await request("/api/admin/reports/period?kind=year&value=2569", executiveSession.cookies)).status, 403);
    for (const endpoint of ["students", "referrals", `students/${student.id}/assessment-history`]) {
      const response = await request(`/api/executive/${endpoint}`, executiveSession.cookies);
      assert.equal(response.status, 403);
      assert.equal((await response.json()).code, "FEATURE_DISABLED");
    }

    // API แชทระหว่างผู้ใช้ถูกถอดทั้งอ่าน ส่ง และปิดห้อง
    for (const cookie of [active.cookies, executiveSession.cookies]) {
      for (const endpoint of ["peers", "sessions", "unread-count", "sessions/retired/messages"]) {
        assert.equal((await request(`/api/chat/${endpoint}`, cookie)).status, 404);
      }
      for (const endpoint of ["sessions", "sessions/retired/messages", "sessions/retired/end"]) {
        assert.equal((await request(`/api/chat/${endpoint}`, cookie, {})).status, 404);
      }
    }
    const legacyAlert = await prisma.alert.create({
      data: {
        recipientUserId: student.id,
        type: "CHAT_MESSAGE",
        priority: "LOW",
        title: "Retired feature notification",
        message: "Synthetic legacy notification",
      },
    });
    const activeAlert = await prisma.alert.create({
      data: {
        recipientUserId: student.id,
        type: "ADVISOR_FOLLOW_UP",
        priority: "LOW",
        title: "Consultation notification",
        message: "Synthetic active notification",
      },
    });
    for (const path of ["/api/alerts/me", "/api/student/dashboard"]) {
      const response = await request(path, active.cookies);
      assert.equal(response.status, 200);
      const { alerts } = await response.json();
      assert.ok(alerts.some(({ id }: { id: string }) => id === activeAlert.id));
      assert.ok(!alerts.some(({ id }: { id: string }) => id === legacyAlert.id));
    }
    for (const action of ["acknowledge", "close"]) {
      assert.equal((await request(`/api/alerts/${legacyAlert.id}/${action}`, active.cookies, {}, "PATCH")).status, 404);
    }
    assert.equal(await prisma.alert.count({ where: { id: legacyAlert.id } }), 1);

    const flags = await (await request("/api/site-settings/public")).json();
    assert.equal(flags.executiveDetailsEnabled, false);
    assert.equal(flags.studentAiChatEnabled, false);
    const recipient = await createFixture(Role.MENTAL_HEALTH);
    process.env.STUDENT_AI_CHAT_ENABLED = "true";
    await grantHealthConsent(student.id);
    const personas = await request("/api/student/chat/personas", active.cookies);
    assert.equal(personas.status, 200);
    assert.ok((await personas.json()).personas.length > 0);
    const chatPath = "/api/student/chat";
    const chatInput = { personaId: "peer-female", content: "Fixture: กังวลเรื่องสอบและอยากเล่า", intent: "listen" };
    const urgentContent = "Fixture: ไม่อยากอยู่ต่อแล้ว";
    for (const invalid of [{ ...chatInput, intent: "diagnose" }, { ...chatInput, userId: "other" }]) {
      assert.equal((await request(chatPath, active.cookies, invalid)).status, 400);
    }
    const listening = await request(chatPath, active.cookies, chatInput);
    assert.equal(listening.status, 200);
    assert.equal(listening.headers.get("cache-control"), "no-store");
    assert.equal((await listening.json()).reply.blockedReason, null);
    const planning = await request(chatPath, active.cookies, { ...chatInput, content: "Fixture: กังวลเรื่องสอบ", intent: "plan" });
    assert.equal(planning.status, 200);
    assert.match((await planning.json()).reply.content, /ทำได้ในวันนี้/);
    const blocked = await request(chatPath, active.cookies, { ...chatInput, content: "ช่วยเฉลยโจทย์นี้ให้หน่อย กังวลมาก" });
    assert.equal(blocked.status, 200);
    assert.equal((await blocked.json()).reply.blockedReason, "homework");
    const legacyGreeting = await request(`${chatPath}/memory?personaId=peer-female`, active.cookies);
    assert.equal((await legacyGreeting.json()).hasMemory, false);

    const chatEnvironmentKeys = ["CHAT_PROVIDER", "AI_API_KEY", "aiapikey", "AIAPIKEY", "KKU_GEN_BASE_URL"] as const;
    const chatEnvironment = Object.fromEntries(chatEnvironmentKeys.map((key) => [key, process.env[key]]));
    const originalFetch = globalThis.fetch;
    try {
      process.env.CHAT_PROVIDER = "kku";
      for (const key of chatEnvironmentKeys.slice(1)) process.env[key] = "";
      const unavailable = await request(chatPath, active.cookies, chatInput);
      assert.equal(unavailable.status, 503);
      assert.equal((await unavailable.json()).code, "CHAT_UNAVAILABLE");
      const urgent = await request(chatPath, active.cookies, { ...chatInput, content: urgentContent });
      assert.equal(urgent.status, 200);
      assert.equal((await urgent.json()).reply.crisisSuggested, true);
      assert.equal(await prisma.emergencyCase.count({ where: { studentId: student.id } }), 0);
      // ข้อความวิกฤตต้องมีบุคลากรรับเรื่อง และส่งซ้ำไม่สร้างแจ้งเตือนซ้อน
      const crisisWhere = { studentId: student.id, sourceType: "StudentWellnessTrend" };
      const crisisAlerts = await prisma.alert.findMany({ where: crisisWhere, include: { recipient: { select: { role: true, isActive: true } } } });
      assert.ok(crisisAlerts.length > 0);
      assert.ok(crisisAlerts.every(({ recipient }) => recipient.isActive && recipient.role !== "STUDENT"));
      assert.ok(crisisAlerts.every(({ message }) => !message.includes(urgentContent)));
      assert.equal((await request(chatPath, active.cookies, { ...chatInput, content: urgentContent })).status, 200);
      assert.equal(await prisma.alert.count({ where: crisisWhere }), crisisAlerts.length);
      process.env.AI_API_KEY = "test-only";
      process.env.KKU_GEN_BASE_URL = "https://fixture.invalid/api/v1";
      globalThis.fetch = async (url, init) => {
        if (String(url) !== "https://fixture.invalid/api/v1/chat/completions") return originalFetch(url, init);
        return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({
          reply: "เรื่องนี้ฟังดูหนักมากครับ",
          wellnessSignals: ["LONELINESS_ISOLATION", "LONELINESS_ISOLATION"],
          professionalSupportSuggested: true,
        }) } }] });
      };
      const suggested = await request(chatPath, active.cookies, { ...chatInput, content: "Fixture: ไม่ได้คุยกับใครมาหลายอาทิตย์" });
      assert.equal(suggested.status, 200);
      assert.deepEqual((await suggested.json()).reply, {
        role: "assistant", content: "เรื่องนี้ฟังดูหนักมากครับ", blockedReason: null,
        crisisSuggested: false, professionalSupportSuggested: true,
      });
      assert.equal(await prisma.alert.count({ where: crisisWhere }), crisisAlerts.length);
    } finally {
      globalThis.fetch = originalFetch;
      for (const key of chatEnvironmentKeys) {
        const previous = chatEnvironment[key];
        if (previous === undefined) delete process.env[key];
        else process.env[key] = previous;
      }
    }
    assert.deepEqual(await prisma.studentWellnessTrendHit.findMany({
      where: { studentId: student.id },
      select: { signalCode: true, source: true },
      orderBy: { signalCode: "asc" },
    }), [
      { signalCode: "ANXIETY_THEME", source: "STUDENT_CHAT" },
      { signalCode: "ANXIETY_THEME", source: "STUDENT_CHAT" },
      { signalCode: "LONELINESS_ISOLATION", source: "STUDENT_CHAT" },
      { signalCode: "SELF_HARM_CRISIS", source: "STUDENT_CHAT" },
      { signalCode: "SELF_HARM_CRISIS", source: "STUDENT_CHAT" },
    ]);
    assert.equal(await prisma.studentChatMemory.count({ where: { studentId: student.id } }), 0);
    assert.equal(await prisma.auditLog.count({ where: { actorUserId: student.id, description: { contains: "Fixture:" } } }), 0);
    process.env.STUDENT_AI_CHAT_ENABLED = "false";
    process.env.EXECUTIVE_DETAILS_ENABLED = "true";
    assert.equal((await request("/api/executive/students", executiveSession.cookies)).status, 200);
    assert.equal((await request("/api/executive/students", active.cookies)).status, 403);
    process.env.EXECUTIVE_DETAILS_ENABLED = "false";

    const replayFixture = await createFixture(Role.STUDENT);
    const original = await login(replayFixture.email, temporary);
    const rotated = await request("/api/auth/refresh", original.cookies, {});
    assert.equal(rotated.status, 200);
    const replacement = rotated.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
    const retiredToken = original.cookies.split("; ").find((value) => value.startsWith("refreshToken="))!;
    await prisma.refreshToken.update({
      where: { token: createHash("sha256").update(retiredToken.slice("refreshToken=".length)).digest("hex") },
      data: { rotatedAt: new Date(Date.now() - 60_000) },
    });
    assert.equal((await request("/api/auth/refresh", original.cookies, {})).status, 401);
    assert.equal((await request("/api/auth/refresh", replacement, {})).status, 401);

    const retiredSos = await request("/api/student/sos", active.cookies, { summary: "Synthetic SOS", requestKey: randomUUID() });
    assert.equal(retiredSos.status, 404);
    assert.equal(await prisma.emergencyCase.count({ where: { studentId: student.id } }), 0);
    assert.equal(await prisma.alert.count({ where: { studentId: student.id, type: "SOS_OPENED" } }), 0);

    const legacyCase = await prisma.emergencyCase.create({
      data: { studentId: student.id, reportedByUserId: student.id, summary: "Synthetic legacy SOS" },
    });
    const legacySosAlert = await prisma.alert.create({
      data: {
        studentId: student.id, recipientUserId: recipient.id, type: "SOS_OPENED", priority: "CRITICAL",
        title: "Legacy SOS", message: "Synthetic legacy alert", sourceType: "EmergencyCase", sourceId: legacyCase.id,
      },
    });

    const advisor = await createFixture(Role.ADVISOR);
    await prisma.studentAdvisorAssignment.create({ data: { studentId: student.id, advisorId: advisor.id } });
    const unassignedAdvisor = await createFixture(Role.ADVISOR);
    assert.equal((await request("/api/student/consultation-requests", active.cookies, {
      teacherId: unassignedAdvisor.id, topic: "การเรียนและผลการเรียน",
    })).status, 404);
    const consultation = { teacherId: advisor.id, topic: "การเรียนและผลการเรียน" };
    const requests = await Promise.all(Array.from({ length: 2 }, () =>
      request("/api/student/consultation-requests", active.cookies, consultation),
    ));
    assert.deepEqual(requests.map((response) => response.status).sort(), [201, 409]);
    assert.equal((await requests.find((response) => response.status === 409)!.json()).code, "ACTIVE_CONSULTATION");
    const savedConsultation = await prisma.consultationRequest.findMany({ where: { studentId: student.id } });
    assert.equal(savedConsultation.length, 1);
    assert.ok(savedConsultation[0].alertId);

    const [confirmed] = savedConsultation;
    const newTime = new Date(Date.now() + 3_600_000);
    const pastTime = new Date(Date.now() - 3_600_000);
    const location = "ห้องทดสอบ";
    const cancelPath = `/api/student/consultation-requests/${confirmed.id}/cancel`;
    const reason = { reason: "ตารางเวลาไม่สะดวกในช่วงนี้" };
    await prisma.consultationRequest.update({
      where: { id: confirmed.id }, data: { status: "SCHEDULED", scheduledAt: newTime, scheduleLocation: location },
    });
    const stranger = await createFixture(Role.STUDENT);
    const strangerSession = await login(stranger.email, temporary);
    await grantHealthConsent(stranger.id);
    // บัญชีสองบทบาทปรากฏในรายชื่อที่ปรึกษาเฉพาะนิสิตที่ได้รับมอบหมาย
    await prisma.user.update({ where: { id: advisor.id }, data: { additionalRoles: [Role.MENTAL_HEALTH] } });
    const getDirectory = async (cookies: string) => {
      const response = await request("/api/student/consultation-teachers", cookies);
      assert.equal(response.status, 200);
      return response.json() as Promise<{ specialistRequestEscalationHours: number; teachers: Array<{ id: string }>; specialists: Array<{ id: string }> }>;
    };
    const studentDirectory = await getDirectory(active.cookies);
    assert.equal(studentDirectory.specialistRequestEscalationHours, 8);
    assert.deepEqual(studentDirectory.teachers.map(({ id }) => id), [advisor.id]);
    assert.ok(studentDirectory.specialists.some(({ id }) => id === advisor.id));
    assert.ok(studentDirectory.specialists.some(({ id }) => id === recipient.id));
    assert.deepEqual((await getDirectory(strangerSession.cookies)).teachers, []);
    assert.equal((await request("/api/student/counseling-requests", strangerSession.cookies, {
      specialistId: unassignedAdvisor.id,
    })).status, 404);

    const specialistRequestPath = "/api/student/counseling-requests";
    const validationStudent = await createFixture(Role.STUDENT);
    const validationSession = await login(validationStudent.email, temporary);
    await grantHealthConsent(validationStudent.id);
    for (const payload of [{ preferredChannel: "ONLINE" }, { specialistId: recipient.id, preferredChannel: "MESSAGE" }]) {
      assert.equal((await request(specialistRequestPath, validationSession.cookies, payload)).status, 400);
    }
    assert.equal(await prisma.caseReferral.count({ where: { studentId: validationStudent.id } }), 0);
    for (const payload of [{ specialistId: recipient.id }, {}]) {
      const blocked = await request(specialistRequestPath, active.cookies, payload);
      assert.equal(blocked.status, 409);
      assert.equal((await blocked.json()).code, "ACTIVE_CONSULTATION");
    }
    const newSpecialistRequests = await Promise.all(Array.from({ length: 2 }, () =>
      request(specialistRequestPath, strangerSession.cookies, {
        specialistId: recipient.id, preferredChannel: "ONLINE", note: "Synthetic private note",
      })
    ));
    assert.deepEqual(newSpecialistRequests.map(({ status }) => status).sort(), [201, 409]);
    const { referral: directReferral } = await newSpecialistRequests.find(({ status }) => status === 201)!.json();
    assert.equal(directReferral.provider.id, recipient.id);
    assert.equal("email" in directReferral.provider, false);
    assert.equal(directReferral.preferredChannel, "ONLINE");
    const directRow = await prisma.caseReferral.findUniqueOrThrow({ where: { id: directReferral.id } });
    assert.equal(directRow.advisorId, null);
    assert.equal(directRow.openedToTeamAt, null);
    assert.equal(directRow.studentRequestNote, "Synthetic private note");
    assert.equal(directRow.studentRequestChannel, "ONLINE");
    assert.deepEqual(await prisma.alert.findMany({
      where: { sourceType: "CaseReferral", sourceId: directReferral.id },
      select: { recipientUserId: true },
    }), [{ recipientUserId: recipient.id }]);
    await prisma.studentAdvisorAssignment.create({ data: { studentId: stranger.id, advisorId: advisor.id } });
    const blockedAdvisor = await request("/api/student/consultation-requests", strangerSession.cookies, consultation);
    assert.equal(blockedAdvisor.status, 409);
    assert.equal((await blockedAdvisor.json()).code, "ACTIVE_COUNSELING_REFERRAL");

    const otherSpecialistSession = await login(advisor.email, temporary);
    const directPath = `/api/mental-health/referrals/${directReferral.id}`;
    const anotherDashboard = await request("/api/mental-health/dashboard", otherSpecialistSession.cookies);
    assert.equal(anotherDashboard.status, 200);
    assert.ok(!(await anotherDashboard.json()).referrals.some(({ id }: { id: string }) => id === directReferral.id));
    assert.equal((await request(`${directPath}/history`, otherSpecialistSession.cookies)).status, 404);
    assert.equal((await request(`${directPath}/status`, otherSpecialistSession.cookies, { status: "ACCEPTED" }, "PATCH")).status, 404);

    const selectedSpecialistSession = await login(recipient.email, temporary);
    const legacyCasePath = `/api/mental-health/emergency-cases/${legacyCase.id}/status`;
    assert.equal((await request(legacyCasePath, active.cookies, { status: "IN_PROGRESS" }, "PATCH")).status, 403);
    assert.equal((await request(legacyCasePath, selectedSpecialistSession.cookies, { status: "IN_PROGRESS" }, "PATCH")).status, 200);
    assert.equal((await prisma.alert.findUniqueOrThrow({ where: { id: legacySosAlert.id } })).status, "ACKNOWLEDGED");
    assert.equal((await request(legacyCasePath, selectedSpecialistSession.cookies, { status: "RESOLVED" }, "PATCH")).status, 200);
    assert.equal((await prisma.emergencyCase.findUniqueOrThrow({ where: { id: legacyCase.id } })).status, "RESOLVED");
    assert.equal((await prisma.alert.findUniqueOrThrow({ where: { id: legacySosAlert.id } })).status, "CLOSED");
    const selectedDashboard = await request("/api/mental-health/dashboard", selectedSpecialistSession.cookies);
    assert.equal(selectedDashboard.status, 200);
    const selectedRequest = (await selectedDashboard.json()).referrals.find(({ id }: { id: string }) => id === directReferral.id);
    assert.equal(selectedRequest?.reason, "Synthetic private note");
    assert.equal(selectedRequest?.preferredChannel, "ONLINE");
    assert.equal((await request(`${directPath}/status`, selectedSpecialistSession.cookies, { status: "ACCEPTED" }, "PATCH")).status, 200);
    const specialistTime = new Date(Date.now() + 2 * 86_400_000);
    const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(specialistTime);
    const meetingUrl = `https://meet.example.invalid/room?key=${"a".repeat(230)}`;
    const appointment = { referralId: directReferral.id, studentId: stranger.id, date, time: "10:00", location: meetingUrl };
    const appointmentResponse = await request("/api/mental-health/appointments", selectedSpecialistSession.cookies, appointment);
    assert.equal(appointmentResponse.status, 201);
    const { appointment: specialistAppointment } = await appointmentResponse.json();
    assert.equal((await prisma.mentalHealthAppointment.findUniqueOrThrow({ where: { id: specialistAppointment.id } })).status, "SCHEDULED");
    assert.equal(await prisma.auditLog.count({ where: { entityId: specialistAppointment.id, action: "mental-health.appointment.create" } }), 1);
    const studentAfterBooking = await request("/api/student/dashboard", strangerSession.cookies);
    assert.equal(studentAfterBooking.status, 200);
    const dashboardAfterBooking = await studentAfterBooking.json();
    assert.equal(dashboardAfterBooking.openCounselingReferral.canCancel, true);
    assert.equal(dashboardAfterBooking.openCounselingReferral.preferredChannel, "ONLINE");
    assert.equal(dashboardAfterBooking.canRequestExpertCounseling, false);
    assert.equal(dashboardAfterBooking.mentalHealthAppointments.find(({ id }: { id: string }) => id === specialistAppointment.id)?.location, meetingUrl);
    assert.equal((await request("/api/mental-health/appointments", selectedSpecialistSession.cookies, appointment)).status, 409);

    const cancelSpecialistPath = `${specialistRequestPath}/${directReferral.id}/cancel`;
    assert.equal((await request(cancelSpecialistPath, active.cookies, {})).status, 404);
    assert.equal((await request(cancelSpecialistPath, strangerSession.cookies, { status: "CLOSED" })).status, 400);
    assert.equal((await request(cancelSpecialistPath, strangerSession.cookies, {})).status, 200);
    assert.equal((await request(cancelSpecialistPath, strangerSession.cookies, {})).status, 404);
    assert.equal((await prisma.caseReferral.findUniqueOrThrow({ where: { id: directReferral.id } })).status, "CLOSED");
    assert.equal((await prisma.mentalHealthAppointment.findUniqueOrThrow({ where: { id: specialistAppointment.id } })).status, "CANCELLED");
    // ทดสอบคำขอใหม่แยกจากเส้นทางที่ผู้รับเดิมรับเอง
    for (const trigger of ["decline", "timeout", "deactivation"]) {
      const pending = await request(specialistRequestPath, validationSession.cookies, {
        specialistId: recipient.id, note: "Synthetic team note",
      });
      assert.equal(pending.status, 201);
      const { referral: { id } } = await pending.json();
      const path = `/api/mental-health/referrals/${id}`;
      assert.equal((await request(`${path}/history`, otherSpecialistSession.cookies)).status, 404);
      if (trigger === "decline") {
        const decline = await request(`${path}/status`, selectedSpecialistSession.cookies, { status: "CLOSED" }, "PATCH");
        assert.equal(decline.status, 200);
        assert.equal((await decline.json()).declineOnly, true);
      } else {
        if (trigger === "timeout") {
          await prisma.caseReferral.update({ where: { id }, data: { createdAt: new Date(Date.now() - 8 * 3_600_000) } });
        } else {
          await prisma.user.update({ where: { id: recipient.id }, data: { isActive: false } });
        }
        try {
          assert.equal((await request("/api/student/dashboard", validationSession.cookies)).status, 200);
        } finally {
          if (trigger === "deactivation") await prisma.user.update({ where: { id: recipient.id }, data: { isActive: true } });
        }
      }
      const opened = await prisma.caseReferral.findUniqueOrThrow({ where: { id } });
      assert.ok(opened.openedToTeamAt);
      assert.equal(opened.status, "PENDING");
      assert.equal(opened.requestedSpecialistId, recipient.id);
      const teamAlerts = await prisma.alert.findMany({ where: { sourceType: "CaseReferral", sourceId: id } });
      assert.ok(!JSON.stringify(teamAlerts).includes("Synthetic team note"));
      assert.equal(teamAlerts.filter(a => a.recipientUserId === validationStudent.id).length, 1);
      assert.equal(teamAlerts.filter(a => a.recipientUserId === advisor.id).length, 1);
      assert.ok(!teamAlerts.some(a => a.recipientUserId === executive.id));
      const teamDashboard = await request("/api/mental-health/dashboard", otherSpecialistSession.cookies);
      const item = (await teamDashboard.json()).referrals.find((row: { id: string }) => row.id === id);
      assert.ok(item.openedToTeamAt);
      assert.deepEqual(item.recentCareSessions, []);
      assert.equal((await request(`${path}/status`, otherSpecialistSession.cookies, { status: "ACCEPTED" }, "PATCH")).status, 200);
      assert.equal((await request(`${path}/history`, selectedSpecialistSession.cookies)).status, 404);
      assert.equal((await request(`${specialistRequestPath}/${id}/cancel`, validationSession.cookies, {})).status, 200);
    }

    // นิสิตอ่านและรับทราบได้เฉพาะความคืบหน้าของตนเอง
    const updatesPath = "/api/alerts/student-updates";
    const unread = await (await request(updatesPath, validationSession.cookies)).json();
    assert.ok(unread.unreadCount >= 6 && unread.updates.length === 3);
    assert.ok(unread.updates.some(({ title }: { title: string }) => title === "ผู้เชี่ยวชาญรับคำขอปรึกษาแล้ว"));
    assert.ok(!JSON.stringify(unread).includes("Synthetic team note"));
    assert.equal((await request(updatesPath, otherSpecialistSession.cookies)).status, 403);
    const seen = { seenUntil: unread.updates[0].createdAt };
    assert.equal((await request(`${updatesPath}/acknowledge`, validationSession.cookies, {}, "PATCH")).status, 400);
    assert.equal((await request(`/api/alerts/${unread.updates[0].id}/acknowledge`, strangerSession.cookies, {}, "PATCH")).status, 404);
    assert.equal((await request(`${updatesPath}/acknowledge`, strangerSession.cookies, seen, "PATCH")).status, 200);
    assert.equal((await (await request(updatesPath, validationSession.cookies)).json()).unreadCount, unread.unreadCount);
    assert.equal((await request(`${updatesPath}/acknowledge`, validationSession.cookies, seen, "PATCH")).status, 200);
    assert.equal((await (await request(updatesPath, validationSession.cookies)).json()).unreadCount, 0);

    const nextFromSpecialist = await request("/api/student/consultation-requests", strangerSession.cookies, consultation);
    assert.equal(nextFromSpecialist.status, 201);
    const { request: newlyEligibleAdvisorRequest } = await nextFromSpecialist.json();
    await prisma.consultationRequest.createMany({
      data: Array.from({ length: 10 }, () => ({
        studentId: stranger.id,
        teacherId: advisor.id,
        topic: "Synthetic past request",
        status: "CLOSED" as const,
        createdAt: newTime,
        closedAt: newTime,
      })),
    });
    const studentWithHistory = await request("/api/student/dashboard", strangerSession.cookies);
    assert.equal(studentWithHistory.status, 200);
    const history = await studentWithHistory.json();
    assert.equal(history.openAdvisorConsultation.id, newlyEligibleAdvisorRequest.id);
    assert.ok(history.consultationRequests.some(({ id }: { id: string }) => id === newlyEligibleAdvisorRequest.id));

    const raceStudent = await createFixture(Role.STUDENT);
    const raceSession = await login(raceStudent.email, temporary);
    await grantHealthConsent(raceStudent.id);
    await prisma.studentAdvisorAssignment.create({ data: { studentId: raceStudent.id, advisorId: advisor.id } });
    const crossChannelRace = await Promise.all([
      request("/api/student/consultation-requests", raceSession.cookies, consultation),
      request(specialistRequestPath, raceSession.cookies, { specialistId: recipient.id }),
    ]);
    assert.deepEqual(crossChannelRace.map(({ status }) => status).sort(), [201, 409]);
    const [advisorCount, specialistCount] = await Promise.all([
      prisma.consultationRequest.count({ where: { studentId: raceStudent.id } }),
      prisma.caseReferral.count({ where: { studentId: raceStudent.id, target: "COUNSELING_CENTER" } }),
    ]);
    assert.equal(advisorCount + specialistCount, 1);
    await prisma.user.update({ where: { id: advisor.id }, data: { additionalRoles: [] } });

    assert.equal((await request(cancelPath, strangerSession.cookies, reason)).status, 404);

    const cancellations = await Promise.all([
      request(cancelPath, active.cookies, reason),
      request(cancelPath, active.cookies, reason),
    ]);
    assert.equal(cancellations.filter(({ status }) => status === 200).length, 1);
    assert.ok(cancellations.every(({ status }) => [200, 400, 409].includes(status)));
    const cancelled = await prisma.consultationRequest.findUniqueOrThrow({ where: { id: confirmed.id } });
    assert.equal(cancelled.status, "CANCELLED");
    assert.deepEqual(cancelled.scheduledAt, newTime);
    assert.equal(cancelled.scheduleLocation, location);
    assert.ok(cancelled.closedAt);
    assert.equal(await prisma.alert.count({ where: { id: confirmed.alertId!, status: "CLOSED" } }), 1);

    const advisorSession = await login(advisor.email, temporary);
    const advisorHistoryPath = `/api/advisor/students/${student.id}/history`;
    const advisorHistoryResponse = await request(advisorHistoryPath, advisorSession.cookies);
    assert.equal(advisorHistoryResponse.status, 200);
    const advisorStudentHistory = await advisorHistoryResponse.json();
    const trendCounts: Array<{ code: string; occurrenceCount: number }> = advisorStudentHistory.student.wellnessSignals;
    assert.deepEqual(Object.fromEntries(trendCounts.map(({ code, occurrenceCount }) => [code, occurrenceCount])), {
      ANXIETY_THEME: 2,
      LONELINESS_ISOLATION: 1,
      SELF_HARM_CRISIS: 2,
    });
    assert.ok(!JSON.stringify(advisorStudentHistory).includes("Fixture:"));
    const unassignedAdvisorSession = await login(unassignedAdvisor.email, temporary);
    assert.equal((await request(advisorHistoryPath, unassignedAdvisorSession.cookies)).status, 403);
    assert.equal((await request(`/api/advisor/consultation-requests/${confirmed.id}`, advisorSession.cookies, { status: "ACCEPTED" }, "PATCH")).status, 409);
    // ยกเลิกก่อนนัดแล้วส่งคำขอใหม่ได้ทันทีโดยไม่ต้องรออาจารย์
    for (const status of ["PENDING", "ACCEPTED"] as const) {
      const created = await request("/api/student/consultation-requests", active.cookies, consultation);
      assert.equal(created.status, 201);
      const { request: current } = await created.json();
      assert.equal(current.status, "PENDING");
      if (status === "ACCEPTED") {
        const accepted = await request(`/api/advisor/consultation-requests/${current.id}`, advisorSession.cookies, { status }, "PATCH");
        assert.equal(accepted.status, 200);
      }
      const result = await request(`/api/student/consultation-requests/${current.id}/cancel`, active.cookies, reason);
      assert.equal(result.status, 200);
      const { request: closed } = await result.json();
      assert.equal(closed.status, "CANCELLED");
      assert.ok(closed.closedAt);
      assert.equal(await prisma.alert.count({ where: { id: current.alertId, recipientUserId: advisor.id, status: "CLOSED" } }), 1);
      assert.equal(await prisma.alert.count({
        where: { sourceId: current.id, recipientUserId: advisor.id, title: "นักศึกษายกเลิกคำขอปรึกษา" },
      }), 1);
    }
    const specialistAfterCancel = await request(specialistRequestPath, active.cookies, { specialistId: recipient.id });
    assert.equal(specialistAfterCancel.status, 201);
    const { referral: afterCancelReferral } = await specialistAfterCancel.json();
    assert.equal((await request(`${specialistRequestPath}/${afterCancelReferral.id}/cancel`, active.cookies, {})).status, 200);
    const rebooked = await request("/api/student/consultation-requests", active.cookies, consultation);
    assert.equal(rebooked.status, 201);
    const nextRequest = (await rebooked.json()).request;
    await prisma.consultationRequest.update({ where: { id: nextRequest.id }, data: { status: "ACCEPTED" } });
    await prisma.consultationRequest.update({
      where: { id: newlyEligibleAdvisorRequest.id },
      data: { status: "SCHEDULED", scheduledAt: newTime },
    });
    const bookingPath = `/api/advisor/consultation-requests/${nextRequest.id}`;
    const booking = (scheduledAt: Date) => ({ status: "SCHEDULED", scheduledAt: scheduledAt.toISOString(), scheduleLocation: location });
    assert.equal((await request(bookingPath, advisorSession.cookies, booking(pastTime), "PATCH")).status, 400);
    const conflict = await request(bookingPath, advisorSession.cookies, booking(newTime), "PATCH");
    assert.equal(conflict.status, 409);
    assert.deepEqual(await conflict.json(), { message: "เวลานี้ไม่ว่าง กรุณาเลือกเวลาอื่น" });
    const freeTime = new Date(newTime.getTime() + 3_600_000);
    const booked = await request(bookingPath, advisorSession.cookies, booking(freeTime), "PATCH");
    assert.equal(booked.status, 200);
    assert.equal((await booked.json()).request.status, "SCHEDULED");
    assert.equal(await prisma.auditLog.count({ where: { entityId: nextRequest.id, action: "advisor.consultation-request.update" } }), 1);
    const { getAsiaBangkokDayStart, markPastAppointmentsAwaitingOutcome } = await import("../src/lib/appointment-lifecycle");
    const midnight = getAsiaBangkokDayStart();
    const yesterday = new Date(midnight.getTime() - 1);
    await prisma.consultationRequest.update({ where: { id: nextRequest.id }, data: { scheduledAt: yesterday } });
    await prisma.$transaction((tx) => markPastAppointmentsAwaitingOutcome(tx, midnight));
    const waiting = await prisma.consultationRequest.findUniqueOrThrow({ where: { id: nextRequest.id }, include: { alert: true } });
    assert.equal(waiting.status, "AWAITING_OUTCOME");
    assert.equal(waiting.closedAt, null);
    assert.deepEqual(waiting.scheduledAt, yesterday);
    assert.equal(waiting.alert?.status, "ACKNOWLEDGED");
    assert.equal((await request(bookingPath, unassignedAdvisorSession.cookies, { status: "CLOSED" }, "PATCH")).status, 404);
    const afterMidnight = await request("/api/student/dashboard", active.cookies);
    assert.equal(afterMidnight.status, 200);
    const afterMidnightDashboard = await afterMidnight.json();
    assert.equal(afterMidnightDashboard.openAdvisorConsultation, null);
    assert.equal(afterMidnightDashboard.canRequestExpertCounseling, true);
    const noShow = await request(bookingPath, advisorSession.cookies, { status: "CANCELLED", noShow: true }, "PATCH");
    assert.equal(noShow.status, 200);
    const noShowRequest = (await noShow.json()).request;
    assert.equal(noShowRequest.status, "CANCELLED");
    assert.equal(noShowRequest.advisorNote, "ไม่มาตามนัด");
    assert.ok(noShowRequest.closedAt);

    const owner = await login(admin.email, temporary);
    const removedReissuePath = `/api/admin/users/${student.id}/temporary-password`;
    assert.equal((await request(removedReissuePath, active.cookies, {})).status, 404);
    assert.equal((await request(removedReissuePath, owner.cookies, {})).status, 404);
    for (const collection of ["students", "users"]) {
      assert.equal((await request(`/api/admin/${collection}/${student.id}`, owner.cookies, undefined, "DELETE")).status, 409);
    }
    assert.equal(await prisma.emergencyCase.count({ where: { studentId: student.id } }), 1);

    const development = await createFixture(Role.STUDENT_DEVELOPMENT);
    const developmentSession = await login(development.email, temporary);
    const survey = await prisma.survey.create({ data: { title: "Synthetic reminder survey" } });
    fixtureSurveyIds.push(survey.id);
    await prisma.surveyWave.create({
      data: {
        surveyId: survey.id,
        label: "Integration fixture",
        opensAt: new Date(),
        status: "OPEN",
        assignments: { create: { studentId: student.id } },
      },
    });
    const reminderPath = "/api/student-development/screening-reminders";
    const reminder = { message: "Synthetic email reminder", studentUserIds: [student.id], sendEmail: true };
    for (const sendInApp of [false, true]) {
      const result = await request(reminderPath, developmentSession.cookies, { ...reminder, sendInApp });
      assert.equal(result.status, 201);
      const delivery = await result.json();
      assert.equal(delivery.sentCount, Number(sendInApp));
      assert.equal(delivery.inAppSentCount, Number(sendInApp));
      assert.equal(delivery.emailSentCount, 0);
      assert.equal(delivery.emailUnsentCount, 1);
    }
    assert.equal(await prisma.alert.count({
      where: { recipientUserId: student.id, studentId: student.id, sourceType: "StudentDevelopmentReminder" },
    }), 1);

    const section = rosterFixtureTag.slice(0, 40);
    await prisma.user.update({ where: { id: student.id }, data: { section } });
    await prisma.studentAdvisorAssignment.updateMany({ where: { studentId: student.id }, data: { isActive: false } });
    await prisma.studentAdvisorAssignment.create({ data: { studentId: student.id, advisorId: advisor.id } });
    const screeningDraft = {
      title: "Synthetic screening survey",
      audienceType: "RULE_BASED",
      eligibilityRule: { sections: [section] },
      questions: [
        { type: "SCALE", prompt: "Synthetic question", minValue: 1, maxValue: 10 },
        { type: "TEXTAREA", prompt: "Synthetic retained question", retainAnswer: true, pointsWhenAnswered: 2 },
        { type: "TEXT", prompt: "Synthetic newly enabled question" },
      ],
    };
    const surveysPath = "/api/student-development/surveys";
    assert.equal((await request(surveysPath)).status, 401);
    assert.equal((await request(surveysPath, owner.cookies)).status, 403);
    assert.equal((await request(surveysPath, owner.cookies, screeningDraft)).status, 403);
    assert.equal((await request("/api/admin/surveys", owner.cookies)).status, 404);
    const createdSurvey = await request(surveysPath, developmentSession.cookies, screeningDraft);
    assert.equal(createdSurvey.status, 201);
    const { survey: screening } = await createdSurvey.json();
    fixtureSurveyIds.push(screening.id);
    assert.deepEqual(screening.questions.map((question: { retainAnswer: boolean }) => question.retainAnswer), [false, true, false]);
    const surveyPath = `/api/student-development/surveys/${screening.id}`;
    const questionDraft = screeningDraft.questions.map((question, index) => ({ ...question, id: screening.questions[index].id }));
    assert.equal((await request(surveyPath, developmentSession.cookies, {
      ...screeningDraft, questions: questionDraft.map((question) => ({ ...question, retainAnswer: "true" })),
    }, "PUT")).status, 400);
    const retentionUpdated = await request(surveyPath, developmentSession.cookies, {
      ...screeningDraft, questions: questionDraft.map((question, index) => ({ ...question, retainAnswer: index > 0 })),
    }, "PUT");
    assert.equal(retentionUpdated.status, 200);
    assert.deepEqual((await retentionUpdated.json()).survey.questions.map((question: { retainAnswer: boolean }) => question.retainAnswer), [false, true, true]);
    const scoreBands = [
      { min: 0, max: 6, label: "Synthetic routine result", riskLevel: "NORMAL" },
      { min: 7, max: 12, label: "Synthetic follow-up result", riskLevel: "MEDIUM" },
    ];
    const overlap = await request(`${surveyPath}/publish-version`, developmentSession.cookies, {
      scoringRules: { scoreBands: [scoreBands[0], { ...scoreBands[1], min: 6 }] },
    });
    assert.equal(overlap.status, 400);
    assert.equal((await overlap.json()).message, "ช่วงคะแนนซ้อนกัน กรุณาปรับให้แต่ละคะแนนอยู่ในช่วงเดียว");
    const published = await request(`${surveyPath}/publish-version`, developmentSession.cookies, { scoringRules: { scoreBands } });
    assert.equal(published.status, 201);
    const { version } = await published.json();
    assert.deepEqual(version.scoringRules.scoreBands, scoreBands);
    const invalidRound = await request(`${surveyPath}/waves`, developmentSession.cookies, {
      label: "Synthetic invalid round", opensAt: "2030-06-02T00:00:00Z", closesAt: "2030-06-01T00:00:00Z",
    });
    assert.equal(invalidRound.status, 400);
    assert.equal((await invalidRound.json()).message, "วันและเวลาปิดรับคำตอบต้องอยู่หลังเวลาเปิด");
    const expiredImmediate = await request(`${surveyPath}/waves`, developmentSession.cookies, {
      label: "Synthetic expired opening", openNow: true, closesAt: new Date(Date.now() - 60_000).toISOString(),
    });
    assert.equal(expiredImmediate.status, 400);
    assert.equal(await prisma.surveyWave.count({ where: { surveyId: screening.id } }), 0);
    await prisma.$executeRaw`ALTER TABLE "AuditLog" ADD CONSTRAINT "test_reject_wave_create"
      CHECK ("action" <> 'admin.survey.wave.create') NOT VALID`;
    try {
      const failed = await request(`${surveyPath}/waves`, developmentSession.cookies, { label: "Synthetic retry round", openNow: true });
      assert.equal(failed.status, 500);
      assert.equal(await prisma.surveyWave.count({ where: { surveyId: screening.id } }), 0);
      assert.equal((await prisma.survey.findUniqueOrThrow({ where: { id: screening.id } })).isActive, false);
    } finally {
      await prisma.$executeRaw`ALTER TABLE "AuditLog" DROP CONSTRAINT "test_reject_wave_create"`;
    }
    const scheduled = await request(`${surveyPath}/waves`, developmentSession.cookies, {
      label: "Synthetic scheduled round", openNow: false, opensAt: new Date(Date.now() + 86_400_000).toISOString(), termKey: "1/2569",
    });
    assert.equal(scheduled.status, 201);
    assert.equal((await scheduled.json()).wave.status, "SCHEDULED");
    assert.equal((await prisma.survey.findUniqueOrThrow({ where: { id: screening.id } })).isActive, false);
    const opened = await request(`${surveyPath}/waves`, developmentSession.cookies, { label: "Synthetic round", openNow: true });
    assert.equal(opened.status, 201);
    const { wave } = await opened.json();
    assert.equal(wave.versionId, version.id);
    assert.equal(wave.assignmentCount, 1);
    settingsBefore = await prisma.siteSettings.findUnique({ where: { id: SITE_SETTINGS_ID } });
    assert.ok(settingsBefore);
    // แยกไฟล์ทดสอบออกจากประกาศเดิมที่อาจถูกเก็บไว้ในฐานทดสอบ
    await prisma.siteSettings.update({
      where: { id: SITE_SETTINGS_ID },
      data: { publicAnnouncement: Prisma.DbNull, studentAnnouncement: Prisma.DbNull },
    });
    const announcementPath = "/api/student-development/announcements";
    assert.equal((await request(announcementPath)).status, 401);
    assert.equal((await request(announcementPath, active.cookies)).status, 403);
    assert.equal((await request(announcementPath, owner.cookies)).status, 403);
    assert.equal((await request("/api/admin/system/announcements", owner.cookies)).status, 404);
    const configuration = await request(announcementPath, developmentSession.cookies);
    assert.equal(configuration.status, 200);
    const announcementSettings = await configuration.json();
    assert.equal(announcementSettings.student.surveyMode, "legacy");
    assert.equal(announcementSettings.public.snoozeDays, 1);
    assert.equal(announcementSettings.student.snoozeDays, 1);
    assert.equal(announcementSettings.student.surveySnoozeDays, 1);
    const publicDraft = {
      audience: "public", revision: announcementSettings.public.revision,
      enabled: true, title: "Synthetic public notice", message: "", snoozeDays: 3, imageAlt: "",
    };
    assert.equal((await request(announcementPath, active.cookies, publicDraft, "PATCH")).status, 403);
    assert.equal((await request(announcementPath, owner.cookies, publicDraft, "PATCH")).status, 403);
    assert.equal((await request(announcementPath, developmentSession.cookies, { ...publicDraft, title: "" }, "PATCH")).status, 400);
    const publicUpdate = await request(announcementPath, developmentSession.cookies, publicDraft, "PATCH");
    assert.equal(publicUpdate.status, 200);
    const publicNotice = await publicUpdate.json();
    assert.equal((await request(announcementPath, developmentSession.cookies, publicDraft, "PATCH")).status, 409);
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf40AAAAASUVORK5CYII=";
    const imageUpdate = await request(announcementPath, developmentSession.cookies, {
      audience: "public", revision: publicNotice.revision, enabled: true,
      title: "", message: "", snoozeDays: 3, imageDataUrl: png,
    }, "PATCH");
    assert.equal(imageUpdate.status, 200);
    const imageNotice = await imageUpdate.json();
    assert.equal(imageNotice.imageAlt, "");
    announcementImageFile = imageNotice.imageUrl.split("/").at(-1);
    const imageResponse = await request(imageNotice.imageUrl);
    assert.equal(imageResponse.status, 200);
    assert.match(imageResponse.headers.get("content-type") || "", /^image\/png/);
    const studentDraft = {
      audience: "student", revision: announcementSettings.student.revision,
      enabled: true, title: "Synthetic student notice", message: "Synthetic content",
      snoozeDays: 7, surveyMode: "selected", surveyIds: [screening.id, survey.id],
    };
    const studentUpdate = await request(announcementPath, developmentSession.cookies, studentDraft, "PATCH");
    assert.equal(studentUpdate.status, 200);
    const studentNotice = await studentUpdate.json();
    const reminderDraft = {
      audience: "surveyReminder", revision: studentNotice.revision,
      surveyMode: "selected", surveyIds: [screening.id, survey.id], surveySnoozeDays: 12,
    };
    assert.equal((await request(announcementPath, active.cookies, reminderDraft, "PATCH")).status, 403);
    assert.equal((await request(announcementPath, developmentSession.cookies, { ...reminderDraft, surveySnoozeDays: 0 }, "PATCH")).status, 400);
    const reminderUpdate = await request(announcementPath, developmentSession.cookies, reminderDraft, "PATCH");
    assert.equal(reminderUpdate.status, 200);
    const reminderSettings = await reminderUpdate.json();
    assert.equal(reminderSettings.title, studentDraft.title);
    assert.equal(reminderSettings.snoozeDays, 7);
    assert.equal(reminderSettings.surveySnoozeDays, 12);
    assert.equal((await request(announcementPath, developmentSession.cookies, reminderDraft, "PATCH")).status, 409);
    const updatedNotice = await request(announcementPath, developmentSession.cookies, {
      audience: "student", revision: reminderSettings.revision, enabled: true,
      title: studentDraft.title, message: studentDraft.message, snoozeDays: 5,
    }, "PATCH");
    assert.equal(updatedNotice.status, 200);
    const latestNotice = await updatedNotice.json();
    assert.equal(latestNotice.surveySnoozeDays, 12);
    assert.deepEqual(latestNotice.surveyIds, reminderSettings.surveyIds);
    const publicDto = await (await request("/api/site-settings/public")).json();
    assert.equal(publicDto.announcement.imageUrl, imageNotice.imageUrl);
    assert.equal("studentAnnouncement" in publicDto, false);
    const homepageSurveys = async () => {
      const result = await request("/api/student/surveys/active?home=1", active.cookies);
      assert.equal(result.status, 200);
      return result.json();
    };
    const studentDto = (await homepageSurveys()).studentAnnouncement;
    assert.equal(studentDto.title, studentDraft.title);
    assert.equal(studentDto.snoozeDays, 5);
    assert.equal(studentDto.surveySnoozeDays, 12);
    assert.deepEqual(studentDto.reminderWaveIds, [wave.id]);
    assert.equal("surveyIds" in studentDto, false);

    const available = await (await request("/api/student/surveys/active", active.cookies)).json();
    assert.equal("studentAnnouncement" in available, false);
    const facing = available.surveys.find((candidate: { id: string }) => candidate.id === screening.id);
    assert.equal(facing.waveId, wave.id);
    assert.equal("pointsWhenAnswered" in facing.questions[1], false);
    assert.deepEqual(facing.questions.map((question: { retainAnswer: boolean }) => question.retainAnswer), [false, true, true]);
    const answers = { waveId: wave.id, retainedAnswerAudience: "EXECUTIVE_ADMIN", answers: [
      { questionId: facing.questions[0].id, value: 5, retainAnswer: true },
      { questionId: facing.questions[1].id, value: "Synthetic answer to retain", retainAnswer: true },
      { questionId: facing.questions[2].id, value: "Synthetic answer without retention notice" },
    ] };
    const submitPath = `/api/student/surveys/${screening.id}/responses`;
    const responseKey = { waveId_studentId: { waveId: wave.id, studentId: student.id } };
    const surveyAlerts = { studentId: student.id, recipientUserId: advisor.id, sourceType: "SurveyResponse" };
    // บังคับให้ audit ล้มเหลวหลังสร้าง alert บน PostgreSQL สำหรับทดสอบเท่านั้น
    await prisma.$executeRaw`ALTER TABLE "AuditLog" ADD CONSTRAINT "test_reject_survey_submit"
      CHECK ("action" <> 'student.survey.submit') NOT VALID`;
    try {
      assert.equal((await request(submitPath, active.cookies, answers)).status, 500);
      assert.equal(await prisma.surveyResponse.findUnique({ where: responseKey }), null);
      assert.equal(await prisma.surveyAssignment.count({
        where: { waveId: wave.id, studentId: student.id, completedAt: null },
      }), 1);
      assert.equal(await prisma.alert.count({ where: surveyAlerts }), 0);
    } finally {
      await prisma.$executeRaw`ALTER TABLE "AuditLog" DROP CONSTRAINT "test_reject_survey_submit"`;
    }
    const submittedSurvey = await request(submitPath, active.cookies, answers);
    assert.equal(submittedSurvey.status, 201);
    assert.equal((await submittedSurvey.json()).response.distressLabel, scoreBands[1].label);
    assert.deepEqual((await homepageSurveys()).studentAnnouncement.reminderWaveIds, []);
    assert.equal((await request(announcementPath, developmentSession.cookies, {
      ...studentDraft, revision: latestNotice.revision, surveyMode: "off",
    }, "PATCH")).status, 200);
    assert.equal((await homepageSurveys()).studentAnnouncement.surveyMode, "off");
    assert.equal((await homepageSurveys()).studentAnnouncement.surveySnoozeDays, 12);
    assert.equal((await request(announcementPath, developmentSession.cookies, {
      ...publicDraft, revision: imageNotice.revision, imageDataUrl: null,
    }, "PATCH")).status, 200);
    assert.equal((await request(imageNotice.imageUrl)).status, 404);
    const duplicateSubmission = await request(submitPath, active.cookies, answers);
    assert.equal(duplicateSubmission.status, 409);
    assert.equal((await duplicateSubmission.json()).message, "ส่งแบบสอบถามรอบนี้ไปแล้ว กลับไปที่หน้าประเมินได้เลย");
    const response = await prisma.surveyResponse.findUnique({ where: responseKey });
    assert.ok(response);
    assert.equal(response?.versionId, version.id);
    assert.equal(response?.riskLevel, "MEDIUM");
    assert.equal(response.totalScore, 7);
    assert.equal(response.maxScore, 12);
    const retainedValue = "Synthetic answer to retain";
    assert.deepEqual(await prisma.surveyAnswer.findMany({
      where: { responseId: response.id },
      select: { questionId: true, value: true },
    }), [{ questionId: facing.questions[1].id, value: retainedValue }]);
    const answerPath = `${surveyPath}/responses/${response.id}/answers`;
    const responseList = await (await request(`${surveyPath}/responses`, developmentSession.cookies)).json();
    assert.equal(responseList.responses[0].hasRetainedAnswers, true);
    assert.equal(responseList.responses[0].resultLabel, scoreBands[1].label);
    assert.ok(!JSON.stringify(responseList).includes(retainedValue));
    assert.equal((await request(answerPath, active.cookies)).status, 403);
    assert.equal((await request(`/api/student-development/surveys/${survey.id}/responses/${response.id}/answers`, developmentSession.cookies)).status, 404);
    const reviewed = await request(answerPath, developmentSession.cookies);
    assert.equal(reviewed.status, 200);
    assert.equal(reviewed.headers.get("cache-control"), "private, no-store");
    const expectedRetainedAnswers = [{
      questionId: facing.questions[1].id, order: 2, prompt: "Synthetic retained question", value: retainedValue,
    }];
    assert.deepEqual((await reviewed.json()).answers, expectedRetainedAnswers);
    assert.equal(await prisma.auditLog.count({ where: { action: "admin.survey.answers.read", entityId: response.id } }), 1);
    await prisma.surveyAnswer.createMany({ data: [
      { responseId: response.id, questionId: facing.questions[2].id, value: "Admin-only retained fixture",
        reviewSnapshot: { order: 3, prompt: "Original admin-only question" } },
      { responseId: response.id, questionId: facing.questions[0].id, value: 5 },
    ] });
    const adminAnswers = await (await request(answerPath, developmentSession.cookies)).json();
    assert.deepEqual(adminAnswers.answers.map(({ value }: { value: unknown }) => value), [retainedValue, "Admin-only retained fixture"]);

    const adminExportPath = `${surveyPath}/responses/export`;
    const adminExport = await request(adminExportPath, developmentSession.cookies);
    assert.equal(adminExport.status, 200);
    assert.equal(adminExport.headers.get("cache-control"), "private, no-store");
    const adminExportData = await adminExport.json();
    assert.deepEqual(adminExportData.responses.map(({ id }: { id: string }) => id), [response.id]);
    assert.deepEqual(adminExportData.answers.map(({ responseId, value }: { responseId: string; value: unknown }) => [responseId, value]), [
      [response.id, retainedValue], [response.id, "Admin-only retained fixture"],
    ]);
    assert.equal((await request(adminExportPath, executiveSession.cookies)).status, 403);

    const staffReviewPath = "/api/student-development/screening-reviews";
    const staffQueueResponse = await request(`${staffReviewPath}?status=ALL`, developmentSession.cookies);
    assert.equal(staffQueueResponse.status, 200);
    const staffQueue = await staffQueueResponse.json();
    const staffItem = staffQueue.items.find((item: { responseId: string }) => item.responseId === response.id);
    assert.ok(staffItem);
    assert.equal("hasRetainedAnswers" in staffItem, false);
    assert.ok(!JSON.stringify(staffQueue).includes(retainedValue));
    const staffDetail = await request(`${staffReviewPath}/${response.id}`, developmentSession.cookies);
    assert.equal(staffDetail.status, 200);
    assert.equal(staffDetail.headers.get("cache-control"), "private, no-store");
    const { detail: staffResult } = await staffDetail.json();
    assert.equal(staffResult.totalScore, 7);
    assert.equal("answers" in staffResult, false);
    assert.equal((await request(`${staffReviewPath}/${response.id}`, active.cookies)).status, 403);
    assert.equal(await prisma.alert.count({ where: { ...surveyAlerts, sourceId: response?.id } }), 1);
    assert.equal(await prisma.auditLog.count({
      where: { actorUserId: student.id, action: "student.survey.submit", entityId: response?.id },
    }), 1);

    const overviewFixture = await prisma.survey.create({ data: { title: "Synthetic overview survey" } });
    fixtureSurveyIds.push(overviewFixture.id);
    const overviewWave = await prisma.surveyWave.create({
      data: { surveyId: overviewFixture.id, label: "Synthetic overview round", opensAt: new Date() },
    });
    const firstScoredStudent = await createFixture(Role.STUDENT);
    await grantHealthConsent(firstScoredStudent.id);
    const secondScoredStudent = await createFixture(Role.STUDENT);
    const blockedTypeChange = await request(surveyPath, developmentSession.cookies, {
      ...screeningDraft,
      questions: questionDraft.map((question, index) => index === 0 ? { ...question, type: "TEXT" } : question),
    }, "PUT");
    assert.equal(blockedTypeChange.status, 409);
    assert.equal((await blockedTypeChange.json()).message, "เปลี่ยนชนิดคำถามไม่ได้ เพราะมีผู้ตอบแบบสอบถามนี้แล้ว หากต้องการเปลี่ยน ให้ทำสำเนาแบบสอบถามแล้วแก้ในสำเนา");
    const updatedPoints = await request(surveyPath, developmentSession.cookies, {
      ...screeningDraft,
      isActive: true,
      questions: questionDraft.map((question, index) => ({
        ...question, retainAnswer: index > 0, ...(index === 1 ? { pointsWhenAnswered: 9 } : {}),
      })),
    }, "PUT");
    assert.equal(updatedPoints.status, 200);
    const nextVersion = await request(`${surveyPath}/publish-version`, developmentSession.cookies, {
      scoringRules: { scoreBands: [{ min: 0, max: 19, label: "New version result", riskLevel: "NORMAL" }] },
    });
    assert.equal(nextVersion.status, 201);
    await prisma.user.update({ where: { id: firstScoredStudent.id }, data: { section } });
    const secondSession = await login(firstScoredStudent.email, temporary);
    const pinnedSubmission = await request(submitPath, secondSession.cookies, { ...answers, retainedAnswerAudience: "CARE_TEAM" });
    assert.equal(pinnedSubmission.status, 201);
    const pinnedResult = (await pinnedSubmission.json()).response;
    assert.equal(pinnedResult.totalScore, 7);
    assert.equal(pinnedResult.distressLabel, scoreBands[1].label);
    const overviewResponse = { surveyId: overviewFixture.id, waveId: overviewWave.id };
    await prisma.surveyResponse.createMany({
      data: [
        { ...overviewResponse, studentId: firstScoredStudent.id, totalScore: 8, maxScore: 10 },
        { ...overviewResponse, studentId: secondScoredStudent.id, totalScore: 10, maxScore: 20, scorePercent: 50 },
        { ...overviewResponse, studentId: student.id },
      ],
    });
    const overviewPath = "/api/student-development/surveys/overview";
    assert.equal((await request(overviewPath)).status, 401);
    assert.equal((await request(overviewPath, active.cookies)).status, 403);
    const overviewResult = await request(overviewPath, developmentSession.cookies);
    assert.equal(overviewResult.status, 200);
    assert.equal(overviewResult.headers.get("cache-control"), "private, no-store");
    const { summaries } = await overviewResult.json() as {
      summaries: Array<Record<string, unknown> & { surveyId: string }>;
    };
    const overviewRow = summaries.find((row) => row.surveyId === overviewFixture.id);
    assert.ok(overviewRow);
    assert.equal(typeof overviewRow.latestSubmittedAt, "string");
    assert.deepEqual(overviewRow, {
      surveyId: overviewFixture.id, responseCount: 3, scoredCount: 2,
      averageScore: null, maxScore: null, scorePercentSum: 130,
      latestSubmittedAt: overviewRow.latestSubmittedAt,
    });
    const screeningOverview = summaries.find((row) => row.surveyId === screening.id);
    assert.equal(screeningOverview?.averageScore, response?.totalScore);
    assert.equal(screeningOverview?.maxScore, response?.maxScore);

    const ghqTemplate = await prisma.survey.create({
      data: {
        title: "Synthetic GHQ-28 template", instrumentCode: "GHQ28",
        questions: { create: { type: "SINGLE_CHOICE", order: 1, prompt: "Original fixture question",
          options: [{ value: "one", label: "First" }, { value: "two", label: "Second" }] } },
      },
      include: { questions: true },
    });
    fixtureSurveyIds.push(ghqTemplate.id);
    const { snapshotQuestionsFromSurvey } = await import("../src/lib/survey-versioning");
    const draftVersion = await snapshotQuestionsFromSurvey(ghqTemplate.id, prisma);
    const [ghqQuestion] = ghqTemplate.questions;
    const updatedPrompt = "Latest saved fixture question";
    await prisma.surveyQuestion.update({ where: { id: ghqQuestion.id }, data: { prompt: updatedPrompt } });

    const ghqPath = `/api/student-development/surveys/${ghqTemplate.id}`;
    const ghqBands = [{ min: 1, max: 1, label: "Fixture GHQ follow-up", riskLevel: "MEDIUM" }];
    const publishGhq = await request(`${ghqPath}/publish-version`, developmentSession.cookies, { scoringRules: { scoreBands: ghqBands } });
    assert.equal(publishGhq.status, 201);
    const { version: ghqVersion } = await publishGhq.json();
    assert.equal(ghqVersion.id, draftVersion.id);
    assert.deepEqual(ghqVersion.scoringRules.scoreBands, ghqBands);
    assert.equal(await prisma.surveyWave.count({ where: { surveyId: ghqTemplate.id } }), 0);
    assert.equal((await prisma.surveyVersionQuestion.findFirstOrThrow({ where: { versionId: ghqVersion.id } })).prompt, updatedPrompt);

    const openedGhq = await request(`${ghqPath}/waves`, developmentSession.cookies, { label: "Fixture GHQ round", openNow: true });
    assert.equal(openedGhq.status, 201);
    const { wave: ghqWave } = await openedGhq.json();
    assert.equal(ghqWave.versionId, ghqVersion.id);

    const ghqCleared = await request(`${ghqPath}/publish-version`, developmentSession.cookies, { scoringRules: { scoreBands: [] } });
    assert.equal(ghqCleared.status, 201);
    assert.deepEqual((await ghqCleared.json()).version.scoringRules.scoreBands, []);

    const ghqSubmitted = await request(`/api/student/surveys/${ghqTemplate.id}/responses`, active.cookies, {
      waveId: ghqWave.id, answers: [{ questionId: ghqQuestion.id, value: "two" }],
    });
    assert.equal(ghqSubmitted.status, 201);
    assert.equal((await ghqSubmitted.json()).response.distressLabel, ghqBands[0].label);
    const ghqResponses = await request(`${ghqPath}/responses`, developmentSession.cookies);
    assert.equal(ghqResponses.status, 200);
    const [ghqResult] = (await ghqResponses.json()).responses;
    assert.equal(ghqResult.resultLabel, ghqBands[0].label);
    assert.equal(ghqResult.riskLevel, "MEDIUM");
    assert.equal(ghqResult.distressLevel, null);
    await prisma.surveyWave.update({ where: { id: ghqWave.id }, data: { status: "CLOSED" } });

    await prisma.user.update({ where: { id: advisor.id }, data: { isActive: false } });
    try {
      const sourceId = randomUUID();
      const fallback = await prisma.$transaction((tx) => recordHighRiskScreening({
        studentId: student.id, sourceId, sourceType: "SurveyResponse",
      }, tx));
      assert.equal(fallback.mode, "notify_staff_unassigned");
      assert.equal(await prisma.alert.count({
        where: { sourceId, type: "HIGH_RISK_SCREENING", recipientUserId: development.id },
      }), 1);
      assert.equal(await prisma.alert.count({ where: { sourceId, recipientUserId: admin.id } }), 0);
      assert.equal(await prisma.alert.count({ where: { sourceId, recipientUserId: executive.id } }), 0);
      const first = await prisma.alert.findFirstOrThrow({ where: { sourceId } });
      assert.ok(first.dueAt);
      const due = first.dueAt;
      const interval = 2 * 3_600_000;
      const group = { studentId: student.id, sourceId, sourceType: "SurveyResponse" as const };
      assert.ok((await dueScreenings(due, interval)).some(row => row.sourceId === sourceId));
      const claims = await Promise.all([1, 2].map(() =>
        prisma.$transaction(tx => claimScreeningReminder(tx, group, due, interval))));
      assert.equal(claims.filter(Boolean).length, 1);
      const copies = await prisma.alert.findMany({ where: { sourceId, isEscalation: true } });
      assert.equal(copies.length, fallback.notified);
      assert.ok(copies.every(row => row.escalationCount === 1 && !row.message.includes("Synthetic")));
      await prisma.alert.update({ where: { id: copies[0].id }, data: { status: "ACKNOWLEDGED", acknowledgedAt: due } });
      // รับทราบแล้วเลื่อนได้หนึ่งช่วง จากนั้นเตือนต่อจนกว่าจะมีการติดตามจริง
      const next = new Date(+due + interval);
      const justAcknowledged = new Date(+next - 1);
      assert.ok(!(await dueScreenings(justAcknowledged, interval)).some(row => row.sourceId === sourceId));
      const remindable = async () => (await dueScreenings(next, interval)).some(row => row.sourceId === sourceId);
      const openCase = await prisma.caseReferral.findFirst({
        where: { studentId: student.id, OR: [{ status: { in: ["PENDING", "ACCEPTED"] } }, { advisorId: { not: null }, createdAt: { gte: first.createdAt } }] },
      });
      assert.equal(openCase, null);
      assert.equal(await remindable(), true);
      const unreached = { studentId: student.id, advisorId: advisor.id, careDate: new Date(), topic: "Synthetic", action: "Synthetic" };
      await prisma.careRecord.create({ data: { ...unreached, careType: "ยังติดต่อไม่ได้" } });
      assert.equal(await remindable(), true);
      const contact = await prisma.careRecord.create({ data: { ...unreached, careType: "โทรศัพท์" } });
      assert.equal(await remindable(), false);
      assert.equal(await prisma.$transaction(tx => claimScreeningReminder(tx, group, next, interval)), undefined);
      await prisma.careRecord.delete({ where: { id: contact.id } });
      await prisma.alert.update({ where: { id: copies[0].id }, data: { status: "CLOSED", closedAt: due } });
      assert.equal(await remindable(), true);
      await prisma.alert.update({ where: { id: copies[0].id }, data: { resolutionNote: "Synthetic" } });
      assert.equal(await remindable(), false);
      assert.equal(await prisma.alert.count({ where: { sourceId, recipientUserId: advisor.id } }), 0);
    } finally {
      await prisma.user.update({ where: { id: advisor.id }, data: { isActive: true } });
    }

    const assigned = await login(advisor.email, temporary);
    const outsider = await createFixture(Role.ADVISOR);
    const outsideSession = await login(outsider.email, temporary);
    const advisorStudentPath = `/api/advisor/students/${student.id}`;
    const advisorHistory = await request(`${advisorStudentPath}/assessment-history`, assigned.cookies);
    assert.equal(advisorHistory.status, 200);
    const advisorTimeline = await advisorHistory.json();
    assert.ok(!JSON.stringify(advisorTimeline).includes("retainedResponseId"));
    assert.ok(!JSON.stringify(advisorTimeline).includes(retainedValue));
    const advisorAnswersPath = `${advisorStudentPath}/assessment-history/${response.id}/answers`;
    assert.equal((await request(advisorAnswersPath, assigned.cookies)).status, 404);
    const advisorReview = await request(`/api/advisor/screening-reviews/${response.id}`, assigned.cookies);
    assert.equal(advisorReview.status, 200);
    assert.equal("answers" in (await advisorReview.json()).detail, false);
    assert.equal((await request(`/api/advisor/screening-reviews/${response.id}`, outsideSession.cookies)).status, 404);

    process.env.EXECUTIVE_DETAILS_ENABLED = "true";
    const executiveHistoryPath = `/api/executive/students/${student.id}/assessment-history`;
    const executiveAnswerPath = `${executiveHistoryPath}/${response.id}/answers`;
    const executiveExportPath = `${executiveHistoryPath}/export`;
    const executiveHistory = await request(executiveHistoryPath, executiveSession.cookies);
    assert.equal(executiveHistory.status, 200);
    const executiveTimeline = await executiveHistory.json();
    // ผู้บริหารเห็นผลรายรอบ แต่ต้องไม่เห็นคำตอบดิบหรือรหัสที่ใช้เปิดคำตอบ
    assert.ok(executiveTimeline.timeline.some((entry: { id: string }) => entry.id === `response:${response.id}`));
    assert.ok(!JSON.stringify(executiveTimeline).includes("retainedResponseId"));
    assert.ok(!JSON.stringify(executiveTimeline).includes(retainedValue));
    assert.equal((await request(executiveAnswerPath, executiveSession.cookies)).status, 404);
    const executiveExport = await request(executiveExportPath, executiveSession.cookies);
    assert.equal(executiveExport.status, 200);
    assert.equal(executiveExport.headers.get("cache-control"), "private, no-store");
    const executiveExportData = await executiveExport.json();
    assert.equal("answers" in executiveExportData, false);
    assert.ok(!JSON.stringify(executiveExportData).includes(retainedValue));
    const exportedResult = executiveExportData.responses.find(({ responseId }: { responseId: string }) => responseId === `response:${response.id}`);
    assert.equal(exportedResult?.totalScore, 7);
    assert.equal((await request(executiveExportPath, assigned.cookies)).status, 403);
    assert.equal((await request(`/api/executive/students/${stranger.id}/assessment-history/${response.id}/answers`, executiveSession.cookies)).status, 404);
    assert.equal((await request(`/api/executive/students/${firstScoredStudent.id}/assessment-history/${pinnedResult.id}/answers`, executiveSession.cookies)).status, 404);
    const careTeamExport = await request(`/api/executive/students/${firstScoredStudent.id}/assessment-history/export`, executiveSession.cookies);
    assert.equal(careTeamExport.status, 200);
    assert.ok(!(await careTeamExport.text()).includes(retainedValue));
    const answerAudits = await prisma.auditLog.findMany({
      where: { action: { in: ["admin.survey.answers.export", "executive.assessment-history.view", "executive.assessment-history.export"] } },
      select: { action: true, description: true },
    });
    assert.deepEqual(answerAudits.map(({ action }) => action).sort(), [
      "admin.survey.answers.export", "executive.assessment-history.export",
      "executive.assessment-history.export", "executive.assessment-history.view",
    ]);
    assert.ok(!JSON.stringify(answerAudits).includes(retainedValue));
    process.env.EXECUTIVE_DETAILS_ENABLED = "false";
    assert.equal((await request(executiveAnswerPath, executiveSession.cookies)).status, 403);
    assert.equal((await request(executiveExportPath, executiveSession.cookies)).status, 403);
    const referralBody = { target: "COUNSELING_CENTER", reason: "Synthetic follow-up" };
    assert.equal((await request(`${advisorStudentPath}/referrals`, outsideSession.cookies, referralBody)).status, 403);
    const createdReferral = await request(`${advisorStudentPath}/referrals`, assigned.cookies, referralBody);
    assert.equal(createdReferral.status, 201);
    const { referral } = await createdReferral.json();
    const healthSession = await login(recipient.email, temporary);
    const referralPath = `/api/mental-health/referrals/${referral.id}/status`;
    const specialistAnswersPath = `/api/mental-health/students/${student.id}/assessment-history/${response.id}/answers`;
    const triageHistory = await request(`/api/mental-health/referrals/${referral.id}/history`, healthSession.cookies);
    assert.equal(triageHistory.status, 200);
    const triageOverview = await triageHistory.json();
    assert.ok(!JSON.stringify(triageOverview).includes("retainedResponseId"));
    assert.equal((await request(specialistAnswersPath, healthSession.cookies)).status, 404);
    assert.equal((await request(referralPath, healthSession.cookies, { status: "ACCEPTED" }, "PATCH")).status, 200);
    await prisma.$transaction([
      prisma.consultationRequest.createMany({ data: Array.from({ length: 105 }, () => ({
        studentId: student.id,
        teacherId: advisor.id,
        topic: "Synthetic consultation history",
        status: "CLOSED" as const,
      })) }),
      prisma.caseReferral.createMany({ data: Array.from({ length: 61 }, (_, index) => ({
        studentId: student.id,
        advisorId: advisor.id,
        requestedSpecialistId: index === 60 ? advisor.id : null,
        target: "COUNSELING_CENTER" as const,
        status: "CLOSED" as const,
        reason: "Synthetic referral history",
      })) }),
    ]);
    const clinicalHistory = await request(`/api/mental-health/referrals/${referral.id}/history`, healthSession.cookies);
    assert.equal(clinicalHistory.status, 200);
    const clinicalOverview = await clinicalHistory.json();
    assert.ok(!JSON.stringify(clinicalOverview).includes("retainedResponseId"));
    assert.equal(clinicalOverview.consultationTotal, triageOverview.consultationTotal + 105);
    assert.equal(clinicalOverview.referrals.total, triageOverview.referrals.total + 60);
    assert.equal(clinicalOverview.referrals.open, triageOverview.referrals.open);
    assert.ok(clinicalOverview.activity.length <= 40);
    assert.equal((await request(specialistAnswersPath, healthSession.cookies)).status, 404);
    assert.equal((await request(referralPath, healthSession.cookies, { status: "CLOSED", closedReason: " " }, "PATCH")).status, 400);
    assert.equal((await request(referralPath, healthSession.cookies, { status: "CLOSED", closedReason: "Synthetic closure" }, "PATCH")).status, 200);
    assert.equal((await prisma.caseReferral.findUnique({ where: { id: referral.id } }))?.status, "CLOSED");

    assert.equal((await request("/api/admin/system/settings", owner.cookies, {
      maintenanceEnabled: true,
    }, "PATCH")).status, 200);
    const blockedConsultation = await request("/api/student/consultation-requests", active.cookies, consultation);
    assert.equal(blockedConsultation.status, 503);
    assert.equal((await blockedConsultation.json()).maintenance, true);
    const publicSettings = await request("/api/site-settings/public");
    assert.equal(publicSettings.status, 200);
    assert.equal((await publicSettings.json()).maintenanceEnabled, true);
    assert.equal((await request("/api/admin/system/settings", owner.cookies, {
      maintenanceEnabled: false,
    }, "PATCH")).status, 200);

    assert.equal((await request("/api/auth/me", active.cookies)).status, 200);
    const rosterPath = "/api/admin/roster";
    const rosterQuery = `directory=students&search=${rosterFixtureTag}&pageSize=100`;
    assert.equal((await request(`${rosterPath}?${rosterQuery}`)).status, 401);
    assert.equal((await request(`${rosterPath}?${rosterQuery}`, executiveSession.cookies)).status, 403);
    assert.equal((await request(`${rosterPath}?directory=students&pageSize=101`, owner.cookies)).status, 400);
    const studentYearTwo = await prisma.user.count({ where: { role: Role.STUDENT, studyYear: 2 } });
    const studentYearThree = await prisma.user.count({ where: { role: Role.STUDENT, studyYear: 3 } });
    const baseSummary = await (await request(`${rosterPath}/summary`, owner.cookies)).json();
    await prisma.user.createMany({ data: Array.from({ length: 2503 }, (_, index) => ({
      role: Role.STUDENT,
      name: `${rosterFixtureTag} ${String(index).padStart(4, "0")}`,
      email: `${rosterFixtureTag}-${index}@test.invalid`,
      password,
      studyYear: index === 2502 ? 3 : 2,
      isActive: index !== 2502,
    })) });
    // ส่งออกครบทุกหน้าตามตัวกรอง เฉพาะผู้ดูแลระบบ และมีบันทึกผู้ดาวน์โหลด
    const exportPath = `${rosterPath}/export?directory=students&search=${rosterFixtureTag}`;
    assert.equal((await request(exportPath)).status, 401);
    assert.equal((await request(exportPath, executiveSession.cookies)).status, 403);
    assert.equal((await request(`${rosterPath}/export?directory=students&role=ADMIN`, owner.cookies)).status, 400);
    const exported = await (await request(`${exportPath}&status=active`, owner.cookies)).json();
    assert.equal(exported.users.length, 2502);
    assert.equal("password" in exported.users[0], false);
    const exportAudit = await prisma.auditLog.findFirstOrThrow({ where: { action: "admin.roster.export" }, orderBy: { createdAt: "desc" } });
    assert.match(exportAudit.description, /directory=students count=2502/);
    const adminReport = await (await request("/api/admin/reports/summary", owner.cookies)).json();
    assert.equal(adminReport.members.students, await prisma.user.count({ where: { role: Role.STUDENT } }));
    assert.equal((await request("/api/admin/reports/period?kind=month&value=2026-12", owner.cookies)).status, 200);
    const tail = await request(`${rosterPath}?${rosterQuery}&page=999`, owner.cookies);
    assert.equal(tail.status, 200);
    const tailPage = await tail.json();
    assert.equal(tailPage.page, 26);
    assert.equal(tailPage.total, 2503);
    assert.equal(tailPage.users.length, 3);
    assert.equal(tailPage.users[0].email, `${rosterFixtureTag}-2500@test.invalid`);
    const filteredRoster = await (await request(`${rosterPath}?${rosterQuery}&year=3&status=inactive`, owner.cookies)).json();
    assert.equal(filteredRoster.total, 1);
    assert.equal(filteredRoster.users[0].email, `${rosterFixtureTag}-2502@test.invalid`);
    assert.equal(filteredRoster.yearCounts.find((row: { studyYear: number }) => row.studyYear === 2)?.count, studentYearTwo + 2502);
    assert.equal(filteredRoster.yearCounts.find((row: { studyYear: number }) => row.studyYear === 3)?.count, studentYearThree + 1);
    process.env.EXECUTIVE_DETAILS_ENABLED = "true";
    const executiveRoster = `/api/executive/students?search=${rosterFixtureTag}`;
    assert.equal((await request(`${executiveRoster}&page=101`, active.cookies)).status, 403);
    assert.equal((await request(`${executiveRoster}&page=100001`, executiveSession.cookies)).status, 400);
    const executiveTailResponse = await request("/api/executive/students", executiveSession.cookies, {
      search: rosterFixtureTag, page: "999", year: "2", risk: "none",
    });
    assert.equal(executiveTailResponse.status, 200);
    assert.match(executiveTailResponse.headers.get("cache-control") ?? "", /no-store/);
    const executiveTail = await executiveTailResponse.json();
    assert.equal(executiveTail.page, 251);
    assert.equal(executiveTail.total, 2502);
    assert.equal(executiveTail.students.length, 2);
    assert.equal(executiveTail.counts.none, 2502);
    assert.equal(executiveTail.counts.normal, 0);
    assert.ok(executiveTail.students.every((row: Record<string, unknown>) => !("email" in row || "phone" in row || "wellnessSignals" in row)));
    const executiveEarlier = await (await request(`${executiveRoster}&page=250&year=2`, executiveSession.cookies)).json();
    const earlierIds = new Set(executiveEarlier.students.map((row: { id: string }) => row.id));
    assert.equal(earlierIds.size, 10);
    assert.ok(executiveTail.students.every((row: { id: string }) => !earlierIds.has(row.id)));
    const emptyExecutive = await (await request(`${executiveRoster}&year=3`, executiveSession.cookies)).json();
    assert.deepEqual({ total: emptyExecutive.total, students: emptyExecutive.students }, { total: 0, students: [] });
    const lastStudentId = executiveTail.students[1].id;
    await prisma.studentAssessment.create({ data: {
      studentId: lastStudentId, instrument: "ST5", totalScore: 12, riskLevel: "HIGH", assessedAt: new Date(),
    } });
    await prisma.studentWellnessTrendSummary.create({ data: {
      studentId: lastStudentId, signalCode: "SELF_HARM_CRISIS", firstDetectedAt: new Date(), lastDetectedAt: new Date(),
    } });
    const crisisRoster = await (await request(`${executiveRoster}&year=2&risk=crisis`, executiveSession.cookies)).json();
    assert.equal(crisisRoster.total, 1);
    assert.equal(crisisRoster.counts.none, 2501);
    assert.equal(crisisRoster.counts.high, 1);
    assert.equal(crisisRoster.students[0].id, lastStudentId);
    const assignmentsPath = `/api/student-development/surveys/${overviewFixture.id}/waves/${overviewWave.id}/assignments`;
    const assignmentStudents = await prisma.user.findMany({
      where: { email: { startsWith: rosterFixtureTag } }, orderBy: { email: "asc" }, take: 12, select: { id: true },
    });
    await prisma.surveyAssignment.createMany({ data: assignmentStudents.map(({ id }, index) => ({
      studentId: id, waveId: overviewWave.id, completedAt: index === 0 ? new Date() : null,
    })) });
    assert.equal((await request(`${assignmentsPath}?page=2`, active.cookies)).status, 403);
    assert.equal((await request(`${assignmentsPath}?page=0`, developmentSession.cookies)).status, 400);
    const assignmentTail = await (await request(`${assignmentsPath}?page=999&status=pending`, developmentSession.cookies)).json();
    assert.equal(assignmentTail.page, 2);
    assert.equal(assignmentTail.assignments.length, 1);
    assert.deepEqual(assignmentTail.summary, { total: 12, completed: 1, pending: 11, overdue: 0 });
    assert.equal((await (await request(`${assignmentsPath}?status=completed&page=1`, developmentSession.cookies)).json()).assignments[0].studentId, assignmentStudents[0].id);
    const multiRole = await prisma.user.create({ data: {
      role: Role.INSTRUCTOR, additionalRoles: [Role.ADVISOR], name: rosterFixtureTag,
      email: `${rosterFixtureTag}-staff@test.invalid`, password,
    } });
    const staff = await (await request(`${rosterPath}?directory=staff&role=ADVISOR&search=${rosterFixtureTag}`, owner.cookies)).json();
    assert.deepEqual(staff.users.map((row: { id: string }) => row.id), [multiRole.id]);
    const advisors = await (await request("/api/admin/staff?role=ADVISOR", owner.cookies)).json();
    assert.ok(advisors.staff.some((row: { id: string }) => row.id === multiRole.id));
    const summary = await (await request(`${rosterPath}/summary`, owner.cookies)).json();
    assert.deepEqual(summary, {
      students: baseSummary.students + 2503,
      staff: baseSummary.staff + 1,
      activeAccounts: baseSummary.activeAccounts + 2503,
      activeStudents: baseSummary.activeStudents + 2502,
    });

    const referralNeedle = randomUUID();
    await prisma.user.update({ where: { id: student.id }, data: { studyYear: 4 } });
    await prisma.caseReferral.createMany({ data: Array.from({ length: 301 }, (_, index) => ({
      studentId: student.id,
      advisorId: advisor.id,
      target: "STUDENT_DEVELOPMENT",
      reason: index === 0 ? referralNeedle : "Synthetic pagination case",
      createdAt: new Date(Date.now() - (302 - index) * 60_000),
    })) });
    const searchNeedle = randomUUID();
    const searchableReferral = await prisma.caseReferral.create({ data: {
      studentId: student.id, advisorId: advisor.id, target: "COUNSELING_CENTER", status: "CLOSED", reason: searchNeedle,
    } });
    const referralFilter = { studyYear: 4, target: "STUDENT_DEVELOPMENT", status: "PENDING" } as const;
    const firstReferralPage = await listExecutiveReferralCases(prisma, { ...referralFilter, page: 1 });
    const lastReferralPage = await listExecutiveReferralCases(prisma, { ...referralFilter, page: 31 });
    assert.equal(firstReferralPage.stats.total, 301);
    assert.equal(firstReferralPage.items.length, 10);
    assert.equal(lastReferralPage.items.length, 1);
    // เหตุผลของงานสวัสดิการต้องไม่แสดงและค้นไม่พบจากฝั่งผู้บริหาร
    assert.equal(lastReferralPage.items[0].reason, WELFARE_REFERRAL_LABEL);
    assert.equal((await listExecutiveReferralCases(prisma, { studyYear: "ALL", search: referralNeedle, page: 1 })).stats.total, 0);
    const referralSearch = await listExecutiveReferralCases(prisma, { studyYear: "ALL", search: searchNeedle, page: 1 });
    assert.equal(referralSearch.stats.total, 1);
    assert.equal(referralSearch.items[0]?.id, searchableReferral.id);
    const privateReferralSearch = await request("/api/executive/referrals", executiveSession.cookies, {
      search: searchNeedle, page: "1", studyYear: "4",
    });
    assert.equal(privateReferralSearch.status, 200);
    assert.match(privateReferralSearch.headers.get("cache-control") ?? "", /no-store/);
    assert.equal((await privateReferralSearch.json()).items[0]?.id, searchableReferral.id);
    process.env.EXECUTIVE_DETAILS_ENABLED = "false";

    const otherAdmin = await createFixture(Role.ADMIN);
    const otherAdminSession = await login(otherAdmin.email, temporary);
    assert.equal(await prisma.user.count({ where: buildActiveAdminCountWhere() }), 2);
    const selfImport = await request("/api/admin/staff/import", owner.cookies, {
      rows: [{ name: admin.name, email: admin.email, roles: ["ADVISOR"] }],
    });
    assert.equal(selfImport.status, 200);
    assert.equal((await selfImport.json()).summary.failed, 1);
    assert.equal((await prisma.user.findUnique({ where: { id: admin.id } }))?.role, Role.ADMIN);
    const updateAdmin = (target: typeof admin, cookies: string) => request(
      `/api/admin/users/${target.id}`, cookies,
      { role: "ADMIN", name: target.name, email: target.email, employeeId: `INTEGRATION-${target.id.slice(-8)}`, status: "inactive" },
      "PUT",
    );
    // รอให้ทั้งสองคำขอผ่าน authorization และเข้าคิว lock ก่อนปล่อยให้แก้ข้อมูล
    const updates = await prisma.$transaction(async (tx) => {
      await lockActiveAdminChanges(tx);
      const requests = [updateAdmin(admin, otherAdminSession.cookies), updateAdmin(otherAdmin, owner.cookies)];
      for (let attempt = 0; attempt < 60; attempt += 1) {
        const [{ count }] = await tx.$queryRaw<Array<{ count: number }>>`
          SELECT count(*)::integer AS count FROM pg_locks
          WHERE locktype = 'advisory' AND classid = 1314210625 AND objid = 1 AND NOT granted`;
        if (count === 2) return requests;
        await delay(25);
      }
      throw new Error("Both admin updates must wait on the shared transaction lock");
    });
    const adminResults = await Promise.all(updates);
    assert.deepEqual(adminResults.map((response) => response.status).sort(), [200, 409]);
    assert.equal(await prisma.user.count({ where: buildActiveAdminCountWhere() }), 1);
  } finally {
    http.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
    try {
      await prisma.$transaction([
        ...(settingsBefore ? [prisma.siteSettings.update({
          where: { id: SITE_SETTINGS_ID },
          data: {
            maintenanceEnabled: settingsBefore.maintenanceEnabled,
            publicAnnouncement: settingsBefore.publicAnnouncement ?? Prisma.DbNull,
            studentAnnouncement: settingsBefore.studentAnnouncement ?? Prisma.DbNull,
            updatedByUserId: settingsBefore.updatedByUserId,
            updatedAt: settingsBefore.updatedAt,
          },
        })] : []),
        prisma.auditLog.deleteMany({ where: { OR: [
          { actorUserId: { in: fixtureIds } },
          { entityId: { in: fixtureIds } },
          { ipAddress: { in: ["192.0.2.20", "192.0.2.21"] } },
        ] } }),
        prisma.trafficLog.deleteMany({ where: { actorUserId: { in: fixtureIds } } }),
        prisma.mentalHealthAppointment.deleteMany({ where: { studentId: { in: fixtureIds } } }),
        prisma.studentAdvisorAssignment.deleteMany({ where: { studentId: { in: fixtureIds } } }),
        prisma.careRecord.deleteMany({ where: { studentId: { in: fixtureIds } } }),
        prisma.consultationRequest.deleteMany({ where: { studentId: { in: fixtureIds } } }),
        prisma.caseReferral.deleteMany({ where: { studentId: { in: fixtureIds } } }),
        prisma.surveyResponse.deleteMany({ where: { surveyId: { in: fixtureSurveyIds } } }),
        prisma.survey.deleteMany({ where: { id: { in: fixtureSurveyIds } } }),
        prisma.user.deleteMany({ where: { id: { in: fixtureIds } } }),
        prisma.user.deleteMany({ where: { email: { startsWith: `${rosterFixtureTag}-`, endsWith: "@test.invalid" } } }),
      ]);
    } finally {
      if (announcementImageFile) await deleteSiteMediaImage(announcementImageFile);
      await prisma.$disconnect();
    }
  }
}

main().then(() => {
  console.log("Core integration passed: credentials, refresh, privacy, peer chat and SOS retirement, legacy SOS handling, assigned advisor and selected specialist consultations, direct bookings, maintenance, account deletion, admin concurrency, survey rollback and retry, reminders, screening, referral pagination, roster pagination and announcements");
}).catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : "Core integration failed");
  process.exitCode = 1;
});
