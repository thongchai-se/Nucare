import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import { useFakePrisma } from "../test-support/fake-prisma";
import {
  changeServiceEvaluationStatus, createServiceEvaluation, EvaluationError, getPendingServiceEvaluation,
  listServiceEvaluations, readServiceEvaluationResults, submitServiceEvaluation, updateServiceEvaluation,
} from "./service-evaluation";

const past = new Date("2020-01-01T00:00:00Z");
const future = new Date("2099-01-01T00:00:00Z");
const draft = { title: "แบบประเมินตัวอย่าง", description: "", questions: ["ข้อหนึ่ง"], audienceRoles: ["STUDENT" as const], collectComment: false };
const open = { status: "PUBLISHED", opensAt: past, closesAt: null, audienceRoles: ["STUDENT"], questions: ["ข้อหนึ่ง", "ข้อสอง"], collectComment: true };
const rejects = (work: Promise<unknown>, status: number) =>
  assert.rejects(work, (error: unknown) => error instanceof EvaluationError && error.status === status);
const prismaError = (code: string) => new Prisma.PrismaClientKnownRequestError("x", { code, clientVersion: "test" });

describe("service evaluation data", () => {
  it("SE-10 รายการแสดงสถานะตามเวลาและจำนวนผู้ตอบ โดยเลขหน้าเกินถูกดึงกลับ", async (t) => {
    let args: any;
    useFakePrisma(t, { serviceEvaluation: {
      count: async () => 13,
      findMany: async (input) => { args = input; return [{ id: "e1", status: "PUBLISHED", opensAt: future, closesAt: null, _count: { responses: 4 } }]; },
    } });
    const result = await listServiceEvaluations(9, false);
    assert.equal(result.page, 2);
    assert.equal(args.skip, 12);
    assert.equal(args.where.status.not, "DRAFT");
    assert.deepEqual([result.items[0].status, result.items[0].responseCount, result.total], ["SCHEDULED", 4, 13]);
    assert.ok(!("_count" in result.items[0]));
    await listServiceEvaluations(1, true);
    assert.deepEqual(args.where, {});
  });

  it("SE-11 สร้างฉบับร่างและแก้ได้เฉพาะ revision ที่ตรง", async (t) => {
    const writes: any[] = [];
    let count = 1;
    useFakePrisma(t, { serviceEvaluation: {
      create: async ({ data }) => { writes.push(data); return { id: "new" }; },
      updateMany: async (args) => { writes.push(args); return { count }; },
    } });
    assert.deepEqual(await createServiceEvaluation(draft), { id: "new" });
    assert.equal(writes[0].title, draft.title);
    await updateServiceEvaluation("e1", 2, draft);
    assert.deepEqual(writes[1].where, { id: "e1", revision: 2, status: "DRAFT" });
    assert.deepEqual(writes[1].data.revision, { increment: 1 });
    count = 0;
    await rejects(updateServiceEvaluation("e1", 1, draft), 409);
  });

  it("SE-12 เปลี่ยนสถานะตามคำสั่ง และปฏิเสธเวลาที่ผิดหรือสถานะที่เปลี่ยนแล้ว", async (t) => {
    const writes: any[] = [];
    let count = 1;
    useFakePrisma(t, { serviceEvaluation: { updateMany: async (args) => { writes.push(args); return { count }; } } });
    await rejects(changeServiceEvaluationStatus("e1", { action: "publish", revision: 0, opensAt: past }), 400);
    await rejects(changeServiceEvaluationStatus("e1", { action: "publish", revision: 0, opensAt: future, closesAt: future }), 400);
    assert.equal(writes.length, 0);
    await changeServiceEvaluationStatus("e1", { action: "publish", revision: 0 });
    assert.equal(writes[0].where.status, "DRAFT");
    assert.equal(writes[0].data.status, "PUBLISHED");
    assert.equal(writes[0].data.opensAt, writes[0].data.publishedAt);
    await changeServiceEvaluationStatus("e1", { action: "openNow", revision: 1 });
    assert.ok(writes[1].where.opensAt.gt instanceof Date && writes[1].data.opensAt instanceof Date);
    await changeServiceEvaluationStatus("e1", { action: "cancelSchedule", revision: 1 });
    assert.deepEqual([writes[2].data.status, writes[2].data.opensAt], ["DRAFT", null]);
    await changeServiceEvaluationStatus("e1", { action: "close", revision: 3 });
    assert.equal(writes[3].where.status, "PUBLISHED");
    assert.ok(writes[3].where.opensAt.lte instanceof Date);
    assert.deepEqual(writes[3].where.OR[0], { closesAt: null });
    assert.deepEqual([writes[3].where.id, writes[3].where.revision, writes[3].data.status], ["e1", 3, "CLOSED"]);
    count = 0;
    await rejects(changeServiceEvaluationStatus("e1", { action: "close", revision: 3 }), 409);
  });

  it("SE-13 แบบที่รอตอบกรองตามบทบาทและตัดแบบที่ตอบแล้ว", async (t) => {
    let args: any;
    useFakePrisma(t, { serviceEvaluation: { findFirst: async (input) => { args = input; return { id: "e1" }; } } });
    assert.deepEqual(await getPendingServiceEvaluation("u1", "STUDENT"), { id: "e1" });
    assert.equal(args.where.status, "PUBLISHED");
    assert.deepEqual(args.where.audienceRoles, { has: "STUDENT" });
    assert.deepEqual(args.where.responses, { none: { respondentId: "u1" } });
    assert.ok(!("audienceRoles" in args.select));
  });

  function submitFixture(t: Parameters<typeof useFakePrisma>[0], state: { evaluation?: object | null; responded?: boolean; errors?: Error[] } = {}) {
    const created: any[] = [];
    useFakePrisma(t, {
      serviceEvaluation: { findUnique: async () => state.evaluation === undefined ? open : state.evaluation },
      serviceEvaluationResponse: {
        findUnique: async () => state.responded ? { id: "r" } : null,
        create: async ({ data }) => {
          const error = state.errors?.shift();
          if (error) throw error;
          created.push(data);
          return { id: "r" };
        },
      },
    });
    return created;
  }

  it("SE-14 บันทึกคะแนนรายข้อ และข้ามเมื่อเคยตอบแล้ว", async (t) => {
    const state = { responded: false };
    const created = submitFixture(t, state);
    await submitServiceEvaluation("e1", "u1", "STUDENT", { scores: [0, 5], comment: "" });
    assert.equal(created[0].comment, null);
    assert.deepEqual(created[0].ratings.create, [{ score: 0, questionIndex: 0 }, { score: 5, questionIndex: 1 }]);
    state.responded = true;
    await submitServiceEvaluation("e1", "u1", "STUDENT", { scores: [1, 1] });
    assert.equal(created.length, 1);
  });

  it("SE-15 ปฏิเสธแบบที่ไม่มี บทบาทอื่น แบบปิด คะแนนไม่ครบ และความคิดเห็นที่ไม่เปิดรับ", async (t) => {
    const state: { evaluation: object | null } = { evaluation: null };
    const created = submitFixture(t, state);
    const send = (input = { scores: [1, 1] } as { scores: number[]; comment?: string }) => submitServiceEvaluation("e1", "u1", "STUDENT", input);
    await rejects(send(), 404);
    state.evaluation = { ...open, audienceRoles: ["ADVISOR"] };
    await rejects(send(), 403);
    state.evaluation = { ...open, status: "CLOSED" };
    await rejects(send(), 409);
    state.evaluation = open;
    await rejects(send({ scores: [1] }), 400);
    state.evaluation = { ...open, collectComment: false };
    await rejects(send({ scores: [1, 1], comment: "ข้อความ" }), 400);
    assert.equal(created.length, 0);
  });

  it("SE-16 ส่งซ้ำพร้อมกันถือว่าสำเร็จ ชนกันลองใหม่หนึ่งครั้ง และข้อผิดพลาดอื่นส่งต่อ", async (t) => {
    const state = { errors: [prismaError("P2002")] as Error[] };
    const created = submitFixture(t, state);
    const send = () => submitServiceEvaluation("e1", "u1", "STUDENT", { scores: [1, 1] });
    await send();
    assert.equal(created.length, 0);
    state.errors = [prismaError("P2034")];
    await send();
    assert.equal(created.length, 1);
    state.errors = [prismaError("P2034"), prismaError("P2034")];
    await rejects(send(), 409);
    state.errors = [prismaError("P2003")];
    await assert.rejects(send(), Prisma.PrismaClientKnownRequestError);
  });

  it("SE-17 ผลรวมคะแนนและความคิดเห็นโดยไม่อ่านข้อมูลผู้ตอบ", async (t) => {
    let commentArgs: any;
    useFakePrisma(t, {
      serviceEvaluation: { findFirst: async () => ({ id: "e1", status: "CLOSED", opensAt: past, closesAt: null, collectComment: true, questions: ["ข้อหนึ่ง"], _count: { responses: 2 } }) },
      serviceEvaluationRating: { groupBy: async () => [{ questionIndex: 0, score: 4, _count: { _all: 1 } }, { questionIndex: 0, score: 2, _count: { _all: 1 } }] },
      serviceEvaluationResponse: {
        count: async () => 21,
        findMany: async (args) => { commentArgs = args; return [{ id: "r1", comment: "ดี" }]; },
      },
    });
    const result = await readServiceEvaluationResults("e1", 5);
    assert.equal(result.average, 3);
    assert.equal(result.responseCount, 2);
    assert.equal(result.evaluation.status, "CLOSED");
    assert.deepEqual([result.comments.page, result.comments.total, commentArgs.skip], [2, 21, 20]);
    assert.deepEqual(commentArgs.select, { id: true, comment: true });
  });

  it("SE-18 ไม่พบผลของแบบร่าง และแบบที่ไม่เก็บความคิดเห็นไม่อ่านความคิดเห็น", async (t) => {
    let found: object | null = null;
    useFakePrisma(t, {
      serviceEvaluation: { findFirst: async () => found },
      serviceEvaluationRating: { groupBy: async () => [] },
      serviceEvaluationResponse: {},
    });
    await rejects(readServiceEvaluationResults("e1", 1), 404);
    found = { id: "e1", status: "PUBLISHED", opensAt: past, closesAt: null, collectComment: false, questions: ["ข้อหนึ่ง"], _count: { responses: 0 } };
    const result = await readServiceEvaluationResults("e1", 1);
    assert.equal(result.average, null);
    assert.deepEqual(result.comments.items, []);
  });
});
