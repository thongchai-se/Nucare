import assert from "node:assert/strict";
import { test } from "node:test";
import { getLoginErrorMessage, INVALID_LOGIN_CREDENTIALS } from "./auth-login";

test("login feedback distinguishes credentials, blocked addresses and rate limits", () => {
  assert.equal(getLoginErrorMessage({ isAxiosError: true, response: { status: 401 } }), INVALID_LOGIN_CREDENTIALS);
  assert.match(getLoginErrorMessage({ isAxiosError: true, response: { status: 403 } }), /ตรวจสอบ URL/);
  assert.match(getLoginErrorMessage({ isAxiosError: true, response: { status: 429 } }), /รอสักครู่/);
});

test("network, timeout and server errors show safe retry messages", () => {
  for (const code of ["ERR_NETWORK", "ECONNABORTED"]) {
    assert.match(getLoginErrorMessage({ isAxiosError: true, code }), /เชื่อมต่อระบบเข้าสู่ระบบไม่ได้/);
  }
  const serverError = {
    isAxiosError: true,
    response: { status: 503, data: { message: "Internal diagnostic detail" } },
  };
  assert.match(getLoginErrorMessage(serverError), /ขัดข้องชั่วคราว/);
  assert.equal(getLoginErrorMessage(serverError), getLoginErrorMessage(new Error("Internal diagnostic detail")));
});
