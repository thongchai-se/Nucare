import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import { fakeDb, type FakeTables } from "../test-support/fake-prisma";
import { carePlanSchema, completeStudentCarePlanStep, listStudentCarePlanSteps, readCarePlan, saveCarePlan, setCarePlanStepDone, type CarePlanInput } from "./care-plan";

type Tx = Prisma.TransactionClient;
const now = new Date("2027-01-05T03:00:00Z");
const scope = { referralId: "case", target: "COUNSELING_CENTER" as const, actorUserId: "carer" };
const step = (id: string, extra: object = {}) => ({
  id, title: `ขั้น ${id}`, owner: "STUDENT", dueAt: new Date("2027-01-09T17:00:00Z"), doneAt: null, result: null, ...extra,
});
const input = (steps: object[]): CarePlanInput => carePlanSchema.parse({ goal: "นอนหลับได้ดีขึ้น", steps });

function fixture(options: { owned?: boolean; existing?: object[] } = {}) {
  const writes: { method: string; data: unknown }[] = [];
  const log = (method: string, result: unknown = {}) => async (args: any) => { writes.push({ method, data: args.data ?? args.where }); return result; };
  const tables: FakeTables = {
    caseReferral: {
      findFirst: async ({ where }) => {
        assert.equal(where.acceptedByUserId, "carer");
        assert.equal(where.status, "ACCEPTED");
        return options.owned === false ? null : { id: "case" };
      },
      update: log("case.update"),
    },
    carePlanStep: {
      findMany: async () => options.existing ?? [],
      create: log("step.create"), update: log("step.update"), deleteMany: log("step.delete"), updateMany: log("step.done", { count: 1 }),
    },
  };
  return { tx: fakeDb<Tx>(tables), writes };
}

test("บันทึกแผน เพิ่มขั้นใหม่ แก้ขั้นเดิม และลบขั้นที่เอาออก", async () => {
  const { tx, writes } = fixture({ existing: [step("keep"), step("drop")] });
  const saved = await saveCarePlan(tx, scope, input([
    { id: "keep", title: "ขั้นที่แก้แล้ว", owner: "CARER", dueAt: null },
    { title: "ขั้นใหม่", owner: "STUDENT", dueAt: "2027-01-12" },
  ]), now);
  assert.deepEqual(saved, { kind: "saved", stepCount: 2 });
  assert.deepEqual(writes.map(({ method }) => method), ["case.update", "step.delete", "step.update", "step.create"]);
  assert.deepEqual(writes[1].data, { id: { in: ["drop"] } });
  assert.deepEqual(writes[3].data, { position: 1, title: "ขั้นใหม่", owner: "STUDENT", dueAt: new Date("2027-01-11T17:00:00Z"), referralId: "case" });
});

test("คนที่ไม่ได้ดูแลเคสบันทึกและทำเครื่องหมายเสร็จไม่ได้", async () => {
  const { tx, writes } = fixture({ owned: false });
  assert.deepEqual(await saveCarePlan(tx, scope, input([{ title: "ขั้น", owner: "CARER", dueAt: null }]), now), { kind: "denied" });
  assert.equal(await setCarePlanStepDone(tx, scope, "a", { done: true }, now), false);
  assert.deepEqual(writes, []);
});

test("ขั้นที่เสร็จแล้วแก้หรือลบไม่ได้ และไม่รับกำหนดที่ผ่านมาแล้ว", async () => {
  const done = step("done", { doneAt: now });
  const attempt = async (existing: object[], steps: object[]) => {
    const { tx, writes } = fixture({ existing });
    const { kind } = await saveCarePlan(tx, scope, input(steps), now);
    assert.deepEqual(writes, []);
    return kind;
  };
  const same = { id: "done", title: "ขั้น done", owner: "STUDENT", dueAt: "2027-01-10" };
  assert.equal(await attempt([done], [{ ...same, title: "แก้ย้อนหลัง" }]), "stale");
  assert.equal(await attempt([done], [{ title: "ขั้นใหม่", owner: "CARER", dueAt: null }]), "stale");
  assert.equal(await attempt([], [{ ...same, id: "missing" }]), "stale");
  assert.equal(await attempt([], [{ title: "ขั้นใหม่", owner: "CARER", dueAt: "2027-01-04" }]), "pastDue");
  // กำหนดเดิมที่เลยวันแล้วยังบันทึกแผนต่อได้
  const late = fixture({ existing: [step("late", { dueAt: new Date("2027-01-01T17:00:00Z") })] });
  assert.equal((await saveCarePlan(late.tx, scope, input([{ id: "late", title: "ขั้น late", owner: "STUDENT", dueAt: "2027-01-02" }]), now)).kind, "saved");
});

test("ทำเครื่องหมายเสร็จเก็บผล ย้อนกลับแล้วล้างผล", async () => {
  const { tx, writes } = fixture();
  assert.equal(await setCarePlanStepDone(tx, scope, "a", { done: true, result: "ทำได้ 5 วัน" }, now), true);
  assert.equal(await setCarePlanStepDone(tx, scope, "a", { done: false }, now), true);
  assert.deepEqual(writes.map(({ data }) => data), [{ doneAt: now, result: "ทำได้ 5 วัน" }, { doneAt: null, result: null }]);
});

test("อ่านแผนได้เฉพาะผู้ดูแล และนักศึกษาเห็นเฉพาะขั้นของตน", async () => {
  const db = fakeDb<Tx>({
    caseReferral: { findFirst: async ({ where }) => where.acceptedByUserId === "carer" ? { carePlanGoal: "เป้าหมาย", carePlanSteps: [] } : null },
    carePlanStep: {
      findMany: async ({ where, select }) => {
        assert.equal(where.owner, "STUDENT");
        assert.deepEqual(where.referral, { studentId: "student", status: "ACCEPTED" });
        assert.equal(select.result, undefined);
        return [{ id: "a", title: "จดเวลานอน", dueAt: null, doneAt: null, referral: { acceptedBy: null } }];
      },
    },
  });
  assert.deepEqual(await readCarePlan(db, scope), { goal: "เป้าหมาย", steps: [] });
  assert.equal(await readCarePlan(db, { ...scope, actorUserId: "other" }), null);
  assert.deepEqual(await listStudentCarePlanSteps(db, "student"), [{ id: "a", title: "จดเวลานอน", dueAt: null, doneAt: null, carerName: null }]);
});

test("ผู้ดูแลกดเสร็จได้เฉพาะขั้นของตน นักศึกษากดได้เฉพาะขั้นของตนในเคสที่เปิดอยู่", async () => {
  const wheres: Record<string, unknown>[] = [];
  const tx = fakeDb<Tx>({
    $queryRaw: async () => [], caseReferral: { findFirst: async () => ({ id: "case" }) },
    carePlanStep: {
      findFirst: async ({ where }) => { wheres.push(where); return where.id === "mine" ? { referralId: "case" } : null; },
      updateMany: async ({ where }) => { wheres.push(where); return { count: 1 }; },
    },
  });
  await setCarePlanStepDone(tx, scope, "a", { done: true }, now);
  await setCarePlanStepDone(tx, scope, "a", { done: false }, now);
  assert.deepEqual(wheres.map(({ owner }) => owner), ["CARER", undefined]);
  assert.equal(await completeStudentCarePlanStep(tx, "student", "mine", now), "case");
  assert.deepEqual(wheres[2], { id: "mine", owner: "STUDENT", doneAt: null, referral: { studentId: "student", status: "ACCEPTED" } });
  assert.equal(await completeStudentCarePlanStep(tx, "student", "other", now), null);
});
