import assert from "node:assert/strict";
import test from "node:test";
import { fakeDb } from "../test-support/fake-prisma";
import { planStudyYearPromotion, promoteStudyYears } from "./study-year-promotion";

const updates: any[] = [];
const db = () => fakeDb<any>({
  user: {
    groupBy: async () => [{ studyYear: 1, _count: { _all: 5 } }, { studyYear: 4, _count: { _all: 3 } }],
    count: async () => 2,
    updateMany: async (args: any) => { updates.push(args); return { count: args.where.studyYear === 4 ? 2 : 1 }; },
  },
});
const plan = { activeByYear: [5, 0, 0, 3, 0, 0, 0], graduating: 2, staying: 1 };

test("planStudyYearPromotion: นับรายชั้นปี จำนวนจบ และที่ค้างปีสุดท้าย", async () => {
  assert.deepEqual(await planStudyYearPromotion(db()), plan);
});

test("promoteStudyYears: ปิดบัญชีคนจบก่อน แล้วเลื่อนจากปีสูงลงมาโดยข้ามปีสุดท้ายของหลักสูตร", async () => {
  updates.length = 0;
  const now = new Date("2026-06-01T00:00:00.000Z");
  assert.deepEqual(await promoteStudyYears(db(), plan, now), { promoted: 5, graduated: 2 });
  assert.deepEqual(updates[0].data, { isActive: false, deactivatedAt: now });
  assert.deepEqual(updates.slice(1).map((args) => [args.where.studyYear, args.data.studyYear]), [
    [6, 7], [5, 6], [3, 4], [2, 3], [1, 2],
  ]);
});

test("promoteStudyYears: จำนวนไม่ตรงกับที่ยืนยันจะไม่แก้ข้อมูล", async () => {
  updates.length = 0;
  assert.equal(await promoteStudyYears(db(), { ...plan, graduating: 3 }), null);
  assert.equal(await promoteStudyYears(db(), { ...plan, activeByYear: [4, 0, 0, 3, 0, 0, 0] }), null);
  assert.equal(updates.length, 0);
});
