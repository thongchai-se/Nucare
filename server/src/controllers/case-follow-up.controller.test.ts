import assert from "node:assert/strict";
import { test } from "node:test";
import { logger } from "../lib/logger";
import { callHandler } from "../test-support/fake-http";
import { useFakePrisma } from "../test-support/fake-prisma";
import { makeCreateCaseFollowUp, makeListCaseFollowUps } from "./case-follow-up.controller";

const list = makeListCaseFollowUps("STUDENT_DEVELOPMENT");
const create = makeCreateCaseFollowUp("STUDENT_DEVELOPMENT");
const body = { careLevel: "RED", followUpDays: 7, contactType: "โทรศัพท์", symptoms: "เครียด", issue: "การเรียน", outcome: "นัดคุยต่อ", note: "เฉพาะผู้ดูแล" };
const as = (userId: string, extra: object = {}) => ({ role: "STUDENT_DEVELOPMENT" as const, userId, params: { referralId: "case" }, body, ...extra });

test("เฉพาะผู้ดูแลเคสอ่านประวัติและบันทึกการติดตามได้", async (t) => {
  const audits: string[] = [];
  useFakePrisma(t, {
    caseReferral: {
      findFirst: async ({ where }) => {
        assert.equal(where.target, "STUDENT_DEVELOPMENT");
        return where.acceptedByUserId === "owner" ? { id: "case", followUpDueAt: null, followUps: [{ id: "f", recordedBy: null }] } : null;
      },
      update: async () => ({}),
    },
    caseFollowUp: { create: async ({ data }) => ({ id: "f", careLevel: data.careLevel, nextDueAt: data.nextDueAt }) },
    auditLog: { create: async ({ data }) => { audits.push(data.action); return data; } },
  });
  const seen = await callHandler(list, as("owner"));
  assert.deepEqual(seen.body.items, [{ id: "f", recordedByName: null }]);
  assert.equal(seen.headers["cache-control"], "private, no-store");
  assert.equal((await callHandler(list, as("other"))).status, 404);
  const saved = await callHandler(create, as("owner"));
  assert.deepEqual([saved.status, saved.body.followUp.careLevel], [201, "RED"]);
  assert.equal((await callHandler(create, as("other"))).status, 409);
  assert.deepEqual(audits, ["case-follow-up.create"]);
});

test("ข้อมูลไม่ครบถูกปฏิเสธพร้อมเหตุผล และฐานข้อมูลล่มตอบ 500", async (t) => {
  assert.equal((await callHandler(list, as("owner", { params: {} }))).status, 400);
  assert.match((await callHandler(create, as("owner", { body: { ...body, followUpDays: 400 } }))).body.message, /รอบติดตามไม่ตรงกับสี/);
  t.mock.method(logger, "error", () => undefined);
  useFakePrisma(t, { caseReferral: { findFirst: async () => { throw new Error("down"); } } });
  assert.equal((await callHandler(list, as("owner"))).status, 500);
  assert.equal((await callHandler(create, as("owner"))).status, 500);
});
