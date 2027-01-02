import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { logger } from "./logger";
import { applyRuntimeSettings, ensureRuntimeSettings, readSetting, runtimeEnv } from "./runtime-settings";

const original = process.env.SMTP_HOST;
afterEach(() => {
  applyRuntimeSettings([]);
  if (original === undefined) delete process.env.SMTP_HOST;
  else process.env.SMTP_HOST = original;
});

test("ค่าจากหน้าเว็บมาก่อนค่าของเซิร์ฟเวอร์ ค่าว่างแปลว่าไม่ใช้ และไม่รับชื่ออื่น", () => {
  process.env.SMTP_HOST = "env.example";
  assert.equal(readSetting("SMTP_HOST"), "env.example");
  applyRuntimeSettings([{ key: "SMTP_HOST", value: "web.example" }, { key: "JWT_ACCESS_SECRET", value: "forged" }]);
  assert.equal(readSetting("SMTP_HOST"), "web.example");
  assert.equal(runtimeEnv().SMTP_HOST, "web.example");
  assert.notEqual(runtimeEnv().JWT_ACCESS_SECRET, "forged");
  applyRuntimeSettings([{ key: "SMTP_HOST", value: "" }]);
  assert.equal(readSetting("SMTP_HOST"), undefined);
});

test("อ่านฐานข้อมูลซ้ำเมื่อครบเวลาเท่านั้น และใช้ค่าเดิมต่อเมื่ออ่านไม่ได้", async (t) => {
  let reads = 0;
  let fail = false;
  t.mock.method(logger, "error", () => undefined);
  useFakePrisma(t, { integrationSetting: { findMany: async () => { reads += 1; if (fail) throw new Error("down"); return [{ key: "SMTP_HOST", value: `v${reads}` }]; } } });
  applyRuntimeSettings([], 0);
  const now = Date.now();
  await ensureRuntimeSettings(1_000);
  assert.equal(reads, 0);
  await ensureRuntimeSettings(now);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([reads, readSetting("SMTP_HOST")], [1, "v1"]);
  fail = true;
  await ensureRuntimeSettings(now + 60_000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([reads, readSetting("SMTP_HOST")], [2, "v1"]);
});
