import assert from "node:assert/strict";
import test from "node:test";
import { getEmailProvider, sendAppEmail } from "./index";

test("sendAppEmail: ตัดช่องว่าง เติมลิงก์เข้าสู่ระบบ และปฏิเสธผู้รับที่ไม่ใช่อีเมล", async (t) => {
  const previous = process.env.CLIENT_ORIGIN;
  process.env.CLIENT_ORIGIN = "http://localhost:3000";
  t.after(() => {
    if (previous === undefined) delete process.env.CLIENT_ORIGIN;
    else process.env.CLIENT_ORIGIN = previous;
  });
  const sent: any[] = [];
  t.mock.method(getEmailProvider(), "send", async (message: any) => { sent.push(message); return { ok: true as const }; });

  assert.deepEqual(await sendAppEmail({ to: " a@example.invalid ", subject: " หัวข้อ ", text: " เนื้อหา ", html: "<p>x</p>" }), { ok: true });
  assert.deepEqual([sent[0].to, sent[0].subject], ["a@example.invalid", "หัวข้อ"]);
  assert.equal(sent[0].text, "เนื้อหา\n\nเข้าสู่ระบบ: http://localhost:3000/?auth=login");
  assert.ok(sent[0].html.includes('href="http://localhost:3000/?auth=login"'));

  const refused = await sendAppEmail({ to: "not-an-address", subject: "s", text: "t" });
  assert.deepEqual([refused.ok, refused.skipped], [false, true]);
  assert.equal(sent.length, 1);
});
