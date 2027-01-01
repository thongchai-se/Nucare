import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import type { MentalHealthCase, MentalHealthEmergencyCase, MentalHealthReferral } from "./types";

Object.assign(globalThis, { React });
// เทสต์นี้ตรวจเฉพาะ HTML จึงไม่ต้องอ่านไฟล์สไตล์
require.extensions[".css"] = (module) => { module.exports = {}; };

const render = async (emergencyCases: MentalHealthEmergencyCase[], pendingReferrals: MentalHealthReferral[] = [], dueFollowUps: MentalHealthCase[] = []) => renderToStaticMarkup(jsx((await import("./dashboard-view")).DashboardView, {
  unattendedCaseCount: 0,
  hospitalFollowUps: [],
  dueFollowUps,
  pendingReferrals,
  weekAppointments: [],
  awaitingAppointments: [],
  emergencyCases,
  alerts: [],
  crisisSignals: [],
  onRecordCrisisContact: () => {},
  onRecordHospital: () => {},
  today: "2026-12-23",
  updatingAppointment: false,
  navigateTo: () => {},
  getAppointmentReferralId: () => undefined,
  handleAcknowledgeAlert: () => {},
  onAcceptEmergency: () => {},
  onOpenEmergency: () => {},
  onUpdateAppointmentStatus: () => {},
  formatThaiDate: (value: string) => value,
  formatThaiDateTime: (value: string) => value,
  getRiskClasses: () => ({}) as never,
}));

test("ไม่มีงานค้างก็บอกชัด และไม่เปิดกลุ่มใด", async () => {
  const html = await render([]);
  assert.match(html, /ไม่มีงานค้าง/);
  assert.doesNotMatch(html, /role="tabpanel"/);
});

test("เรื่องด่วนเดิมที่ยังไม่ปิดยังแสดงและรับเรื่องได้", async () => {
  const html = await render([{
    id: "e-1", status: "OPEN", openedAt: "2026-12-01T03:00:00.000Z", detailRestricted: true, summary: null,
    student: { id: "s-1", name: "นักศึกษา ตัวอย่าง", studentId: "681100001-1", year: 2 },
  } as unknown as MentalHealthEmergencyCase]);
  assert.match(html, /aria-selected="true"[^>]*id="mh-tab-urgent"|id="mh-tab-urgent" aria-selected="true"/);
  assert.match(html, /รับเรื่อง/);
});

test("เรื่องด่วนที่คุณกำลังดูแลขึ้นก่อนเรื่องที่รอผู้รับ และปิดเรื่องได้จากแถว", async () => {
  const emergency = (name: string, mine: boolean) => ({
    id: name, status: mine ? "IN_PROGRESS" : "OPEN", openedAt: "2026-12-01T03:00:00.000Z", detailRestricted: !mine, summary: mine ? "ขอคุยด่วน" : null,
    contact: mine ? { phone: "0810000001", guardianPhone: null, email: "a@example.test" } : null,
    student: { id: name, name, studentId: "681100001-1", year: "2" },
  }) as MentalHealthEmergencyCase;
  const html = await render([emergency("นักศึกษา รอ", false), emergency("นักศึกษา ดูแล", true)]);
  assert.ok(html.indexOf("นักศึกษา ดูแล") < html.indexOf("นักศึกษา รอ"));
  assert.match(html, /ช่วยเหลือแล้ว ปิดเรื่อง/);
  assert.match(html, /tel:0810000001/);
});

test("คิวรอรับเคสบนหน้าหลักติดป้ายด่วนเฉพาะเคสด่วน", async () => {
  const referral = (name: string, isUrgent: boolean) => ({
    id: name, reason: "นอนไม่หลับ", isUrgent, advisorName: "อาจารย์ ตัวอย่าง",
    student: { id: name, studentId: "681100001-1", name, year: "2", riskLevel: "none" },
  }) as unknown as MentalHealthReferral;
  const html = await render([], [referral("นักศึกษา ก", true), referral("นักศึกษา ข", false)]);
  assert.deepEqual(html.match(/นักศึกษา [กข]|>ด่วน</g), ["นักศึกษา ก", ">ด่วน<", "นักศึกษา ข"]);
});

test("เปิดกลุ่มที่ควรทำก่อนให้เอง และบอกชื่อคนที่ถึงกำหนดติดตาม", async () => {
  const due = { referralId: "r-1", name: "นักศึกษา ค", maskedStudentId: "681100009-9", year: "3", followUpDueAt: "2020-01-01T00:00:00Z" } as unknown as MentalHealthCase;
  const html = await render([], [{ id: "q", isUrgent: false, reason: "x", student: { name: "นักศึกษา ง" } } as unknown as MentalHealthReferral], [due]);
  assert.match(html, /นักศึกษา ค/);
  assert.match(html, /เลยกำหนดติดตาม/);
  assert.doesNotMatch(html, /นักศึกษา ง/);
});
