import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PHASE_PRODUCTION_BUILD } from "next/constants.js";
// @ts-expect-error -- ไฟล์ตั้งค่าของ Next เป็น JavaScript ไม่มีไฟล์ชนิดข้อมูล
import nextConfig from "../../next.config.mjs";
import { PRIVACY_POLICY_PATH } from "./legal-links";

type Redirect = { source: string; destination: string };

test("หน้านโยบายของระบบเปิดในเว็บนี้ ไม่ถูกส่งไปเว็บอื่น", async () => {
  const redirects = await (nextConfig(PHASE_PRODUCTION_BUILD) as { redirects: () => Promise<Redirect[]> }).redirects();

  assert.deepEqual(redirects.filter(({ source }) => source.startsWith("/privacy")), []);
  assert.equal(redirects.find(({ source }) => source === "/terms")?.destination, "/privacy#terms");
  assert.ok(redirects.every(({ destination }) => destination.startsWith("/")));
});

test("หน้านโยบายบอกวิธีเก็บ การใช้ ระยะเวลาเก็บ และสิทธิครบ และมีจุดที่ลิงก์ชี้ไป", () => {
  const page = readFileSync("src/app/privacy/page.tsx", "utf8");

  for (const heading of ["1. ข้อมูลที่เก็บและวิธีการเก็บ", "2. วัตถุประสงค์ในการใช้ข้อมูล", "5. ระยะเวลาเก็บรักษาข้อมูล", "7. สิทธิของเจ้าของข้อมูล"]) {
    assert.ok(page.includes(heading), heading);
  }
  assert.ok(page.includes(`id="${PRIVACY_POLICY_PATH.split("#")[1]}"`));
});
