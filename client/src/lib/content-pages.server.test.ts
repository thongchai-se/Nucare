import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { contentPageMetadata, readContentPage, readContentPageLinks } from "./content-pages.server";

const original = process.env.NUCARE_API_PROXY_URL;
afterEach(() => {
  if (original === undefined) delete process.env.NUCARE_API_PROXY_URL;
  else process.env.NUCARE_API_PROXY_URL = original;
});

test("หน้าที่ลบแล้วหายทันที และไม่ให้ Next เก็บคำตอบไว้", async (t) => {
  process.env.NUCARE_API_PROXY_URL = "http://api.test";
  const page = { kind: "COURSE", slug: "nursing-4", title: "หลักสูตร", summary: "", body: "x", metaTitle: "", metaDescription: "", updatedAt: "" };
  let deleted = false;
  const options: (RequestInit & { next?: unknown })[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    options.push(init);
    return deleted ? Response.json({ message: "ไม่พบหน้านี้" }, { status: 404 }) : Response.json({ page });
  });
  assert.equal((await readContentPage("COURSE", "nursing-4"))?.title, "หลักสูตร");
  deleted = true;
  assert.equal(await readContentPage("COURSE", "nursing-4"), null);
  assert.equal((await contentPageMetadata("COURSE", "nursing-4")).title, "ไม่พบหน้านี้");
  assert.ok(options.every(({ cache, next }) => cache === "no-store" && next === undefined));
});

test("API มีปัญหาไม่ทำให้หน้าที่มีจริงกลายเป็นไม่พบ ส่วนรายการลิงก์ว่างได้", async (t) => {
  process.env.NUCARE_API_PROXY_URL = "http://api.test";
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 500 }));
  await assert.rejects(readContentPage("PAGE", "about"));
  assert.deepEqual(await readContentPageLinks(), []);
});
