import assert from "node:assert/strict";
import { test } from "node:test";
import { prisma } from "../lib/prisma";
import { fakeDb, useFakePrisma } from "./fake-prisma";

test("ใช้ตารางที่เตรียมไว้ ทั้งเรียกตรงและในธุรกรรม", async (t) => {
  useFakePrisma(t, { user: { findMany: async () => [{ id: "a" }] } });
  assert.deepEqual(await prisma.user.findMany(), [{ id: "a" }]);
  assert.deepEqual(await prisma.$transaction((tx) => tx.user.findMany()), [{ id: "a" }]);
});

test("คำสั่งที่ไม่ได้เตรียมไว้ล้มพร้อมบอกชื่อ", () => {
  const db = fakeDb<typeof prisma>({ user: { findMany: async () => [] } });
  assert.throws(() => db.user.create({ data: {} as never }), /user\.create/);
  assert.throws(() => db.alert.findMany(), /alert\.findMany/);
});

test("คืนค่า prisma เดิมเมื่อจบการทดสอบ", () => {
  assert.equal(typeof prisma.$transaction, "function");
  assert.equal(typeof prisma.user.findMany, "function");
});
