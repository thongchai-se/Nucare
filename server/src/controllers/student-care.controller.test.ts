import assert from "node:assert/strict";
import test from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { getEmailProvider } from "../lib/email";
import { listCareStudents, sendCareAdvisorReminder } from "./student-care.controller";

/** เรียก handler ด้วย req/res จำลอง แล้วคืนสถานะและเนื้อหาที่ตอบ */
async function call(handler: any, req: Record<string, unknown> = {}) {
  const out: { status: number; body: any } = { status: 200, body: undefined };
  const res: any = {
    status: (code: number) => { out.status = code; return res; },
    json: (body: unknown) => { out.body = body; return res; },
    end: () => res,
    set: () => res,
    setHeader: () => res,
  };
  await handler(
    { ip: "127.0.0.1", socket: {}, params: {}, query: {}, body: {}, ...req },
    res,
    (error: unknown) => { throw error; },
  );
  return out;
}

const user = { userId: "dev-1", role: "STUDENT_DEVELOPMENT" };
const advisor = { id: "adv-1", name: "อาจารย์ ตัวอย่าง" };

test("listCareStudents: รวมสีการติดตามและการเตือนล่าสุด และปฏิเสธตัวกรองผิด", async (t) => {
  useFakePrisma(t, {
    caseReferral: { findMany: async ({ where }: any) => where.AND ? [] : [{ id: "ref-1", studentId: "stu-1", status: "CLOSED", careLevel: null, followUpDueAt: null }] },
    studentAssessment: { findMany: async () => [] },
    surveyResponse: { findMany: async () => [] },
    user: {
      findMany: async ({ select }: any) => select.name
        ? [{ id: "stu-1", name: "นักศึกษา ตัวอย่าง", studentId: "6630000001", studentAssignments: [{ advisor }] }]
        : [{ id: "stu-1", studyYear: 1, section: "1" }],
      count: async () => 1,
    },
    alert: { findMany: async () => [{ studentId: "stu-1", status: "OPEN" }] },
  });
  const ok = await call(listCareStudents, { query: { page: "9" } });
  assert.deepEqual([ok.status, ok.body.total, ok.body.page, ok.body.careCounts.BLUE], [200, 1, 1, 1]);
  assert.deepEqual(ok.body.students[0], {
    id: "stu-1", name: "นักศึกษา ตัวอย่าง", studentCode: "663000000-1", advisor, screening: null,
    care: { status: "BLUE", dueAt: null }, reminder: { status: "OPEN" },
  });
  assert.equal((await call(listCareStudents, { query: { care: "PINK" } })).status, 400);
});

test("sendCareAdvisorReminder: ส่งเมื่อการมอบหมายตรง และตอบ 401/400/404/409 ตามกรณี", async (t) => {
  t.mock.method(getEmailProvider(), "send", async () => ({ ok: true as const }));
  let found: unknown = { studentAssignments: [{ advisor }] };
  let pending: unknown = null;
  const alerts: any[] = [];
  const audits: any[] = [];
  useFakePrisma(t, {
    user: {
      findFirst: async () => found,
      findUniqueOrThrow: async () => ({ id: "adv-1", email: "advisor@example.invalid" }),
    },
    alert: {
      findFirst: async () => pending,
      create: async ({ data }: any) => { alerts.push(data); return { id: "al-1" }; },
    },
    auditLog: { create: async ({ data }: any) => { audits.push(data); return data; } },
  });
  const send = (body: unknown = { advisorId: "adv-1", message: "ฝากติดตาม" }, actor: unknown = user) =>
    call(sendCareAdvisorReminder, { user: actor, params: { studentId: "stu-1" }, body });

  assert.equal((await send(undefined, null)).status, 401);
  assert.equal((await send({ advisorId: "adv-1", message: "" })).status, 400);
  assert.equal((await send({ advisorId: "adv-2", message: "ฝาก" })).status, 409);
  assert.equal(alerts.length, 0);
  assert.equal((await send()).status, 201);
  assert.deepEqual([alerts[0].recipientUserId, alerts[0].studentId, alerts[0].message], ["adv-1", "stu-1", "ฝากติดตาม"]);
  assert.deepEqual([audits[0].action, audits[0].entityId], ["student-care.reminder.send", "al-1"]);
  pending = { id: "al-1" };
  assert.equal((await send()).status, 409);
  found = null;
  assert.equal((await send()).status, 404);
  assert.equal(alerts.length, 1);
  await new Promise((resolve) => setImmediate(resolve));
});
