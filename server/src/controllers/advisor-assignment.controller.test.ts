import assert from "node:assert/strict";
import test from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { importAdvisorAssignments } from "./advisor-assignment.controller";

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

const user = { userId: "admin-1", role: "ADMIN" };
const row = { studentId: "6630000001", advisorEmail: "advisor@example.invalid" };

test("importAdvisorAssignments: dryRun ไม่เขียน นำเข้าจริงปิดคู่เดิมแล้วสร้างคู่ใหม่ และปฏิเสธข้อมูลผิด", async (t) => {
  const writes: Array<[string, any]> = [];
  useFakePrisma(t, {
    user: {
      findMany: async ({ where }: any) => where.role === "STUDENT"
        ? [{ id: "stu-1", studentId: "663000000-1", name: "นักศึกษา ตัวอย่าง" }]
        : [{ id: "adv-1", email: "advisor@example.invalid", name: "อาจารย์ ตัวอย่าง", role: "ADVISOR", additionalRoles: [] }],
    },
    studentAdvisorAssignment: {
      findMany: async () => [{ studentId: "stu-1", advisorId: "adv-0", advisor: { name: "อาจารย์ เดิม" } }],
      updateMany: async (args: any) => { writes.push(["close", args]); return { count: 1 }; },
      createMany: async (args: any) => { writes.push(["create", args]); return { count: 1 }; },
    },
    auditLog: { create: async ({ data }: any) => { writes.push(["audit", data]); return data; } },
  });
  const run = (body: unknown) => call(importAdvisorAssignments, { user, body });

  const preview = await run({ dryRun: true, rows: [row] });
  assert.deepEqual([preview.status, preview.body.summary.change, writes.length], [200, 1, 0]);

  const invalid = await run({ dryRun: false, rows: [row, { studentId: "1", advisorEmail: "advisor@example.invalid" }] });
  assert.deepEqual([invalid.status, invalid.body.errors.length, writes.length], [400, 1, 0]);
  assert.equal((await run({ dryRun: false, rows: [] })).status, 400);

  assert.equal((await run({ dryRun: false, rows: [row] })).status, 200);
  assert.deepEqual(writes.map(([name]) => name), ["close", "create", "audit"]);
  assert.deepEqual(writes[0][1].where, { studentId: { in: ["stu-1"] }, isActive: true });
  assert.deepEqual(writes[1][1].data, [{ studentId: "stu-1", advisorId: "adv-1", isActive: true }]);
});
