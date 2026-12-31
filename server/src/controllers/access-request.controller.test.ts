import assert from "node:assert/strict";
import test from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { decideAccessRequest, getPendingAccessRequestCount, listAccessRequests } from "./access-request.controller";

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
const student = { userId: "stu-1", role: "STUDENT" };
const requestId = "c" + "a".repeat(24);

test("getPendingAccessRequestCount: แอดมินเห็นจำนวน บทบาทอื่นถูกปฏิเสธ", async (t) => {
  useFakePrisma(t, { accessRequest: { count: async () => 3 } });
  assert.deepEqual(await call(getPendingAccessRequestCount, { user: admin }), { status: 200, body: { pending: 3 } });
  assert.equal((await call(getPendingAccessRequestCount, { user: student })).status, 403);
});

test("listAccessRequests: แบ่งหน้า เรียงคำขอค้างจากเก่าไปใหม่ และปฏิเสธตัวกรองผิด", async (t) => {
  let query: any;
  const audits: any[] = [];
  useFakePrisma(t, {
    accessRequest: { findMany: async (args: any) => { query = args; return [{ id: requestId }]; }, count: async () => 26 },
    auditLog: { create: async ({ data }: any) => { audits.push(data); return data; } },
  });
  const ok = await call(listAccessRequests, { user: admin, query: { page: "2" } });
  assert.deepEqual([ok.body.total, ok.body.page, ok.body.requests.length], [26, 2, 1]);
  assert.deepEqual([query.where.status, query.skip, query.orderBy[0].createdAt], ["PENDING", 25, "asc"]);
  assert.equal(audits[0].action, "admin.access-request.view");
  assert.equal((await call(listAccessRequests, { user: admin, query: { status: "ALL" } })).status, 400);
});

test("decideAccessRequest: ปฏิเสธคำขอพร้อมเหตุผล และตอบ 400/404/409 ตามกรณี", async (t) => {
  let found: { email: string | null } | null = { email: "a@example.invalid" };
  let claimed = 1;
  const updates: any[] = [];
  useFakePrisma(t, {
    accessRequest: {
      findUnique: async () => found,
      updateMany: async (args: any) => { updates.push(args); return { count: claimed }; },
    },
    auditLog: { create: async ({ data }: any) => data },
  });
  const decide = (body: unknown) => call(decideAccessRequest, { user: admin, params: { requestId }, body });
  const reject = { status: "REJECTED", reason: "ไม่ใช่บุคลากรของคณะ" };

  assert.equal((await decide({ status: "REJECTED" })).status, 400);
  assert.equal(updates.length, 0);
  assert.deepEqual(await decide(reject), { status: 200, body: { status: "REJECTED" } });
  assert.deepEqual([updates[0].data.status, updates[0].data.reviewerId], ["REJECTED", "admin-1"]);
  claimed = 0;
  assert.equal((await decide(reject)).status, 409);
  found = null;
  assert.equal((await decide(reject)).status, 404);
});
