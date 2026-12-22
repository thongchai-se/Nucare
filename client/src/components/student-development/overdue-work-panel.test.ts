import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { formatOverdueOwnerText, OverdueWorkRow, type OverdueWork } from "./overdue-work-panel";

Object.assign(globalThis, { React });

const makeItem = (overrides: Partial<OverdueWork> = {}): OverdueWork => ({
  id: "REFERRAL_UNACCEPTED:r-1",
  caseId: "r-1",
  label: "ยังไม่มีผู้รับเคส",
  studentName: "นักศึกษา ตัวอย่าง",
  studentCode: "681100001-1",
  ownerName: null,
  careLevel: null,
  days: 4,
  ...overrides,
});

test("OverdueWorkRow hides the owner line when there is no owner", () => {
  assert.equal(formatOverdueOwnerText(null), null);
  assert.equal(formatOverdueOwnerText("   "), null);

  const html = renderToStaticMarkup(
    jsx(OverdueWorkRow, {
      item: makeItem({ ownerName: null }),
      onOpenCase: () => {},
      onFindStudent: () => {},
    })
  );

  assert.match(html, /ยังไม่มีผู้รับเคส/);
  assert.doesNotMatch(html, /ยังไม่มีผู้ดูแล/);
  assert.doesNotMatch(html, /ผู้ดูแล:/);
});

test("OverdueWorkRow shows the owner line when an owner exists", () => {
  assert.equal(formatOverdueOwnerText("อ.สมชาย"), "ผู้ดูแล: อ.สมชาย");

  const html = renderToStaticMarkup(
    jsx(OverdueWorkRow, {
      item: makeItem({ label: "ถึงรอบติดตามแล้ว", ownerName: "อ.สมชาย" }),
      onOpenCase: () => {},
      onFindStudent: () => {},
    })
  );

  assert.match(html, /ผู้ดูแล: อ\.สมชาย/);
});
