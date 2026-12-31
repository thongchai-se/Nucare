import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import express from "express";
import { useFakePrisma } from "../test-support/fake-prisma";
import { openConsultationRoutes } from "./open-consultation.routes";

async function serve(t: TestContext, author: "STUDENT" | "SPECIALIST", signedIn = true) {
  const app = express();
  app.use(express.json());
  if (signedIn) app.use((req, _res, next) => { req.user = { userId: "u-1", role: author === "STUDENT" ? "STUDENT" : "MENTAL_HEALTH" }; next(); });
  app.use(openConsultationRoutes(author));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return (method: string, url: string, body?: unknown) => fetch(base + url, {
    method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("ไม่เข้าสู่ระบบได้ 401 และข้อมูลผิดรูปได้ 400 โดยไม่แตะฐานข้อมูล", async (t) => {
  useFakePrisma(t, {});
  const anonymous = await serve(t, "SPECIALIST", false);
  assert.equal((await anonymous("GET", "/queue-status")).status, 401);
  const request = await serve(t, "SPECIALIST");
  assert.equal((await request("GET", "/?after=1")).status, 400);
  assert.equal((await request("POST", "/messages", { roomId: "r", clientMessageId: "x", body: "hi" })).status, 400);
  assert.equal((await request("POST", "/end", {})).status, 400);
});

test("ผู้เชี่ยวชาญนับคิวได้ และข้อผิดพลาดฐานข้อมูลไม่หลุดออกไป", async (t) => {
  let fail = false;
  useFakePrisma(t, {
    openConsultationRoom: { count: async () => { if (fail) throw new Error("ข้อความสนทนาลับ"); return 2; } },
  });
  const request = await serve(t, "SPECIALIST");
  assert.deepEqual(await (await request("GET", "/queue-status")).json(), { count: 2 });
  fail = true;
  const failed = await request("GET", "/queue-status");
  assert.equal(failed.status, 500);
  assert.equal((await failed.text()).includes("ลับ"), false);
  assert.equal((await request("POST", "/start", { mode: "ANONYMOUS" })).status, 404);
});

test("เส้นทางนักศึกษาไม่มีคิวของผู้เชี่ยวชาญ และเริ่มห้องไม่ได้ถ้าไม่ได้ยินยอม", async (t) => {
  useFakePrisma(t, { healthDataConsent: { findFirst: async () => null } });
  const request = await serve(t, "STUDENT");
  assert.equal((await request("GET", "/queue-status")).status, 404);
  assert.equal((await request("POST", "/claim", { roomId: "r" })).status, 404);
  const refused = await request("POST", "/start", { mode: "ANONYMOUS" });
  assert.equal(refused.status, 403);
});
