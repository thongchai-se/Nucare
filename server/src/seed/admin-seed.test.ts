import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fakeDb } from "../test-support/fake-prisma";
import { ensureFirstAdmin } from "./admin-seed";

const original = process.env.ADMIN_SEED_PASSWORD;
afterEach(() => { original === undefined ? delete process.env.ADMIN_SEED_PASSWORD : process.env.ADMIN_SEED_PASSWORD = original; });

function database(existing: boolean) {
  const created: any[] = [];
  const db = fakeDb<PrismaClient>({ user: {
    findFirst: async () => existing ? { id: "admin" } : null, create: async ({ data }) => { created.push(data); return { id: "new" }; },
  } });
  return { db, created };
}

test("ฐานข้อมูลใหม่ได้ผู้ดูแลหนึ่งคนจากรหัสใน ADMIN_SEED_PASSWORD", async () => {
  process.env.ADMIN_SEED_PASSWORD = "first-run-password";
  const { db, created } = database(false);
  assert.equal(await ensureFirstAdmin(db), true);
  assert.equal(created.length, 1);
  assert.equal(created[0].role, "ADMIN");
  assert.equal(await bcrypt.compare("first-run-password", created[0].password), true);
});

test("มีผู้ดูแลแล้วไม่แตะบัญชีเดิม และไม่สร้างเมื่อไม่ได้ตั้งรหัส", async () => {
  delete process.env.ADMIN_SEED_PASSWORD;
  const existing = database(true);
  assert.equal(await ensureFirstAdmin(existing.db), false);
  const empty = database(false);
  await assert.rejects(ensureFirstAdmin(empty.db), /ADMIN_SEED_PASSWORD/);
  assert.equal(empty.created.length + existing.created.length, 0);
});
