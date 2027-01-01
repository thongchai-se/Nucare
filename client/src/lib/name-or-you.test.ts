import assert from "node:assert/strict";
import { test } from "node:test";
import { nameOrYou } from "./name-or-you";

test("ชื่อของผู้ใช้เองเป็นคุณ ชื่อคนอื่นคงเดิม", () => {
  assert.equal(nameOrYou("อ.สมชาย ใจดี", "อ.สมชาย ใจดี"), "คุณ");
  assert.equal(nameOrYou(" อ.สมชาย ใจดี ", "อ.สมชาย ใจดี"), "คุณ");
  assert.equal(nameOrYou("อ.สมหญิง", "อ.สมชาย ใจดี"), "อ.สมหญิง");
});

test("ไม่มีชื่อหรือยังไม่รู้ผู้ใช้ ไม่แสดงว่าเป็นคุณ", () => {
  assert.equal(nameOrYou(null, "อ.สมชาย"), null);
  assert.equal(nameOrYou("", ""), "");
  assert.equal(nameOrYou("อ.สมชาย", null), "อ.สมชาย");
});
