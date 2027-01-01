import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ReferralTarget, Role, type Prisma } from "@prisma/client";
import { createCrisisContact } from "../../controllers/crisis-contact.controller";
import { callHandler } from "../../test-support/fake-http";
import { fakeDb, useFakePrisma } from "../../test-support/fake-prisma";
import { closeCrisisSignals, crisisWhere, loadCrisisContacts, splitResolutionNote, withOpenCrisisSignal } from "./crisis-contact";

const seen = "2026-12-20T09:00:00.000Z";
const body = { studentId: "s1", outcome: "SAFE", lastDetectedAt: seen };

/** ตารางที่ใช้ตอนบันทึกผล พร้อมเก็บสิ่งที่เขียน */
function tables(options: { assigned?: boolean; alerted?: boolean; resolvedAt?: Date | null; lastDetectedAt?: string } = {}) {
  const writes: string[] = [];
  return { writes, db: {
    studentAdvisorAssignment: { findFirst: async () => options.assigned ? { id: "as" } : null },
    alert: {
      findFirst: async () => options.alerted ? { id: "al" } : null,
      updateMany: async ({ data }: any) => { writes.push(data.status ? `alert:${data.resolutionNote}` : "ack"); return { count: 2 }; },
    },
    studentWellnessTrendSummary: {
      findUnique: async () => ({ id: "w", lastDetectedAt: new Date(options.lastDetectedAt ?? seen), resolvedAt: options.resolvedAt ?? null }),
      update: async () => { writes.push("resolved"); },
    },
    crisisContact: { create: async ({ data }: any) => { writes.push(`contact:${data.outcome}`); return { id: "c", actor: { name: "ผู้ใช้ ตัวอย่าง" } }; } },
    auditLog: { create: async ({ data }: any) => { writes.push(data.description); } },
  } };
}

describe("record crisis contact", () => {
  it("CRC-01 ปลอดภัยปิดเรื่องของทุกคน ส่วนติดต่อไม่ได้เก็บประวัติอย่างเดียว", async (t) => {
    const safe = tables({ assigned: true });
    useFakePrisma(t, safe.db);
    assert.equal((await callHandler(createCrisisContact, { role: Role.ADVISOR, body })).status, 201);
    assert.deepEqual(safe.writes, [
      "contact:SAFE", "resolved", "ack", "alert:ติดต่อแล้ว ปลอดภัย · บันทึกโดย ผู้ใช้ ตัวอย่าง", "outcome=SAFE",
    ]);
    const missed = tables({ alerted: true });
    useFakePrisma(t, missed.db);
    assert.equal((await callHandler(createCrisisContact, { role: Role.MENTAL_HEALTH, body: { ...body, outcome: "UNREACHABLE" } })).status, 201);
    assert.deepEqual(missed.writes, ["contact:UNREACHABLE", "outcome=UNREACHABLE"]);
  });

  it("CRC-02 ปฏิเสธบทบาท ข้อมูล และผู้ที่ไม่ได้ดูแลนักศึกษาโดยไม่เขียนอะไร", async (t) => {
    const none = tables();
    useFakePrisma(t, none.db);
    for (const role of [Role.STUDENT, Role.EXECUTIVE, Role.ADMIN]) {
      assert.equal((await callHandler(createCrisisContact, { role, body })).status, 403);
    }
    for (const invalid of [{ ...body, outcome: "CASE_OPENED" }, { ...body, lastDetectedAt: "x" }, { ...body, note: "x" }]) {
      assert.equal((await callHandler(createCrisisContact, { role: Role.ADVISOR, body: invalid })).status, 400);
    }
    assert.equal((await callHandler(createCrisisContact, { role: Role.ADVISOR, body })).status, 404);
    assert.equal((await callHandler(createCrisisContact, { role: Role.MENTAL_HEALTH, body })).status, 404);
    assert.deepEqual(none.writes, []);
  });

  it("CRC-03 ที่ปรึกษาเดิมใช้แจ้งเตือนเก่าบันทึกแทนไม่ได้", async (t) => {
    useFakePrisma(t, tables({ alerted: true }).db);
    assert.equal((await callHandler(createCrisisContact, { role: Role.ADVISOR, body })).status, 404);
  });

  it("CRC-04 มีคนบันทึกแล้วหรือมีข้อความใหม่ ต้องไม่ปิดทับ", async (t) => {
    for (const options of [{ resolvedAt: new Date() }, { lastDetectedAt: "2026-12-20T09:05:00Z" }]) {
      const fake = tables({ assigned: true, ...options });
      useFakePrisma(t, fake.db);
      assert.equal((await callHandler(createCrisisContact, { role: Role.ADVISOR, body })).status, 409);
      assert.deepEqual(fake.writes, []);
    }
  });

  it("CRC-05 ฐานข้อมูลขัดข้องตอบข้อความทั่วไป", async (t) => {
    useFakePrisma(t, { studentAdvisorAssignment: { findFirst: async () => { throw new Error("secret"); } } });
    const result = await callHandler(createCrisisContact, { role: Role.ADVISOR, body });
    assert.equal(result.status, 500);
    assert.doesNotMatch(JSON.stringify(result.body), /secret/);
  });
});

