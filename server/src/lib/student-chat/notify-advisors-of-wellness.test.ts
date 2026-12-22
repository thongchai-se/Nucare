import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Prisma } from "@prisma/client";
import { HOUR_MS } from "../escalation-config";
import { claimCrisisReminder, notifyAdvisorsOfWellnessSignals, shouldNotifyCrisisWellness } from "./notify-advisors-of-wellness";

const now = new Date("2026-12-20T09:00:00Z");
const hoursAgo = (hours: number) => new Date(+now - hours * HOUR_MS);

function fixture(options: { recent?: boolean; advisors?: string[]; specialists?: string[]; copies?: object[]; createdAt?: Date } = {}) {
  const created: Prisma.AlertCreateManyInput[] = [];
  const updates: unknown[] = [];
  let userQueries = 0;
  const people = (ids: string[]) => ids.map((id) => ({ id, email: null }));
  const tx = {
    $queryRaw: async () => [],
    alert: {
      findFirst: async () => options.copies ? { createdAt: options.createdAt } : options.recent ? { id: "existing" } : null,
      findMany: async () => options.copies ?? [],
      updateMany: async ({ data }: Prisma.AlertUpdateManyArgs) => { updates.push(data); return { count: 1 }; },
      createMany: async ({ data }: { data: Prisma.AlertCreateManyInput[] }) => { created.push(...data); return { count: data.length }; },
    },
    studentAdvisorAssignment: { findMany: async () => people(options.advisors ?? []).map((advisor) => ({ advisor })) },
    user: {
      findUniqueOrThrow: async () => ({ name: "ชื่อสมมติ" }),
      findFirst: async () => ({ name: "ชื่อสมมติ" }),
      // ครั้งแรกค้นผู้เชี่ยวชาญ ครั้งถัดไปค้นเจ้าหน้าที่สำรอง
      findMany: async () => people(!options.copies && userQueries++ === 0 ? options.specialists ?? [] : ["staff"]),
    },
  } as unknown as Prisma.TransactionClient;
  return { tx, created, updates };
}

const recipients = (created: Prisma.AlertCreateManyInput[]) => created.map(({ recipientUserId }) => recipientUserId);

describe("crisis signal from AI chat", () => {
  it("WTN-01 ไม่แจ้งเมื่อไม่มีสัญญาณวิกฤต", async () => {
    assert.equal(shouldNotifyCrisisWellness(["ACADEMIC_STRESS"]), false);
    const { tx, created } = fixture({ advisors: ["advisor"], specialists: ["specialist"] });
    assert.equal(await notifyAdvisorsOfWellnessSignals(tx, "student", ["ACADEMIC_STRESS"], now), null);
    assert.equal(created.length, 0);
  });

  it("WTN-02 แจ้งที่ปรึกษาและผู้เชี่ยวชาญคนละหนึ่งรายการ โดยไม่มีข้อความแชท", async () => {
    const { tx, created } = fixture({ advisors: ["advisor", "both", "advisor"], specialists: ["specialist", "both"] });
    assert.ok(await notifyAdvisorsOfWellnessSignals(tx, "student", ["ACADEMIC_STRESS", "SELF_HARM_CRISIS"], now));
    assert.deepEqual(recipients(created).sort(), ["advisor", "both", "specialist"]);
    assert.ok(created.every(({ priority, studentId }) => priority === "CRITICAL" && studentId === "student"));
    assert.match(created.find(({ recipientUserId }) => recipientUserId === "specialist")!.title, /ชื่อสมมติ/);
  });

  it("WTN-03 นักศึกษาที่ไม่มีที่ปรึกษายังถึงผู้เชี่ยวชาญ และถ้าไม่มีทั้งคู่ถึงเจ้าหน้าที่", async () => {
    const specialistOnly = fixture({ specialists: ["specialist"] });
    await notifyAdvisorsOfWellnessSignals(specialistOnly.tx, "student", ["SELF_HARM_CRISIS"], now);
    assert.deepEqual(recipients(specialistOnly.created), ["specialist"]);
    const nobody = fixture();
    await notifyAdvisorsOfWellnessSignals(nobody.tx, "student", ["SELF_HARM_CRISIS"], now);
    assert.deepEqual(recipients(nobody.created), ["staff"]);
  });

  it("WTN-04 ไม่แจ้งซ้ำเมื่อมีเรื่องเดิมที่ยังไม่ปิดภายใน 24 ชม.", async () => {
    const { tx, created } = fixture({ recent: true, specialists: ["specialist"] });
    assert.equal(await notifyAdvisorsOfWellnessSignals(tx, "student", ["SELF_HARM_CRISIS"], now), null);
    assert.equal(created.length, 0);
  });
});

describe("crisis signal nobody has taken", () => {
  const copy = (id: string, data: object = {}) => ({
    id: `alert-${id}`, status: "OPEN", escalationCount: 0, lastEscalatedAt: null, recipient: { id, email: null, isActive: true }, ...data,
  });

  it("WTN-05 ครบเวลาแล้วเตือนซ้ำและเพิ่มเจ้าหน้าที่", async () => {
    const { tx, created, updates } = fixture({ copies: [copy("advisor"), copy("specialist")], createdAt: hoursAgo(5) });
    assert.ok(await claimCrisisReminder(tx, "student", now));
    assert.deepEqual(updates, [{ escalationCount: 1, lastEscalatedAt: now }]);
    assert.deepEqual(recipients(created), ["staff"]);
    assert.equal(created[0].isEscalation, true);
  });

  it("WTN-06 หยุดเมื่อมีผู้รับเรื่องแล้ว หรือยังไม่ครบเวลา", async () => {
    for (const { tx, updates } of [
      fixture({ copies: [copy("a"), copy("b", { status: "ACKNOWLEDGED" })], createdAt: hoursAgo(5) }),
      fixture({ copies: [copy("a")], createdAt: hoursAgo(1) }),
    ]) {
      assert.equal(await claimCrisisReminder(tx, "student", now), undefined);
      assert.equal(updates.length, 0);
    }
  });
});
