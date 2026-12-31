import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fakeDb } from "../test-support/fake-prisma";
import { seedDefaultUsersIfMissing } from "./default-users.seed";

const keys = ["ENABLE_DEFAULT_USER_SEED", "ALLOW_DEFAULT_USER_SEED_IN_PRODUCTION", "ADMIN_SEED_PASSWORD", "DEFAULT_SEED_PASSWORD", "NODE_ENV"];

/** ตั้ง env เฉพาะชุดนี้แล้วคืนค่าเดิม ค่าว่างกันไม่ให้ไฟล์ .env เติมทับ */
function setEnv(t: TestContext, values: Record<string, string>) {
  const previous = keys.map((key) => [key, process.env[key]] as const);
  for (const key of keys) process.env[key] = values[key] ?? "";
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

const untouched = () => fakeDb<PrismaClient>({});

test("ไม่ seed เมื่อไม่ได้เปิด หรือเป็น production ที่ไม่ได้อนุญาต", async (t) => {
  const disabled = { enabled: false, createdCount: 0, skippedCount: 1 };
  setEnv(t, { ENABLE_DEFAULT_USER_SEED: "no" });
  assert.deepEqual(await seedDefaultUsersIfMissing(untouched()), disabled);
  process.env.ENABLE_DEFAULT_USER_SEED = "true";
  process.env.NODE_ENV = "production";
  assert.deepEqual(await seedDefaultUsersIfMissing(untouched()), disabled);
});

test("ปฏิเสธรหัสผ่าน seed ที่ไม่มีหรือสั้นเกินไปก่อนแตะฐานข้อมูล", async (t) => {
  setEnv(t, { ENABLE_DEFAULT_USER_SEED: "1" });
  await assert.rejects(seedDefaultUsersIfMissing(untouched()), /must be set/);
  process.env.ADMIN_SEED_PASSWORD = "short";
  await assert.rejects(seedDefaultUsersIfMissing(untouched()), /at least 8/);
});

test("สร้าง admin ด้วยรหัสที่แฮชแล้ว และข้ามเมื่อมีบัญชีอยู่", async (t) => {
  setEnv(t, {
    ENABLE_DEFAULT_USER_SEED: "YES", ALLOW_DEFAULT_USER_SEED_IN_PRODUCTION: "true", NODE_ENV: "production",
    DEFAULT_SEED_PASSWORD: "Synthetic-Only-1!",
  });
  let existing: { id: string } | null = null;
  const created: any[] = [];
  const db = fakeDb<PrismaClient>({
    user: {
      findFirst: async () => existing,
      create: async ({ data }: any) => { created.push(data); return data; },
    },
  });
  assert.deepEqual(await seedDefaultUsersIfMissing(db), { enabled: true, createdCount: 1, skippedCount: 0 });
  assert.deepEqual([created[0].role, created[0].isActive], ["ADMIN", true]);
  assert.equal(await bcrypt.compare("Synthetic-Only-1!", created[0].password), true);

  existing = { id: "u1" };
  assert.deepEqual(await seedDefaultUsersIfMissing(db), { enabled: true, createdCount: 0, skippedCount: 1 });
  assert.equal(created.length, 1);
});
