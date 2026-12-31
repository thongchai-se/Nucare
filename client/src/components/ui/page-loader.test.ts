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

test("previews inside a card add no second frame, and paging previews cover the same number of rows", () => {
  const render = (props: object) => renderToStaticMarkup(createElement(InlineLoader, { variant: "table", ...props }));
  const rows = (markup: string) => markup.match(/items-center gap-3/g)?.length;
  assert.match(render({}), /rounded-2xl border border-slate-200/);
  assert.doesNotMatch(render({ flush: true }), /rounded-2xl|border-slate-200/);
  const fill = render({ fill: true, rows: 10 });
  assert.match(fill, /absolute inset-0/);
  assert.doesNotMatch(fill, /rounded-2xl|border-slate-200|min-h-16/);
  assert.equal(rows(fill), 10);
});
