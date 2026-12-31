import assert from "node:assert/strict";
import test from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import {
  changeEvaluationStatus,
  createEvaluation,
  editEvaluation,
  getEvaluationResults,
  getPendingEvaluation,
  makeListEvaluations,
  sendEvaluationResponse,
} from "./service-evaluation.controller";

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

const user = { userId: "stu-1", role: "STUDENT" };
const params = { id: "eval1" };
const query = { role: "STUDENT" };
const draft = { title: "แบบตัวอย่าง", description: "", questions: ["ข้อ 1"], audienceRoles: ["STUDENT"], collectComment: false };
const auditLog = (rows: any[]) => ({ create: async ({ data }: any) => { rows.push(data); return data; } });

test("getPendingEvaluation: คืนแบบที่ค้างของผู้ตอบ บทบาทที่ไม่มีได้ 403 และไม่เข้าสู่ระบบได้ 401", async (t) => {
  let where: any;
  useFakePrisma(t, { serviceEvaluation: { findFirst: async (args: any) => { where = args.where; return { id: "eval1" }; } } });
  assert.deepEqual((await call(getPendingEvaluation, { user, query })).body, { evaluation: { id: "eval1" } });
  assert.deepEqual(where.responses, { none: { respondentId: "stu-1" } });
  assert.equal((await call(getPendingEvaluation, { user, query: { role: "ADMIN" } })).status, 403);
  assert.equal((await call(getPendingEvaluation, { query })).status, 401);
});

test("sendEvaluationResponse: บันทึกคะแนนโดย audit ไม่ระบุผู้ตอบ และปฏิเสธคะแนนเกิน", async (t) => {
  const created: any[] = [];
  const audits: any[] = [];
  useFakePrisma(t, {
    serviceEvaluation: { findUnique: async () => ({
      status: "PUBLISHED", opensAt: new Date(0), closesAt: null, audienceRoles: ["STUDENT"], questions: ["ข้อ 1"], collectComment: false,
    }) },
    serviceEvaluationResponse: { findUnique: async () => null, create: async ({ data }: any) => { created.push(data); return data; } },
    auditLog: auditLog(audits),
  });
  const send = (scores: number[]) => call(sendEvaluationResponse, { user, query, params, body: { scores } });
  assert.equal((await send([6])).status, 400);
  assert.equal((await send([4, 4])).status, 400);
  assert.equal(created.length, 0);
  assert.equal((await send([4])).status, 204);
  assert.deepEqual([created[0].respondentId, created[0].ratings.create], ["stu-1", [{ score: 4, questionIndex: 0 }]]);
  assert.equal(audits[0].actorUserId, null);
});

test("makeListEvaluations: ผู้ตอบไม่เห็นฉบับร่าง และปฏิเสธเลขหน้าผิด", async (t) => {
  const wheres: any[] = [];
  useFakePrisma(t, { serviceEvaluation: { count: async (args: any) => { wheres.push(args.where); return 0; }, findMany: async () => [] } });
  const ok = await call(makeListEvaluations(false), { user });
  assert.deepEqual([ok.status, ok.body.items, ok.body.page], [200, [], 1]);
  assert.deepEqual(wheres[0].status, { not: "DRAFT" });
  await call(makeListEvaluations(true), { user });
  assert.deepEqual(wheres[1], {});
  assert.equal((await call(makeListEvaluations(true), { user, query: { page: "0" } })).status, 400);
});

test("createEvaluation: สร้างร่างพร้อม audit และปฏิเสธแบบไม่มีคำถาม ข้อผิดพลาดอื่นได้ 500", async (t) => {
  const audits: any[] = [];
  let fail = false;
  useFakePrisma(t, {
    serviceEvaluation: { create: async () => { if (fail) throw new Error("down"); return { id: "eval1" }; } },
    auditLog: auditLog(audits),
  });
  assert.deepEqual(await call(createEvaluation, { user, body: draft }), { status: 201, body: { id: "eval1" } });
  assert.deepEqual([audits[0].action, audits[0].entityId], ["service-evaluation.create", "eval1"]);
  assert.equal((await call(createEvaluation, { user, body: { ...draft, questions: [] } })).status, 400);
  fail = true;
  assert.equal((await call(createEvaluation, { user, body: draft })).status, 500);
  assert.equal(audits.length, 1);
});

test("editEvaluation และ changeEvaluationStatus: สำเร็จเมื่อรุ่นตรง ชนกันได้ 409 ข้อมูลผิดได้ 400", async (t) => {
  let count = 1;
  const updates: any[] = [];
  const audits: any[] = [];
  useFakePrisma(t, {
    serviceEvaluation: { updateMany: async (args: any) => { updates.push(args); return { count }; }, findUnique: async () => null },
    auditLog: auditLog(audits),
  });
  const edit = () => call(editEvaluation, { user, params, body: { ...draft, revision: 2 } });
  const change = (action: string) => call(changeEvaluationStatus, { user, params, body: { action, revision: 2 } });

  assert.equal((await edit()).status, 204);
  assert.deepEqual(updates[0].where, { id: "eval1", revision: 2, status: "DRAFT" });
  assert.equal((await change("close")).status, 204);
  assert.equal(updates[1].data.status, "CLOSED");
  assert.deepEqual(audits.map((row) => row.action), ["service-evaluation.update", "service-evaluation.status"]);
  assert.equal((await change("delete")).status, 400);
  assert.equal((await call(editEvaluation, { user, params, body: draft })).status, 400);
  count = 0;
  assert.equal((await edit()).status, 409);
});

test("getEvaluationResults: สรุปจำนวนผู้ตอบ และ 404 เมื่อยังเป็นร่างหรือไม่พบ", async (t) => {
  let found: unknown = {
    id: "eval1", questions: ["ข้อ 1"], collectComment: false, status: "PUBLISHED", opensAt: new Date(0), closesAt: null,
    _count: { responses: 2 },
  };
  useFakePrisma(t, {
    serviceEvaluation: { findFirst: async () => found },
    serviceEvaluationRating: { groupBy: async () => [{ questionIndex: 0, score: 4, _count: { _all: 2 } }] },
  });
  const ok = await call(getEvaluationResults, { user, params });
  assert.deepEqual([ok.status, ok.body.responseCount, ok.body.evaluation.status], [200, 2, "OPEN"]);
  found = null;
  assert.equal((await call(getEvaluationResults, { user, params })).status, 404);
});
