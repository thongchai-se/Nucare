import assert from "node:assert/strict";
import { test } from "node:test";
import { callHandler } from "../test-support/fake-http";
import { useFakePrisma } from "../test-support/fake-prisma";
import { getGroupProtocol, updateGroupProtocol } from "./group-protocol.controller";

const days = { NORMAL: 180, MEDIUM: 30, HIGH: 7 };
const staff = { role: "STUDENT_DEVELOPMENT" as const };

test("บันทึกรอบของแต่ละกลุ่มพร้อมประวัติ และส่งค่าที่บันทึกกลับ", async (t) => {
  const audits: any[] = [];
  let row: any = { groupRoundsEnabled: true, groupRoundNormalDays: 90, groupRoundMediumDays: 30, groupRoundHighDays: 30 };
  useFakePrisma(t, {
    siteSettings: { findUnique: async () => row, update: async ({ data }) => { row = { ...row, ...data }; return row; } },
    user: { findMany: async () => [] },
    learningIssue: { groupBy: async () => [] },
    auditLog: { create: async ({ data }) => { audits.push(data); return data; } },
  });
  // ปิดรอบ: บันทึกค่าได้แต่ต้องไม่ส่งแบบประเมินออกไป
  const saved = await callHandler(updateGroupProtocol, { ...staff, body: { enabled: false, days } });
  assert.deepEqual(saved.body, { enabled: false, days, counts: { NORMAL: 0, MEDIUM: 0, HIGH: 0, LEARNING: 0 }, assigned: 0 });
  assert.equal(row.updatedByUserId, "actor");
  assert.match(audits[0].description, /ปิดรอบประเมินตามกลุ่ม/);
  assert.deepEqual((await callHandler(getGroupProtocol, staff)).body.days, days);
});

test("ไม่รับรอบที่ไม่มีให้เลือก และส่งต่อข้อผิดพลาดของฐานข้อมูล", async (t) => {
  assert.equal((await callHandler(updateGroupProtocol, { ...staff, body: { enabled: true, days: { ...days, HIGH: 365 } } })).status, 400);
  useFakePrisma(t, { siteSettings: { findUnique: async () => { throw new Error("down"); } } });
  assert.match(String((await callHandler(updateGroupProtocol, { ...staff, body: { enabled: true, days } })).error), /down/);
  assert.match(String((await callHandler(getGroupProtocol, staff)).error), /down/);
});
