import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { Prisma, Role } from "@prisma/client";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

test("ฝ่ายพัฒนานักศึกษาจัดการแบบสอบถามและประกาศผ่าน API", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.AUTH_COOKIE_SECURE = "false";
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();

  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const { SITE_SETTINGS_ID } = await import("../src/lib/site-settings");
  const priorSettings = await prisma.siteSettings.findUnique({ where: { id: SITE_SETTINGS_ID } });
  const http = app.listen(0, "127.0.0.1");
  const userIds: string[] = [];
  let surveyId: string | undefined;
  t.after(async () => {
    http.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
    try {
      await prisma.$transaction(async (tx) => {
        if (priorSettings) {
          await tx.siteSettings.update({
            where: { id: SITE_SETTINGS_ID },
            data: {
              publicAnnouncement: priorSettings.publicAnnouncement ?? Prisma.DbNull,
              studentAnnouncement: priorSettings.studentAnnouncement ?? Prisma.DbNull,
              updatedByUserId: priorSettings.updatedByUserId,
              updatedAt: priorSettings.updatedAt,
            },
          });
        } else {
          await tx.siteSettings.deleteMany({ where: { id: SITE_SETTINGS_ID } });
        }
        if (surveyId) await tx.survey.deleteMany({ where: { id: surveyId } });
        await tx.auditLog.deleteMany({ where: { actorUserId: { in: userIds } } });
        await tx.trafficLog.deleteMany({ where: { actorUserId: { in: userIds } } });
        await tx.user.deleteMany({ where: { id: { in: userIds } } });
      });
    } finally {
      await prisma.$disconnect();
    }
  });

  await once(http, "listening");
  const address = http.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const request = (path: string, cookie = "", method = "GET", body?: unknown) =>
    fetch(baseUrl + path, {
      method,
      headers: { cookie, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const password = `Fixture-${randomUUID()}`;
  const passwordHash = await bcrypt.hash(password, 4);
  const login = async (role: Role, additionalRoles: Role[] = []) => {
    const email = `${randomUUID()}@test.invalid`;
    const user = await prisma.user.create({
      data: { role, additionalRoles, email, password: passwordHash, name: "Student development content fixture" },
    });
    userIds.push(user.id);
    const response = await request("/api/auth/login", "", "POST", { identifier: email, password: await fixturePassword(email, password) });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  };

  const development = await login(Role.STUDENT_DEVELOPMENT);
  const admin = await login(Role.ADMIN);
  const multiRole = await login(Role.ADMIN, [Role.STUDENT_DEVELOPMENT]);
  const student = await login(Role.STUDENT);
  const surveysPath = "/api/student-development/surveys";
  const announcementsPath = "/api/student-development/announcements";
  for (const path of [surveysPath, announcementsPath]) {
    assert.equal((await request(path)).status, 401);
    assert.equal((await request(path, admin)).status, 403);
    assert.equal((await request(path, student)).status, 403);
    assert.equal((await request(path, multiRole)).status, 200);
  }
  assert.equal((await request("/api/admin/surveys", admin)).status, 404);
  assert.equal((await request("/api/admin/system/announcements", admin)).status, 404);
  assert.equal((await request("/api/admin/system/settings", development)).status, 403);

  const draft = {
    title: "Synthetic development survey",
    questions: [{ type: "SCALE", prompt: "Synthetic question", minValue: 1, maxValue: 10 }],
  };
  assert.equal((await request(surveysPath, admin, "POST", draft)).status, 403);
  const surveyResponse = await request(surveysPath, development, "POST", draft);
  assert.equal(surveyResponse.status, 201);
  const { survey } = await surveyResponse.json() as { survey: { id: string; title: string } };
  surveyId = survey.id;
  assert.equal(survey.title, draft.title);
  assert.equal((await request(`${surveysPath}/${surveyId}/publish-version`, development, "POST", {})).status, 201);
  const scheduled = await request(`${surveysPath}/${surveyId}/waves`, development, "POST", {
    label: "Synthetic screening round",
    opensAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });
  assert.equal(scheduled.status, 201);
  assert.equal((await scheduled.json()).wave.status, "SCHEDULED");
  assert.equal((await request(`${surveysPath}/${surveyId}/waves`, development)).status, 200);
  assert.equal((await request(`${surveysPath}/${surveyId}/responses/export`, admin)).status, 403);
  assert.equal((await request(`${surveysPath}/${surveyId}/responses/export`, development)).status, 200);

  const configResponse = await request(announcementsPath, development);
  assert.equal(configResponse.status, 200);
  const config = await configResponse.json() as {
    public: { revision: string };
    student: { revision: string };
    surveys: Array<{ id: string }>;
  };
  assert.ok(config.surveys.some((item) => item.id === surveyId));
  const notice = {
    audience: "public",
    revision: config.public.revision,
    enabled: true,
    title: "Synthetic public announcement",
    message: "Announcement from Student Development",
    snoozeDays: 3,
  };
  assert.equal((await request(announcementsPath, admin, "PATCH", notice)).status, 403);
  assert.equal((await request(announcementsPath, development, "PATCH", notice)).status, 200);
  assert.equal((await request(announcementsPath, development, "PATCH", notice)).status, 409);
  const publicResponse = await request("/api/site-settings/public");
  assert.equal(publicResponse.status, 200);
  const publicSettings = await publicResponse.json() as { announcement: { title: string } };
  assert.equal(publicSettings.announcement.title, notice.title);

  const studentNotice = await request(announcementsPath, development, "PATCH", {
    ...notice,
    audience: "student",
    revision: config.student.revision,
    title: "Synthetic student announcement",
  });
  assert.equal(studentNotice.status, 200);
  const { revision } = await studentNotice.json() as { revision: string };
  const reminder = await request(announcementsPath, development, "PATCH", {
    audience: "surveyReminder",
    revision,
    surveyMode: "selected",
    surveyIds: [surveyId],
    surveySnoozeDays: 5,
  });
  assert.equal(reminder.status, 200);
  assert.deepEqual((await reminder.json()).surveyIds, [surveyId]);
});