it("CRC-06 นับติดต่อไม่ได้เฉพาะหลังรอบที่จบล่าสุด", async () => {
  const row = (studentId: string, outcome: string, day: number, name: string | null = "ก") => ({
    studentId, outcome, createdAt: new Date(Date.UTC(2026, 11, day)), actor: name ? { name } : null,
  });
  const db = fakeDb<Parameters<typeof loadCrisisContacts>[0]>({ crisisContact: { findMany: async () => [
    row("a", "UNREACHABLE", 20), row("b", "SAFE", 19, null), row("a", "UNREACHABLE", 18), row("a", "FALSE_ALARM", 17),
    row("a", "UNREACHABLE", 16), row("b", "UNREACHABLE", 15),
  ] } });
  const contacts = await loadCrisisContacts(db, ["a", "b", "c"]);
  assert.deepEqual([contacts.get("a")?.outcome, contacts.get("a")?.unreachableCount], ["UNREACHABLE", 2]);
  assert.deepEqual([contacts.get("b")?.outcome, contacts.get("b")?.unreachableCount, contacts.get("b")?.by], ["SAFE", 0, null]);
  assert.equal(contacts.get("c"), undefined);
  assert.equal((await loadCrisisContacts(fakeDb({}), [])).size, 0);
});

it("CRC-07 เคสสวัสดิการจากผู้ที่ไม่ได้รับเรื่องไม่ปิดเรื่องเร่งด่วน", async () => {
  const writes: string[] = [];
  const close = (target: ReferralTarget, alerted: boolean, fromCrisis = true) => closeCrisisSignals(fakeDb<Prisma.TransactionClient>({
    alert: { findFirst: async () => alerted ? { id: "al" } : null, updateMany: async () => { writes.push("alert"); } },
    studentWellnessTrendSummary: { updateMany: async () => ({ count: 1 }) },
    crisisContact: { create: async ({ data }) => { writes.push(data.outcome); } },
  }), { studentId: "s1", actorUserId: "u", target, fromCrisis, now: new Date() });
  await close(ReferralTarget.STUDENT_DEVELOPMENT, false);
  await close(ReferralTarget.STUDENT_DEVELOPMENT, true, false);
  assert.deepEqual(writes, []);
  await close(ReferralTarget.STUDENT_DEVELOPMENT, true);
  await close(ReferralTarget.COUNSELING_CENTER, false, false);
  assert.deepEqual(writes, ["CASE_OPENED", "alert", "CASE_OPENED", "alert"]);
});

it("CRC-08 แนบจำนวนครั้งเฉพาะแจ้งเตือนวิกฤตที่ยังค้าง", async (t) => {
  const alert = { ...crisisWhere, status: "OPEN" as const, studentId: "s1" };
  const other = { ...alert, sourceType: "CaseReferral" };
  assert.deepEqual(await withOpenCrisisSignal([other, { ...alert, status: "CLOSED" }]), [other, { ...alert, status: "CLOSED" }]);
  const lastDetectedAt = new Date(seen);
  useFakePrisma(t, {
    studentWellnessTrendSummary: { findMany: async () => [{ studentId: "s1", occurrenceCount: 2, lastDetectedAt }] },
    crisisContact: { findMany: async () => [] },
  });
  assert.deepEqual(await withOpenCrisisSignal([other, alert, { ...alert, studentId: "done" }]), [
    other, { ...alert, crisisSignal: { occurrenceCount: 2, lastDetectedAt, contact: null } }, { ...alert, studentId: "done", crisisSignal: null },
  ]);
});

it("CRC-09 ประวัติแสดงชื่อผู้บันทึกจริง ข้อความทั่วไปใช้ชื่อผู้รับแจ้งเตือน", () => {
  assert.deepEqual(splitResolutionNote("เตือนผิด · บันทึกโดย ผู้เชี่ยวชาญ ตัวอย่าง", "ที่ปรึกษา"), { text: "เตือนผิด", by: "ผู้เชี่ยวชาญ ตัวอย่าง" });
  assert.deepEqual(splitResolutionNote("คุยแล้ว", "ที่ปรึกษา"), { text: "คุยแล้ว", by: "ที่ปรึกษา" });
});
