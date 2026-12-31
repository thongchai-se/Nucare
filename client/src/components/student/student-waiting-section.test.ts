import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import type { StudentSurveyItem } from "@/lib/student-survey";
import { UI_STATUS_ACTIVE } from "@/lib/ui-classes";
import { StudentWaitingSection } from "./student-waiting-section";

Object.assign(globalThis, { React });

type Props = Parameters<typeof StudentWaitingSection>[0];
const render = (props: Partial<Props> = {}) => renderToStaticMarkup(jsx(StudentWaitingSection, {
  surveys: [], request: null, needsPhone: false, loading: false, ...props,
}));
const survey = (id: string) => ({ id, title: `แบบประเมิน ${id}`, waveId: `wave-${id}` }) as unknown as StudentSurveyItem;
const primaryButtons = (html: string) => html.match(/bg-\[#0057A8\] px-5/g)?.length ?? 0;

test("แบบประเมิน คำขอ และเบอร์ติดต่ออยู่ในรายการเดียวตามลำดับ", () => {
  const html = render({
    surveys: [survey("a")],
    needsPhone: true,
    request: {
      kind: "advisor",
      recipientName: "อ.ดร. สุภาวดี",
      summaryText: "ส่งคำขอถึง อ.ดร. สุภาวดี แล้ว",
      statusLabel: "อาจารย์รับคำขอแล้ว",
      badgeClassName: UI_STATUS_ACTIVE,
    },
  });
  const order = ["/student/assessment/take/wave-a", "/student/advisor", "/student/profile"].map((href) => html.indexOf(`href="${href}"`));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2]);
  assert.match(html, /อาจารย์รับคำขอแล้ว/);
  assert.equal(primaryButtons(html), 1);
});

test("หลายแบบประเมินมีปุ่มทึบเดียว และเปิดดูส่วนที่เหลือได้", () => {
  const html = render({ surveys: ["a", "b", "c", "d"].map(survey) });
  assert.equal(primaryButtons(html), 1);
  assert.doesNotMatch(html, /wave-d/);
  assert.match(html, /ดูแบบประเมินทั้งหมด 4 รายการ/);
});

test("บอกว่าไม่มีเรื่องค้างเฉพาะเมื่อโหลดครบและไม่มีข้อผิดพลาด", () => {
  const empty = /ตอนนี้ไม่มีเรื่องที่รออยู่/;
  assert.match(render(), empty);
  assert.doesNotMatch(render({ loading: true }), empty);
  assert.doesNotMatch(render({ error: "โหลดไม่สำเร็จ" }), empty);
  assert.doesNotMatch(render({ needsPhone: true }), empty);
});
