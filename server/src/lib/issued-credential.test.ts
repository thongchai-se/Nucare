import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { importOnboardingHint, issuedCredential } from "./issued-credential";

const original = process.env.AUTH_LOGIN_MODE;
afterEach(() => {
  if (original === undefined) delete process.env.AUTH_LOGIN_MODE;
  else process.env.AUTH_LOGIN_MODE = original;
});

test("ส่งรหัสผ่านชั่วคราวเมื่อยังล็อกอินด้วยรหัสผ่านได้", () => {
  for (const mode of ["password", "both"]) {
    process.env.AUTH_LOGIN_MODE = mode;
    assert.equal(issuedCredential("synthetic").temporaryPassword, "synthetic");
    assert.match(importOnboardingHint(), /รหัสผ่านชั่วคราว/);
  }
});

test("โหมด SSO อย่างเดียวไม่ส่งรหัสผ่านออกมา", () => {
  process.env.AUTH_LOGIN_MODE = "sso";
  assert.equal("temporaryPassword" in issuedCredential("synthetic"), false);
  assert.doesNotMatch(JSON.stringify([issuedCredential("synthetic"), importOnboardingHint()]), /synthetic|รหัสผ่าน/);
});
