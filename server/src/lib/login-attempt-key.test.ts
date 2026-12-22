import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loginAttemptKey } from "./login-attempt-key";

describe("login attempt key", () => {
  it("แยกโควตาตามบัญชีเมื่อใช้ IP เดียวกัน", () => {
    assert.notEqual(
      loginAttemptKey("192.0.2.1", { identifier: "a@example.test" }),
      loginAttemptKey("192.0.2.1", { identifier: "b@example.test" }),
    );
  });

  it("รวมรูปแบบรหัสนักศึกษา ตัวพิมพ์ และช่องว่างเป็นบัญชีเดียว", () => {
    const key = loginAttemptKey("192.0.2.1", { identifier: "6811000011" });
    for (const identifier of ["681100001-1", " 68-1100001-1 ", "6811000011"]) {
      assert.equal(loginAttemptKey("192.0.2.1", { identifier }), key);
    }
    assert.equal(
      loginAttemptKey("192.0.2.1", { identifier: " A@Example.test " }),
      loginAttemptKey("192.0.2.1", { identifier: "a@example.test" }),
    );
  });

  it("รองรับ body ที่ไม่ถูกต้องและตัดความยาวคีย์", () => {
    for (const body of [undefined, null, {}, { identifier: 1 }, { identifier: ["x"] }]) {
      assert.equal(loginAttemptKey("192.0.2.1", body), "192.0.2.1|");
    }
    assert.ok(loginAttemptKey("192.0.2.1", { identifier: "x".repeat(5000) }).length < 200);
  });
});
