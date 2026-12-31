import assert from "node:assert/strict";
import { test } from "node:test";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { RosterMobileCard, RosterRow, RosterTable, TableEmptyRow } from "./roster-table";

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

const emptyTable = (wideOnly: boolean) =>
  renderToStaticMarkup(jsx(RosterTable, {
    columns: [{ key: "a", label: "ก" }, { key: "b", label: "ข", wideOnly }, { key: "c", label: "ค" }],
    emptyMessage: "ไม่พบรายการ",
    children: [],
  }));

test("an empty table spans only the columns visible at each screen size", () => {
  const html = emptyTable(true);
  assert.match(html, /<tr class="xl:hidden"><td colSpan="2"/);
  assert.match(html, /<tr class="hidden xl:table-row"><td colSpan="3"/);
});

test("an empty table without hidden columns has a single message row", () => {
  const html = emptyTable(false);
  assert.equal(html.match(/ไม่พบรายการ/g)?.length, 1);
  assert.match(html, /<td colSpan="3"/);
});

test("an empty row can follow the 2xl breakpoint", () => {
  const html = renderToStaticMarkup(jsx(TableEmptyRow, { columnCount: 8, narrowColumnCount: 5, wideFrom: "2xl", children: "ว่าง" }));
  assert.match(html, /<tr class="2xl:hidden"><td colSpan="5"/);
  assert.match(html, /<tr class="hidden 2xl:table-row"><td colSpan="8"/);
});
