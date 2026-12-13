import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { InlineLoader, PageLoader } from "./page-loader";

test("page loading marks its accessible preview as a full-page fallback", () => {
  const markup = renderToStaticMarkup(createElement(PageLoader));
  assert.match(markup, /data-loading-preview=""/);
  assert.match(markup, /data-page-loading=""/);
  assert.match(markup, /role="status"[^>]*>กำลังโหลดหน้า</);
  assert.doesNotMatch(markup, /data-document-loading|page-loading-overlay|<button|<a |<input|tabindex=/i);
});

test("inline previews announce their own data and hide decorative content", () => {
  const markup = renderToStaticMarkup(createElement(InlineLoader, {
    label: "กำลังโหลดนัดหมาย",
    variant: "chat",
    rows: 2,
  }));
  assert.equal(markup.match(/role="status"/g)?.length, 1);
  assert.ok(markup.includes("กำลังโหลดนัดหมาย</span><div aria-hidden=\"true\""));
  assert.doesNotMatch(markup, /data-document-loading|data-page-loading|animate-|<button|<textarea|tabindex=/i);
});
