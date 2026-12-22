import assert from "node:assert/strict";
import test from "node:test";
import { fetchPublicSiteMedia } from "./site-media-api";

test("ส่งคืนรายการว่างเมื่อ API โหลดสำเร็จและไม่มีสื่อ", async (context) => {
  const fetch = context.mock.method(globalThis, "fetch", async () => Response.json({ items: [] }));

  assert.deepEqual(await fetchPublicSiteMedia("HOME_GALLERY", true), []);
  assert.equal(fetch.mock.calls[0].arguments[0], "/api/site-media?slot=HOME_GALLERY&view=home");
});

test("คืน null เมื่อ API ตอบผิดพลาดเพื่อรักษาข้อมูลจากแคช", async (context) => {
  context.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));

  assert.equal(await fetchPublicSiteMedia("HOME_GALLERY"), null);
});

test("คืน null เมื่อคำขอสื่อหมดเวลา", async (context) => {
  context.mock.method(globalThis, "fetch", async () => {
    throw new DOMException("Timed out", "TimeoutError");
  });

  assert.equal(await fetchPublicSiteMedia("HOME_VIDEO"), null);
});
