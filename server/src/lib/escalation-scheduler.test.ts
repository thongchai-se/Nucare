import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { getEmailProvider } from "./email";
import { scheduleEscalations } from "./escalation-scheduler";
import { logger } from "./logger";

const QUARTER = 15 * 60 * 1000;
const source = (sourceId: string) => ({ studentId: "student", sourceType: "SurveyResponse", sourceId });
/** รอให้งานที่ค้างในคิว promise จบ โดยไม่ใช้ตัวจับเวลาที่ถูกจำลอง */
const settle = async () => { for (let i = 0; i < 200; i++) await new Promise((resolve) => setImmediate(resolve)); };

function setup(t: TestContext, options: { handOver?: object[]; due?: object[]; rows?: (lockCall: number) => object[]; gate?: Promise<void> } = {}) {
  delete process.env.BACKUP_STATUS_DIR;
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: new Date("2026-12-20T00:00:00Z") });
  t.mock.method(getEmailProvider(), "send", async () => ({ ok: true as const }));
  const errors: string[] = [];
  t.mock.method(logger, "error", (name: string) => errors.push(name));
  const created: any[] = [];
  const order: string[] = [];
  let locks = 0;
  const empty = async () => [];
  useFakePrisma(t, {
    $queryRaw: async (strings: any) => {
      const sql = strings.join("");
      if (sql.includes("pg_advisory")) return [];
      if (sql.includes("FOR UPDATE")) return options.rows?.(++locks) ?? [];
      if (sql.includes("StudentAdvisorAssignment")) {
        order.push("handOver");
        await options.gate;
        return options.handOver ?? [];
      }
      if (sql.includes("bool_and")) { order.push("due"); return options.due ?? []; }
      return [{ stop: false }];
    },
    studentAdvisorAssignment: { findMany: async () => [{ advisor: { id: "advisor", email: null } }] },
    user: { findMany: async () => [{ id: "staff", email: null }] },
    caseReferral: { findMany: empty },
    consultationRequest: { findMany: empty },
    mentalHealthAppointment: { findMany: empty },
    careRecord: { findMany: empty },
    alert: {
      findMany: empty, groupBy: empty,
      updateMany: async () => ({ count: 1 }),
      createMany: async ({ data }) => { created.push(...data); return { count: data.length }; },
    },
  });
  return { errors, created, order };
}

const row = {
  type: "HIGH_RISK_SCREENING", title: "มีผลประเมินที่ต้องติดตาม", recipientUserId: "former", createdAt: new Date("2026-12-18T00:00:00Z"),
  dueAt: new Date("2026-12-19T00:00:00Z"), escalationCount: 0, lastEscalatedAt: null, acknowledgedAt: null, isEscalation: false,
};

describe("escalation scheduler", () => {
  it("ES-01 ส่งมอบก่อนเตือนทันทีที่เริ่ม แล้วทำซ้ำทุก 15 นาที", async (t) => {
    const state = setup(t, { handOver: [source("hand")], due: [source("due")], rows: () => [{ ...row }] });
    scheduleEscalations();
    await settle();
    assert.deepEqual(state.order, ["handOver", "due"]);
    assert.deepEqual(state.created.map((a) => [a.sourceId, a.recipientUserId, a.isEscalation ?? false]), [
      ["hand", "advisor", false], ["due", "staff", true], ["due", "advisor", true],
    ]);
    assert.deepEqual(state.errors, []);
    t.mock.timers.tick(QUARTER - 1);
    await settle();
    assert.equal(state.order.length, 2);
    t.mock.timers.tick(1);
    await settle();
    assert.equal(state.order.length, 4);
  });

  it("ES-02 รอบก่อนยังไม่จบจะไม่เริ่มซ้อน", async (t) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const state = setup(t, { gate });
    scheduleEscalations();
    t.mock.timers.tick(QUARTER * 2);
    await settle();
    assert.deepEqual(state.order, ["handOver"]);
    release();
    await settle();
    t.mock.timers.tick(QUARTER);
    await settle();
    assert.deepEqual(state.order, ["handOver", "due", "handOver", "due"]);
  });

  it("ES-03 ผลหนึ่งรายการล้มไม่หยุดรายการอื่นและคิวอื่น", async (t) => {
    const state = setup(t, {
      handOver: [source("hand")], due: [source("bad"), source("good")],
      rows: (call) => { if (call <= 2) throw new Error("synthetic"); return [{ ...row }]; },
    });
    scheduleEscalations();
    await settle();
    assert.deepEqual(state.errors, ["screening.hand_over_failed", "screening.reminder_failed"]);
    assert.ok(state.created.length > 0 && state.created.every((a) => a.sourceId === "good"));
  });
});
