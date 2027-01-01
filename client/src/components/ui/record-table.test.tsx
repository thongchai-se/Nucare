import assert from "node:assert/strict";
import { test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecordTable } from "./record-table";

Object.assign(globalThis, { React });
type Row = { id: string; name: string; locked?: boolean };
const render = (items: Row[]) => renderToStaticMarkup(createElement(RecordTable<Row>, {
  items, rowKey: ({ id }) => id, label: "รายชื่อ", emptyMessage: "ไม่มีรายชื่อ",
  columns: [{ key: "name", label: "นักศึกษา", width: "70%", render: ({ name }) => name }],
  actions: ({ locked }) => locked ? null : createElement("button", { type: "button" }, "เปิด"),
}));

test("ตารางกลางมีหัวจัดการชิดขวา และแสดงข้อมูลทั้งแบบตารางและแบบมือถือ", () => {
  const html = render([{ id: "1", name: "ก" }, { id: "2", name: "ข", locked: true }]);
  assert.match(html, /text-right[^>]*>จัดการ</);
  assert.equal(html.match(/>เปิด</g)?.length, 2);
  assert.equal(html.match(/<tr/g)?.length, 3);
  assert.match(html, /aria-label="รายชื่อ"/);
});

test("ไม่มีข้อมูลก็ยังมีหัวตารางและบอกว่าว่าง", () => {
  const html = render([]);
  assert.match(html, /นักศึกษา<\/th>/);
  assert.match(html, /ไม่มีรายชื่อ/);
});
