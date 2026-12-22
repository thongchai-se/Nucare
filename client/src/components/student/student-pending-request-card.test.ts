import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { UI_STATUS_ACTIVE } from "@/lib/ui-classes";
import { StudentPendingRequestCard } from "./student-pending-request-card";

Object.assign(globalThis, { React });

test("StudentPendingRequestCard renders nothing when there is no unconfirmed active request", () => {
  assert.equal(renderToStaticMarkup(jsx(StudentPendingRequestCard, { request: null })), "");
});

test("StudentPendingRequestCard renders recipient summary, status badge, and link to /student/advisor", () => {
  const html = renderToStaticMarkup(
    jsx(StudentPendingRequestCard, {
      request: {
        kind: "advisor",
        recipientName: "อ.ดร. สุภาวดี",
        summaryText: "ส่งคำขอถึง อ.ดร. สุภาวดี แล้ว",
        statusLabel: "อาจารย์รับคำขอแล้ว",
        badgeClassName: UI_STATUS_ACTIVE,
      },
    })
  );

  assert.match(html, /href="\/student\/advisor"/);
  assert.match(html, /ส่งคำขอถึง อ\.ดร\. สุภาวดี แล้ว/);
  assert.match(html, /อาจารย์รับคำขอแล้ว/);
});
