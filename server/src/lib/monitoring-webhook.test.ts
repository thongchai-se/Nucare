import assert from "node:assert/strict";
import test from "node:test";
import { sendSecurityAlertWebhook } from "./monitoring";

test("sendSecurityAlertWebhook: ใช้ fetch กลาง คืนผลตามสถานะ และไม่เรียกเมื่อ URL ใช้ไม่ได้", async (t) => {
  const calls: string[] = [];
  let status = 200;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(url);
    return new Response(null, { status });
  });
  const send = (webhookUrl: string) => sendSecurityAlertWebhook({ action: "security.privilege-probe" }, { webhookUrl });

  assert.equal(await send("https://alerts.example.invalid/hook"), true);
  status = 500;
  assert.equal(await send("https://alerts.example.invalid/hook"), false);
  for (const bad of ["", "file:///etc/passwd", "not a url"]) assert.equal(await send(bad), false);
  assert.equal(calls.length, 2);
});
