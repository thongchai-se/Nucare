import assert from "node:assert/strict";
import test from "node:test";
import { fakeDb } from "../test-support/fake-prisma";
import { getEmailProvider } from "./email";
import { deliverEmailBlast } from "./email-blast";

test("deliverEmailBlast: ส่งแยกฉบับเป็นชุด บันทึกความคืบหน้าและยอดที่ส่งไม่สำเร็จ", async (t) => {
  const recipients = Array.from({ length: 7 }, (_, index) => `u${index}@example.invalid`);
  const sent: string[] = [];
  t.mock.method(getEmailProvider(), "send", async (message: any) => {
    sent.push(message.to);
    if (message.to.startsWith("u6")) throw new Error("refused");
    return { ok: !message.to.startsWith("u1"), provider: "test" };
  });
  const updates: unknown[] = [];
  const db = fakeDb<any>({ emailBlast: { update: async ({ data }: any) => { updates.push(data); return {}; } } });

  await deliverEmailBlast(db, { id: "b1", subject: "หัวข้อ", body: "เนื้อหา" }, recipients);

  assert.deepEqual(sent, recipients);
  assert.deepEqual(updates, [
    { sentCount: 4, failedCount: 1 },
    { sentCount: 5, failedCount: 2 },
    { status: "COMPLETED" },
  ]);
});
