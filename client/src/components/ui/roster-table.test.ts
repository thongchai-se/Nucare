import assert from "node:assert/strict";
import { test } from "node:test";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { RosterMobileCard, RosterRow } from "./roster-table";

test("selected roster records tint the entire desktop row and mobile card", () => {
  const record = "รายการทดสอบ";
  const row = renderToStaticMarkup(jsx(RosterRow, { selected: true, children: jsx("td", { children: record }) }));
  const card = renderToStaticMarkup(jsx(RosterMobileCard, { selected: true, children: record }));

  assert.match(row, /^<tr class="[^"]*\bbg-blue-200\b/);
  assert.match(card, /^<div class="[^"]*\bbg-blue-200\b/);
});

test("clearing selection restores the normal row and card surfaces", () => {
  const row = renderToStaticMarkup(jsx(RosterRow, { selected: false, children: jsx("td", {}) }));
  const card = renderToStaticMarkup(jsx(RosterMobileCard, { children: "รายการทดสอบ" }));

  assert.match(row, /hover:bg-slate-50/);
  assert.doesNotMatch(row + card, /bg-blue-200/);
});
