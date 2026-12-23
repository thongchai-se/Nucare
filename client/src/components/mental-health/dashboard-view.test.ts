import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import type { MentalHealthEmergencyCase, MentalHealthReferral } from "./types";

Object.assign(globalThis, { React });
// เทสต์นี้ตรวจเฉพาะ HTML จึงไม่ต้องอ่านไฟล์สไตล์
require.extensions[".css"] = (module) => { module.exports = {}; };

const render = async (emergencyCases: MentalHealthEmergencyCase[], pendingReferrals: MentalHealthReferral[] = []) => renderToStaticMarkup(jsx((await import("./dashboard-view")).DashboardView, {
  unattendedCaseCount: 0,
  hospitalFollowUpCount: 0,
  pendingReferrals,
  activeCases: [],
  todayAppointments: [],
  awaitingAppointments: [],
  emergencyCases,
  alerts: [],
  crisisSignals: [],
  onOpenCrisisCase: () => {},
  today: "23 ธันวาคม 2569",
  updatingAppointment: false,
  navigateTo: () => {},
  getAppointmentReferralId: () => undefined,
  handleAcknowledgeAlert: () => {},
  onUpdateEmergencyCase: () => {},
  onUpdateAppointmentStatus: () => {},
  getCaseStatusLabel: () => "",
  formatThaiDateTime: (value: string) => value,
  getRiskClasses: () => ({}) as never,
}));

test("ไม่แสดงการ์ดขอความช่วยเหลือด่วนเมื่อไม่มีเรื่องค้าง เพราะระบบไม่รับเรื่องใหม่ทางนี้แล้ว", async () => {
  const html = await render([]);
  assert.doesNotMatch(html, /ขอความช่วยเหลือด่วน/);
  assert.match(html, /คิวรอรับเคส/);
});

test("เรื่องด่วนเดิมที่ยังไม่ปิดยังแสดงและรับเรื่องได้", async () => {
  const html = await render([{
    id: "e-1", status: "OPEN", openedAt: "2026-12-01T03:00:00.000Z", detailRestricted: true, summary: null,
    student: { id: "s-1", name: "นักศึกษา ตัวอย่าง", studentId: "681100001-1", year: 2 },
  } as unknown as MentalHealthEmergencyCase]);
  assert.match(html, /ขอความช่วยเหลือด่วน/);
  assert.match(html, /รับเรื่อง/);
});

test("คิวรอรับเคสบนหน้าหลักติดป้ายด่วนเฉพาะเคสด่วน", async () => {
  const referral = (name: string, isUrgent: boolean) => ({
    id: name, reason: "นอนไม่หลับ", isUrgent, advisorName: "อาจารย์ ตัวอย่าง",
    student: { id: name, studentId: "681100001-1", name, year: "2", riskLevel: "none" },
  }) as unknown as MentalHealthReferral;
  const html = await render([], [referral("นักศึกษา ก", true), referral("นักศึกษา ข", false)]);
  assert.deepEqual(html.match(/นักศึกษา [กข]|>ด่วน</g), ["นักศึกษา ก", ">ด่วน<", "นักศึกษา ข"]);
});
