import assert from "node:assert/strict";
import test from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { listConsentLogs } from "./consent-log.controller";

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

const admin = { userId: "admin-1", role: "ADMIN" };

test("listConsentLogs: ค้นรหัสไม่มีขีดได้ ไม่เปิดเผย id เจ้าของ และบันทึก audit", async (t) => {
  let where: any;
  const audits: any[] = [];
  useFakePrisma(t, {
    healthDataConsent: {
      findMany: async (args: any) => {
        where = args.where;
        return [{ id: "1", granted: true, student: { name: "นักศึกษา ตัวอย่าง", studentId: "663000000-1", employeeId: null } }];
      },
      count: async () => 1,
    },
    consentRecord: { findMany: async () => [{ id: "2", policyVersion: "v1", user: null }], count: async () => 1 },
    auditLog: { create: async ({ data }: any) => { audits.push(data); return data; } },
  });
  const health = await call(listConsentLogs, { user: admin, query: { search: "6630000001" } });
  assert.deepEqual(health.body.logs, [{ id: "1", granted: true, owner: { name: "นักศึกษา ตัวอย่าง", code: "663000000-1" } }]);
  assert.deepEqual(where.student.OR[1], { studentId: { contains: "663000000-1" } });
  const cookie = await call(listConsentLogs, { user: admin, query: { kind: "cookie" } });
  assert.deepEqual(cookie.body.logs, [{ id: "2", version: "v1", owner: null }]);
  assert.deepEqual(audits.map((row) => row.entityType), ["HealthDataConsent", "ConsentRecord"]);
});

test("listConsentLogs: ปฏิเสธตัวกรองผิดและผู้ที่ไม่ใช่แอดมินโดยไม่อ่านข้อมูล", async (t) => {
  useFakePrisma(t, {});
  assert.equal((await call(listConsentLogs, { user: admin, query: { kind: "other" } })).status, 400);
  assert.equal((await call(listConsentLogs, { user: { userId: "s", role: "STUDENT" } })).status, 403);
});
