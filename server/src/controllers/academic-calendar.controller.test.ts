import assert from "node:assert/strict";
import test from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { getAcademicCalendar, putAcademicCalendar } from "./academic-calendar.controller";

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

test("getAcademicCalendar: คืนห้าปีรอบปีปัจจุบัน และ 500 เมื่ออ่านไม่สำเร็จ", async (t) => {
  let fail = false;
  useFakePrisma(t, { academicTermCalendar: { findMany: async () => { if (fail) throw new Error("down"); return []; } } });
  const ok = await call(getAcademicCalendar);
  assert.equal(ok.status, 200);
  assert.deepEqual(
    ok.body.years.map((year: any) => year.academicYear - ok.body.currentAcademicYear),
    [1, 0, -1, -2, -3],
  );
  assert.equal(ok.body.years[0].isSet, false);
  fail = true;
  assert.equal((await call(getAcademicCalendar)).status, 500);
});

test("putAcademicCalendar: บันทึกพร้อม audit และปฏิเสธข้อมูลผิดหรือภาคเรียงผิด", async (t) => {
  const saved: any[] = [];
  const audits: any[] = [];
  useFakePrisma(t, {
    academicTermCalendar: { findMany: async () => [], upsert: async (args: any) => { saved.push(args); return {}; } },
    auditLog: { create: async ({ data }: any) => { audits.push(data); return data; } },
  });
  const put = (body: unknown, academicYear = "2569") =>
    call(putAcademicCalendar, { user: admin, params: { academicYear }, body });
  const starts = { first: "2026-06-08", second: "2026-11-02", summer: "2027-04-05" };

  assert.equal((await put(starts, "2026")).status, 400);
  assert.equal((await put({ ...starts, first: "2026-02-30" })).status, 400);
  assert.equal((await put({ ...starts, second: "2026-06-01" })).status, 400);
  assert.equal(saved.length, 0);

  assert.equal((await put(starts)).status, 200);
  assert.deepEqual(saved[0].where, { academicYear: 2569 });
  assert.deepEqual([audits[0].action, audits[0].actorUserId, audits[0].entityId], ["admin.academic-calendar.update", "admin-1", "2569"]);
});
