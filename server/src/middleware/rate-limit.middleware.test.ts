import assert from "node:assert/strict";
import test from "node:test";
import type { RequestHandler } from "express";
import { apiRateLimit, apiWriteRateLimit } from "./rate-limit.middleware";

/** คืนว่าคำขอถูกนับโควตาหรือไม่ โดยดูจาก header ของตัวจำกัด */
async function counted(limiter: RequestHandler, method: string, path: string): Promise<boolean> {
  const headers: string[] = [];
  const req = { method, path, ip: "127.0.0.1", headers: {}, app: { get: () => false }, socket: {} };
  const res = { setHeader: (name: string) => { headers.push(name); }, getHeader: () => undefined, on: () => {}, headersSent: false };
  await new Promise<void>((resolve, reject) => {
    limiter(req as never, res as never, (error?: unknown) => error ? reject(error) : resolve());
  });
  return headers.some((name) => name.toLowerCase().startsWith("ratelimit"));
}

test("skip: health ไม่ถูกนับ และการจำกัดการเขียนไม่นับคำขออ่าน", async () => {
  for (const path of ["/health", "/health/ready", "/api/health", "/api/health/ready"]) {
    assert.equal(await counted(apiRateLimit, "GET", path), false, path);
    assert.equal(await counted(apiWriteRateLimit, "POST", path), false, path);
  }
  for (const method of ["GET", "HEAD", "OPTIONS"]) assert.equal(await counted(apiWriteRateLimit, method, "/api/x"), false, method);
  assert.equal(await counted(apiWriteRateLimit, "POST", "/api/x"), true);
  assert.equal(await counted(apiRateLimit, "GET", "/api/x"), true);
});
