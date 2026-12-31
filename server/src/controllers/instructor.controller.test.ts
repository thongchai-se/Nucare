import assert from "node:assert/strict";
import test from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { createBehaviorRecord, listBehaviorRecords, listInstructorStudents } from "./instructor.controller";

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

const user = { userId: "teacher-1", role: "INSTRUCTOR" };
const other = { userId: "stu-1", role: "STUDENT" };

test("listInstructorStudents: เฉพาะนักศึกษาที่ได้รับมอบหมาย บทบาทอื่นได้ 401", async (t) => {
  let where: any;
  useFakePrisma(t, {
    studentAdvisorAssignment: { findMany: async () => [{ studentId: "stu-1" }] },
    user: { findMany: async (args: any) => {
      where = args.where;
      return [{ id: "stu-1", name: "นักศึกษา ตัวอย่าง", studentId: "6630000001" }];
    } },
  });
  const ok = await call(listInstructorStudents, { user });
  assert.equal(ok.body.students[0].studentId, "663000000-1");
  assert.deepEqual(where.id, { in: ["stu-1"] });
  assert.equal((await call(listInstructorStudents, { user: other })).status, 401);
  assert.equal((await call(listInstructorStudents, { user, query: { search: "x".repeat(121) } })).status, 400);
});

test("listBehaviorRecords: ค้นเฉพาะที่ตนแจ้ง บทบาทอื่นได้ 401", async (t) => {
  let where: any;
  useFakePrisma(t, { behaviorRecord: { findMany: async (args: any) => { where = args.where; return []; } } });
  assert.deepEqual(await call(listBehaviorRecords, { user }), { status: 200, body: { records: [] } });
  assert.deepEqual(where, { instructorId: "teacher-1" });
  assert.equal((await call(listBehaviorRecords, { user: other })).status, 401);
});

test("createBehaviorRecord: บันทึกและแจ้งที่ปรึกษา ปฏิเสธนักศึกษานอกความดูแลและข้อมูลผิด", async (t) => {
  let assigned: { id: string } | null = { id: "a1" };
  const records: any[] = [];
  const alerts: any[] = [];
  const audits: any[] = [];
  useFakePrisma(t, {
    studentAdvisorAssignment: { findFirst: async () => assigned },
    behaviorRecord: { create: async ({ data }: any) => {
      records.push(data);
      return { id: "br-1", ...data, student: { name: "นักศึกษา ตัวอย่าง" } };
    } },
    user: { findMany: async () => [{ id: "adv-1", email: "advisor@example.invalid" }] },
    alert: { createMany: async ({ data }: any) => { alerts.push(...data); return { count: data.length }; } },
    auditLog: { create: async ({ data }: any) => { audits.push(data); return data; } },
  });
  const body = { studentId: "stu-1", observedAt: "2026-06-01T03:00:00.000Z", category: "การเรียน", details: "ขาดเรียน", severity: "LOW" };
  const create = (input: unknown) => call(createBehaviorRecord, { user, body: input });

  assert.equal((await create({ ...body, severity: "NONE" })).status, 400);
  assert.equal((await create({ ...body, observedAt: "เมื่อวาน" })).status, 400);
  const ok = await create(body);
  assert.equal(ok.status, 201);
  assert.equal(ok.body.behaviorRecord.id, "br-1");
  assert.deepEqual([records[0].instructorId, records[0].studentId], ["teacher-1", "stu-1"]);
  assert.deepEqual(alerts.map((alert) => alert.recipientUserId), ["adv-1"]);
  assert.deepEqual([audits[0].action, audits[0].entityId], ["instructor.behavior-record.create", "br-1"]);
  assigned = null;
  assert.equal((await create(body)).status, 403);
  assert.equal(records.length, 1);
});
