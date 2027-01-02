import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { Prisma, Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fixturePassword } from "./fixture-password";
import { validateTestDatabaseEnvironment } from "./test-database-env";

type Person = { id: string; name: string; cookie: string };

test("แอดมินเขียนหน้าเว็บเองได้ ผู้ชมเห็นเฉพาะหน้าที่เผยแพร่ และแก้ข้อความหน้าแรกได้", async (t) => {
  if (!process.env.DATABASE_URL) await import("./load-test-env");
  validateTestDatabaseEnvironment(process.env);
  Object.assign(process.env, {
    NODE_ENV: "test", AUTH_COOKIE_SECURE: "false", EMAIL_PROVIDER: "disabled", API_WRITE_RATE_LIMIT_MAX: "200",
    JWT_ACCESS_SECRET: randomUUID(), JWT_REFRESH_SECRET: randomUUID(),
    FIELD_ENCRYPTION_KEYS: `test:${Buffer.alloc(32, 7).toString("base64")}`,
  });
  const { default: app } = await import("../src/index");
  const { prisma } = await import("../src/lib/prisma");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const userIds: string[] = [];
  const key = `t${randomUUID().slice(0, 8)}`;
  const saved = await prisma.siteSettings.findUnique({ where: { id: "default" }, select: { homeTexts: true, seoPages: true } });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      const mine = { in: userIds };
      await prisma.alert.deleteMany({ where: { OR: [{ recipientUserId: mine }, { studentId: mine }] } });
      await prisma.contentPage.deleteMany({ where: { slug: { startsWith: key } } });
      await prisma.siteSettings.updateMany({ where: { id: "default" }, data: { homeTexts: (saved?.homeTexts ?? Prisma.DbNull) as Prisma.InputJsonValue, seoPages: (saved?.seoPages ?? Prisma.DbNull) as Prisma.InputJsonValue } });
      await prisma.auditLog.deleteMany({ where: { actorUserId: mine } });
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
  const password = `Fixture-${randomUUID()}`;
  const hash = await bcrypt.hash(password, 4);
  const signUp = async (label: string, role: Role): Promise<Person> => {
    const user = await prisma.user.create({ data: { role, email: `${randomUUID()}@test.invalid`, password: hash, name: `${key} ${label}` } });
    userIds.push(user.id);
    const login = await call("", "POST", "/api/auth/login", { identifier: user.email, password: await fixturePassword(user.email!, password) });
    assert.equal(login.status, 200);
    return { id: user.id, name: user.name, cookie: login.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ") };
  };
  const [admin, developer] = await Promise.all([signUp("Admin", Role.ADMIN), signUp("Developer", Role.STUDENT_DEVELOPMENT)]);
  const path = "/api/admin/content-pages";
  const input = {
    kind: "COURSE", slug: `${key}-nursing-4m`, title: "หลักสูตรสมมติ", summary: "สรุป", body: "## หัวข้อ\nเนื้อหา",
    metaTitle: "Meta ของหน้า", metaDescription: "คำอธิบาย", isPublished: false, sortOrder: 1,
  };
  const open = (kind: string, slug: string) => call("", "GET", `/api/site-settings/pages/${kind}/${slug}`);
  const listed = async () => (await call("", "GET", "/api/site-settings/pages")).data.pages.filter(({ slug }: { slug: string }) => slug.startsWith(key));

  await t.test("เฉพาะแอดมินจัดการได้ และข้อมูลผิดรูปแบบถูกปฏิเสธ", async () => {
    for (const cookie of ["", developer.cookie]) {
      assert.ok([401, 403].includes((await call(cookie, "GET", path)).status));
      assert.ok([401, 403].includes((await call(cookie, "POST", path, input)).status));
    }
    for (const wrong of [{ ...input, slug: "ไทย" }, { ...input, slug: "a/b" }, { ...input, title: "" }, { ...input, extra: 1 }, { ...input, kind: "HOME" }]) {
      assert.equal((await call(admin.cookie, "POST", path, wrong)).status, 400);
    }
  });

  await t.test("ฉบับร่างไม่ถูกเปิดเผย เผยแพร่แล้วทุกคนอ่านได้ และลิงก์ซ้ำไม่ได้", async () => {
    const created = await call(admin.cookie, "POST", path, input);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal((await open("COURSE", input.slug)).status, 404);
    assert.deepEqual(await listed(), []);
    assert.equal((await call(admin.cookie, "POST", path, input)).status, 409);
    assert.equal((await call(admin.cookie, "POST", path, { ...input, kind: "PAGE" })).status, 201);

    const url = `${path}/${created.data.page.id}`;
    const published = await call(admin.cookie, "PUT", url, { ...input, isPublished: true, updatedAt: created.data.page.updatedAt });
    assert.equal(published.status, 200, JSON.stringify(published.data));
    const page = (await open("COURSE", input.slug)).data.page;
    assert.equal(page.metaTitle, input.metaTitle);
    assert.equal("updatedByUserId" in page || "id" in page, false);
    assert.equal((await open("PAGE", input.slug)).status, 404);
    assert.equal((await listed()).length, 1);

    assert.equal((await call(admin.cookie, "PUT", url, { ...input, updatedAt: created.data.page.updatedAt })).status, 409);
    assert.equal((await call(admin.cookie, "DELETE", url)).status, 200);
    assert.equal((await call(admin.cookie, "DELETE", url)).status, 404);
    assert.equal((await open("COURSE", input.slug)).status, 404);
    const actions = await prisma.auditLog.findMany({ where: { actorUserId: admin.id }, select: { action: true } });
    for (const action of ["create", "update", "delete"]) assert.ok(actions.some((row) => row.action === `admin.content-page.${action}`), action);
  });

  await t.test("แก้ข้อความหน้าแรกได้ และค่า Meta เดิมที่ยังไม่มีหน้าใหม่ยังอ่านได้", async () => {
    const homeTexts = { heading: "วันนี้เป็นอย่างไร", assessmentTitle: "", assessmentDescription: "", supportHeading: "" };
    const settings = "/api/admin/system/settings";
    assert.equal((await call(developer.cookie, "PATCH", settings, { homeTexts })).status, 403);
    assert.equal((await call(admin.cookie, "PATCH", settings, { homeTexts: { ...homeTexts, html: "x" } })).status, 400);
    assert.equal((await call(admin.cookie, "PATCH", settings, { homeTexts })).status, 200);
    const old = { title: "เดิม", description: "" };
    await prisma.siteSettings.update({ where: { id: "default" }, data: { seoPages: { "/": old, "/activities": old, "/videos": old } } });
    const { data } = await call("", "GET", "/api/site-settings/public");
    assert.deepEqual(data.homeTexts, homeTexts);
    assert.equal(data.seoPages["/"].title, "เดิม");
    assert.deepEqual(data.seoPages["/course"], { title: "", description: "" });
  });
});
