import assert from "node:assert/strict";
import test from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import {
  acknowledgeAlert,
  acknowledgeNotices,
  acknowledgeAllStudentUpdates,
  closeAlert,
  listMyAlerts,
  listStudentUpdates,
} from "./alerts.controller";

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

const student = { userId: "stu-1", role: "STUDENT" };
const teacher = { userId: "staff-1", role: "INSTRUCTOR" };
const params = { alertId: "al-1" };

test("listMyAlerts: เฉพาะของผู้รับ ระบุชื่อผู้แจ้งเฉพาะข้อสังเกต และต้องเข้าสู่ระบบ", async (t) => {
  let where: any;
  useFakePrisma(t, {
    studentAdvisorAssignment: { findMany: async () => [] },
    alert: { findMany: async (args: any) => {
      where = args.where;
      return [
        { id: "1", type: "BEHAVIOR_REPORTED", sourceType: null, message: "m", actor: { name: "อาจารย์ ตัวอย่าง" } },
        { id: "2", type: "ADVISOR_FOLLOW_UP", sourceType: null, message: "m", actor: { name: "อาจารย์ ตัวอย่าง" } },
      ];
    } },
  });
  const ok = await call(listMyAlerts, { user: teacher });
  assert.deepEqual(ok.body.alerts.map((alert: any) => alert.reporterName), ["อาจารย์ ตัวอย่าง", null]);
  assert.equal(where.recipientUserId, "staff-1");
  assert.equal((await call(listMyAlerts)).status, 401);
});

test("listStudentUpdates: คืนรายการและจำนวนของนักศึกษา บทบาทอื่นถูกปฏิเสธ", async (t) => {
  useFakePrisma(t, { alert: { findMany: async () => [{ id: "1" }], count: async () => 4 } });
  assert.deepEqual((await call(listStudentUpdates, { user: student })).body, { updates: [{ id: "1" }], unreadCount: 4 });
  assert.equal((await call(listStudentUpdates, { user: teacher })).status, 403);
});

test("acknowledgeAllStudentUpdates: รับทราบถึงเวลาที่เห็น และปฏิเสธเวลาผิดรูปหรือบทบาทอื่น", async (t) => {
  let where: any;
  useFakePrisma(t, { alert: { updateMany: async (args: any) => { where = args.where; return { count: 2 }; } } });
  const seenUntil = "2026-06-01T00:00:00.000Z";
  const ok = await call(acknowledgeAllStudentUpdates, { user: student, body: { seenUntil } });
  assert.deepEqual(ok.body, { acknowledged: 2 });
  assert.deepEqual([where.recipientUserId, where.createdAt.lte.toISOString()], ["stu-1", seenUntil]);
  assert.equal((await call(acknowledgeAllStudentUpdates, { user: student, body: { seenUntil: "x" } })).status, 400);
  assert.equal((await call(acknowledgeAllStudentUpdates, { user: teacher, body: { seenUntil } })).status, 403);
});

test("acknowledgeAlert: รับทราบของตนพร้อม audit ของคนอื่นได้ 404", async (t) => {
  let count = 1;
  const audits: any[] = [];
  useFakePrisma(t, {
    studentAdvisorAssignment: { findMany: async () => [] },
    alert: { updateMany: async () => ({ count }) },
    auditLog: { create: async ({ data }: any) => { audits.push(data); return data; } },
  });
  assert.equal((await call(acknowledgeAlert, { user: teacher, params })).status, 200);
  assert.deepEqual([audits[0].action, audits[0].entityId], ["alerts.acknowledge", "al-1"]);
  count = 0;
  assert.equal((await call(acknowledgeAlert, { user: teacher, params })).status, 404);
  assert.equal(audits.length, 1);
  assert.equal((await call(acknowledgeAlert, { user: teacher, params: { alertId: " " } })).status, 400);
});

test("acknowledgeNotices: อ่านหลายเรื่องครั้งเดียว ข้ามเรื่องวิกฤตและเรื่องที่ขอให้ติดตาม", async (t) => {
  let where: any;
  const audits: any[] = [];
  useFakePrisma(t, {
    studentAdvisorAssignment: { findMany: async () => [] },
    alert: { updateMany: async (args: any) => { where = args.where; return { count: 2 }; } },
    auditLog: { create: async ({ data }: any) => { audits.push(data); return data; } },
  });
  const ok = await call(acknowledgeNotices, { user: teacher, body: { alertIds: ["a", "b"] } });
  assert.deepEqual([ok.status, ok.body], [200, { acknowledged: 2 }]);
  assert.equal(where.AND[0].recipientUserId, teacher.userId);
  assert.deepEqual([where.id.in, where.status, where.priority], [["a", "b"], "OPEN", { not: "CRITICAL" }]);
  assert.deepEqual(where.OR[1], { sourceType: { not: "StudentCareCoordination" } });
  assert.equal(audits.length, 1);
  assert.equal((await call(acknowledgeNotices, { user: teacher, body: { alertIds: [] } })).status, 400);
  assert.equal((await call(acknowledgeNotices, { user: teacher, body: { alertIds: ["a"], all: true } })).status, 400);
});

test("closeAlert: ต้องรับเรื่องก่อนปิด ปิดได้เมื่อรับแล้ว และไม่พบของคนอื่น", async (t) => {
  let existing: { acknowledgedAt: Date | null; sourceType: null } | null = { acknowledgedAt: null, sourceType: null };
  const updates: any[] = [];
  useFakePrisma(t, {
    studentAdvisorAssignment: { findMany: async () => [] },
    alert: { findFirst: async () => existing, updateMany: async (args: any) => { updates.push(args.data); return { count: 1 }; } },
    auditLog: { create: async ({ data }: any) => data },
  });
  const close = (body: unknown) => call(closeAlert, { user: teacher, params, body });

  assert.equal((await close({})).status, 409);
  assert.equal((await close({ extra: 1 })).status, 400);
  assert.equal(updates.length, 0);
  existing = { acknowledgedAt: new Date(), sourceType: null };
  assert.equal((await close({ resolutionNote: "ติดต่อแล้ว" })).status, 200);
  assert.deepEqual([updates[0].status, updates[0].resolutionNote], ["CLOSED", "ติดต่อแล้ว"]);
  existing = null;
  assert.equal((await close({})).status, 404);
});
