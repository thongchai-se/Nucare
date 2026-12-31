import assert from "node:assert/strict";
import test from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { getAdminAnnouncements, patchAdminAnnouncement } from "./site-announcements.controller";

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

const staff = { userId: "dev-1", role: "STUDENT_DEVELOPMENT" };
const student = { userId: "stu-1", role: "STUDENT" };
const row = { publicAnnouncement: null, studentAnnouncement: null };
const patch = { audience: "student", revision: "initial", enabled: true, title: "ประกาศ", message: "", snoozeDays: 1 };

test("getAdminAnnouncements: คืนค่าเริ่มต้นและรายการแบบสอบถาม บทบาทอื่นได้ 403", async (t) => {
  useFakePrisma(t, {
    siteSettings: { findUnique: async () => row },
    survey: { findMany: async () => [{ id: "s1", title: "แบบตัวอย่าง", status: "PUBLISHED" }] },
  });
  const ok = await call(getAdminAnnouncements, { user: staff });
  assert.deepEqual([ok.body.public.revision, ok.body.student.surveyMode, ok.body.surveys.length], ["initial", "legacy", 1]);
  assert.equal((await call(getAdminAnnouncements, { user: student })).status, 403);
});

test("patchAdminAnnouncement: บันทึกเป็นรุ่นใหม่พร้อม audit และปฏิเสธข้อมูลผิด รุ่นเก่า หรือไม่มีสิทธิ์", async (t) => {
  let updated = 1;
  const writes: any[] = [];
  const audits: any[] = [];
  useFakePrisma(t, {
    siteSettings: {
      findUnique: async () => row,
      updateMany: async (args: any) => { writes.push(args.data); return { count: updated }; },
    },
    survey: { count: async () => 0 },
    auditLog: { create: async ({ data }: any) => { audits.push(data); return data; } },
  });
  const run = (body: unknown, user = staff) => call(patchAdminAnnouncement, { user, body });

  assert.equal((await run(patch, student)).status, 403);
  assert.equal((await run({ ...patch, title: "" })).status, 400);
  assert.equal((await run({ ...patch, revision: "old" })).status, 409);
  assert.equal((await run({ ...patch, surveyMode: "selected", surveyIds: ["gone"] })).status, 400);
  assert.equal(writes.length, 0);

  const ok = await run(patch);
  assert.equal(ok.status, 200);
  assert.notEqual(ok.body.revision, "initial");
  assert.deepEqual([writes[0].studentAnnouncement.title, writes[0].updatedByUserId], ["ประกาศ", "dev-1"]);
  assert.equal(audits[0].action, "admin.site-settings.update");

  updated = 0;
  assert.equal((await run(patch)).status, 409);
  assert.equal(audits.length, 1);
});
