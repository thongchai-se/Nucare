import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { isCurrentCredentialVersion } from "./account-credential";
import { isLoginPasswordValid, standardPassword } from "./login-password";

const student = { role: "STUDENT" as const, studentId: "682000001-3", email: "s@kkumail.com", password: null };
const teacher = { role: "ADVISOR" as const, studentId: null, email: "Somchai@kku.ac.th", password: null };

test("รหัสตามรูปแบบ: นักศึกษาใช้รหัสไม่มีขีด บุคลากรใช้อีเมล", () => {
  assert.equal(standardPassword(student), "Nu6820000013");
  assert.equal(standardPassword(teacher), "Nusomchai@kku.ac.th");
  assert.equal(standardPassword({ ...teacher, email: null }), null);
});

test("เข้าได้เฉพาะรหัสตรงรูปแบบของบัญชีนั้น", async () => {
  assert.equal(await isLoginPasswordValid(student, "Nu6820000013"), true);
  for (const wrong of ["Nu682000001-3", "nu6820000013", "6820000013", "Nus@kkumail.com", ""]) {
    assert.equal(await isLoginPasswordValid(student, wrong), false, wrong);
  }
  assert.equal(await isLoginPasswordValid(teacher, "NuSomchai@kku.ac.th"), true);
  assert.equal(await isLoginPasswordValid(teacher, "Nuother@kku.ac.th"), false);
  assert.equal(await isLoginPasswordValid({ ...teacher, email: null }, "Nu"), false, "บัญชีที่ไม่มีอีเมลเข้าด้วยรหัสผ่านไม่ได้");
});

test("รหัสที่เคยตั้งเองใช้ไม่ได้แล้ว และผู้ดูแลระบบใช้รหัสตามรูปแบบไม่ได้", async () => {
  const password = await bcrypt.hash("old-own-password", 4);
  assert.equal(await isLoginPasswordValid({ ...teacher, password }, "old-own-password"), false);
  for (const admin of [{ ...teacher, role: "ADMIN" as const }, { ...teacher, additionalRoles: ["ADMIN" as const] }]) {
    assert.equal(await isLoginPasswordValid({ ...admin, password }, "old-own-password"), true);
    assert.equal(await isLoginPasswordValid({ ...admin, password }, "Nusomchai@kku.ac.th"), false);
    assert.equal(await isLoginPasswordValid(admin, "Nusomchai@kku.ac.th"), false, "ผู้ดูแลที่ยังไม่ตั้งรหัสเข้าได้ทาง SSO เท่านั้น");
  }
});

test("ไม่มีเส้นทางเปลี่ยน รีเซ็ต หรือออกรหัสชั่วคราว", () => {
  for (const file of ["auth", "admin"]) {
    const source = readFileSync(new URL(`../routes/${file}.routes.ts`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /change-password|forgot-password|reset-password|temporary-password/);
  }
});

test("token ก่อนเพิ่มรุ่นของรหัสใช้ได้เฉพาะบัญชีที่ยังไม่เปลี่ยนรหัส", () => {
  assert.deepEqual([isCurrentCredentialVersion(undefined, 0), isCurrentCredentialVersion(undefined, 1), isCurrentCredentialVersion(1, 1)], [true, false, true]);
});
