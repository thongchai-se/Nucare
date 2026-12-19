import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { usePublicSiteMedia } from "./use-public-site-media";

test("รายการสื่อที่ยังโหลดอยู่ใช้ค่าอ้างอิงเดิมระหว่างเรนเดอร์", () => {
  const results: ReturnType<typeof usePublicSiteMedia>[] = [];

  function CaptureMedia() {
    results.push(usePublicSiteMedia("STUDENT_ACTIVITY"));
    return null;
  }

  renderToStaticMarkup(createElement(CaptureMedia));
  renderToStaticMarkup(createElement(CaptureMedia));
  assert.equal(results.length, 2);
  assert.ok(results.every(({ isLoading }) => isLoading));
  assert.deepEqual(results[0].items, []);
  assert.strictEqual(results[0].items, results[1].items);
});
