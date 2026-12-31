import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import express from "express";
import { useFakePrisma } from "../test-support/fake-prisma";
import { activityPhotosRouter } from "./activity-photos.routes";

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const imageDataUrl = `data:image/png;base64,${png.toString("base64")}`;

/** เปิดเราเตอร์บนพอร์ตชั่วคราวของเครื่อง พร้อมผู้ใช้จำลอง */
async function serve(t: TestContext, managed: boolean) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { userId: "dev-1", role: "STUDENT_DEVELOPMENT" }; next(); });
  app.use("/:id/photos", activityPhotosRouter(managed));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/act-1/photos`;
  return (method: string, suffix = "", body?: unknown) => fetch(base + suffix, {
    method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("หน้าสาธารณะอ่านได้เฉพาะกิจกรรมที่เปิดอยู่ และแก้ไขไม่ได้", async (t) => {
  let activity: { id: string } | null = { id: "act-1" };
  let where: any;
  useFakePrisma(t, {
    siteMediaItem: { findFirst: async (args: any) => { where = args.where; return activity; } },
    activityPhoto: {
      findMany: async () => [{ id: 1, caption: "ภาพ" }],
      findFirst: async ({ where }: any) => where.id === 1
        ? { id: 1, activityId: "act-1", digest: "a".repeat(64), mime: "image/png", content: png }
        : null,
    },
  });
  const request = await serve(t, false);
  const list = await request("GET");
  assert.deepEqual(await list.json(), { photos: [{ id: 1, caption: "ภาพ" }] });
  assert.equal(where.isActive, true);
  assert.equal(list.headers.get("cache-control"), "private, no-store");
  const photo = await request("GET", "/1");
  assert.equal(photo.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), png);
  assert.equal((await request("GET", "/2")).status, 404);
  assert.equal((await request("GET", "/abc")).status, 400);
  assert.equal((await request("POST", "", { imageDataUrl })).status, 404);
  assert.equal((await request("DELETE", "/1")).status, 404);
  activity = null;
  assert.equal((await request("GET")).status, 404);
});

test("ฝ่ายพัฒนานักศึกษาเพิ่ม แก้คำบรรยาย และลบภาพพร้อม audit", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "nucare-route-"));
  const previous = process.env.UPLOADS_DIR;
  process.env.UPLOADS_DIR = root;
  t.after(async () => {
    if (previous === undefined) delete process.env.UPLOADS_DIR;
    else process.env.UPLOADS_DIR = previous;
    await rm(root, { recursive: true, force: true });
  });
  let stored: any = null;
  let used: unknown = [];
  const audits: any[] = [];
  useFakePrisma(t, {
    siteMediaItem: {
      findFirst: async () => ({ id: "act-1" }),
      findUnique: async () => ({ articleContent: used }),
    },
    activityPhoto: {
      findUnique: async () => stored,
      upsert: async ({ create }: any) => (stored = { id: 5, ...create }),
      updateMany: async ({ where }: any) => ({ count: where.id === 5 ? 1 : 0 }),
      findFirst: async () => stored,
      deleteMany: async () => { stored = null; return { count: 1 }; },
    },
    auditLog: { create: async ({ data }: any) => { audits.push(data); return data; } },
  });
  const request = await serve(t, true);

  assert.equal((await request("POST", "", { imageDataUrl: "short" })).status, 400);
  assert.equal((await request("POST", "", { imageDataUrl: "x".repeat(64) })).status, 400);
  const added = await request("POST", "", { imageDataUrl });
  assert.equal(added.status, 201);
  assert.deepEqual(await added.json(), { photoId: 5 });
  assert.equal((await request("POST", "", { imageDataUrl })).status, 200);
  assert.equal((await request("PATCH", "/5", { caption: "ใหม่" })).status, 204);
  assert.equal((await request("PATCH", "/6", { caption: "ใหม่" })).status, 404);
  assert.equal((await request("PATCH", "/5", { caption: "x".repeat(201) })).status, 400);
  used = [{ tag: "img", photoId: 5 }];
  assert.equal((await request("DELETE", "/5")).status, 409);
  used = [];
  assert.equal((await request("DELETE", "/5")).status, 204);
  assert.equal((await request("DELETE", "/5")).status, 404);
  assert.deepEqual(audits.map((row) => row.action), ["site-media.photo.add", "site-media.photo.update", "site-media.photo.delete"]);
  assert.ok(audits.every((row) => row.actorUserId === "dev-1" && row.entityId === "act-1" && row.description === "photo=5"));
});
