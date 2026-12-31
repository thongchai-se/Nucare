import assert from "node:assert/strict";
import { test } from "node:test";
import type { Role } from "@prisma/client";
import { logger } from "../lib/logger";
import { callHandler } from "../test-support/fake-http";
import { useFakePrisma } from "../test-support/fake-prisma";
import {
  makeAcknowledgeScreeningReview, makeCreateReferralFromScreening, makeGetScreeningReviewDetail, makeListScreeningReviews,
  makeRecordScreeningFollowUp,
} from "./screening-review.controller";

const params = { responseId: "response" };
const handlers = [
  [makeListScreeningReviews("staff"), {}],
  [makeGetScreeningReviewDetail("staff"), {}],
  [makeAcknowledgeScreeningReview("staff"), {}],
  [makeRecordScreeningFollowUp("staff"), { contactType: "พบตัว", note: "คุยแล้ว" }],
  [makeCreateReferralFromScreening("staff"), { target: "COUNSELING_CENTER", reason: "ผลคัดกรองสูง" }],
] as const;
const call = (index: number, role: Role, extra: object = {}) =>
  callHandler(handlers[index][0], { role, params, body: handlers[index][1], ...extra });

test("นักศึกษาและอาจารย์เปิดคิวของเจ้าหน้าที่ไม่ได้ทุกคำสั่ง", async () => {
  for (const index of handlers.keys()) for (const role of ["STUDENT", "ADVISOR"] as const) {
    assert.equal((await call(index, role)).status, 403, `${index} ${role}`);
  }
});

test("ข้อมูลไม่ครบถูกปฏิเสธก่อนอ่านฐานข้อมูล", async () => {
  const role = "STUDENT_DEVELOPMENT";
  assert.equal((await call(0, role, { query: { status: "UNKNOWN" } })).status, 400);
  for (const index of [1, 2, 3, 4]) assert.equal((await call(index, role, { params: {} })).status, 400);
  assert.equal((await call(3, role, { body: { contactType: "พบตัว", note: " " } })).status, 400);
  assert.equal((await call(4, role, { body: { target: "OUTSIDE", reason: "x" } })).status, 400);
});

test("ไม่พบผลตอบ 404 และฐานข้อมูลล่มตอบ 500 โดยไม่เผยรายละเอียด", async (t) => {
  useFakePrisma(t, { surveyResponse: { findUnique: async () => null, findFirst: async () => null } });
  for (const index of [1, 2, 3, 4]) assert.equal((await call(index, "STUDENT_DEVELOPMENT")).status, 404, String(index));
  t.mock.method(logger, "error", () => undefined);
  const down = async () => { throw new Error("secret detail"); };
  useFakePrisma(t, { surveyResponse: { findUnique: down, findFirst: down, findMany: down } });
  for (const index of handlers.keys()) {
    const result = await call(index, "STUDENT_DEVELOPMENT");
    assert.equal(result.status, 500, String(index));
    assert.equal(JSON.stringify(result.body).includes("secret"), false);
  }
});
