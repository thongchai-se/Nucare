import assert from "node:assert/strict";
import { test } from "node:test";
import jwt from "jsonwebtoken";
import { refreshLimitKey } from "./refresh-limit-key";

const secret = "synthetic-refresh-secret";
const sign = (userId: string, key = secret, expiresIn = 60) => jwt.sign({ userId }, key, { expiresIn });

test("นับแยกตามบัญชีเมื่อ token ถูกต้อง แม้ใช้ IP เดียวกัน", () => {
  assert.equal(refreshLimitKey("203.0.113.9", sign("a"), secret), "user|a");
  assert.equal(refreshLimitKey("203.0.113.9", sign("b"), secret), "user|b");
  assert.equal(refreshLimitKey("203.0.113.10", sign("a"), secret), "user|a");
});

test("นับตาม IP เมื่อ token ปลอม หมดอายุ หรือไม่มี", () => {
  for (const token of [sign("a", "other-secret"), sign("a", secret, -1), "invalid", undefined]) {
    assert.equal(refreshLimitKey("203.0.113.9", token, secret), "ip|203.0.113.9");
  }
  assert.equal(refreshLimitKey(undefined, sign("a"), undefined), "ip|unknown");
});
