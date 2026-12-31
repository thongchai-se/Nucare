import assert from "node:assert/strict";
import { it } from "node:test";
import { formatOfficeRoom } from "./office-room";

it("เติมคำว่าห้องเฉพาะเมื่อยังไม่มี และคืน null เมื่อว่าง", () => {
  assert.equal(formatOfficeRoom(" 6504/1 "), "ห้อง 6504/1");
  assert.equal(formatOfficeRoom("ห้องรองคณบดีฝ่ายวิจัย"), "ห้องรองคณบดีฝ่ายวิจัย");
  for (const empty of [null, undefined, "  "]) assert.equal(formatOfficeRoom(empty), null);
});
