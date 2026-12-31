import assert from "node:assert/strict";
import test from "node:test";
import jwt from "jsonwebtoken";
import { invalidateSiteSettingsCache } from "../lib/site-settings";
import { useFakePrisma } from "../test-support/fake-prisma";
import { maintenanceMiddleware } from "./maintenance.middleware";

const secret = "synthetic-only-secret-for-unit-test";

async function run(req: Record<string, unknown>) {
  let passed = false;
  let status = 0;
  let body: any;
  const res: any = { status: (code: number) => { status = code; return res; }, json: (value: unknown) => { body = value; } };
  await maintenanceMiddleware({ method: "GET", path: "/api/student/x", ...req } as never, res, () => { passed = true; });
  return { passed, status, body };
}

test("maintenanceMiddleware: ปิดระบบแล้วบล็อกผู้ใช้ทั่วไป แต่แอดมินผ่าน", async (t) => {
  const previous = process.env.JWT_ACCESS_SECRET;
  process.env.JWT_ACCESS_SECRET = secret;
  invalidateSiteSettingsCache();
  t.after(() => {
    if (previous === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = previous;
    invalidateSiteSettingsCache();
  });
  let user: unknown = null;
  useFakePrisma(t, {
    siteSettings: { findUnique: async () => ({ maintenanceEnabled: true, maintenanceMessage: " " }) },
    user: { findUnique: async () => user },
  });
  const cookie = (token: string) => ({ cookies: { accessToken: token } });
  const token = cookie(jwt.sign({ userId: "u1", role: "ADMIN" }, secret));

  const blocked = await run({});
  assert.deepEqual([blocked.passed, blocked.status, blocked.body.maintenance], [false, 503, true]);
  assert.ok(blocked.body.message.includes("ปิดปรับปรุง"));
  assert.equal((await run({ user: { role: "ADMIN" } })).passed, true);
  assert.equal((await run(cookie("not-a-token"))).status, 503);
  assert.equal((await run(cookie(jwt.sign({ role: "ADMIN" }, secret)))).status, 503);
  // บทบาทในโทเคนเชื่อไม่ได้ ต้องยืนยันจากบัญชีที่ยังเปิดใช้งาน
  user = { id: "u1", role: "ADMIN", additionalRoles: [], isActive: false };
  assert.equal((await run(token)).status, 503);
  user = { id: "u1", role: "STUDENT", additionalRoles: [], isActive: true };
  assert.equal((await run(token)).status, 503);
  user = { id: "u1", role: "ADVISOR", additionalRoles: ["ADMIN"], isActive: true };
  assert.equal((await run(token)).passed, true);
});

test("maintenanceMiddleware: ไม่ได้ปิดระบบหรืออ่านการตั้งค่าไม่ได้ให้ผ่าน", async (t) => {
  let fail = false;
  invalidateSiteSettingsCache();
  t.after(invalidateSiteSettingsCache);
  useFakePrisma(t, {
    siteSettings: { findUnique: async () => { if (fail) throw new Error("down"); return { maintenanceEnabled: false, maintenanceMessage: "" }; } },
  });
  assert.equal((await run({})).passed, true);
  invalidateSiteSettingsCache();
  fail = true;
  assert.equal((await run({})).passed, true);
});
