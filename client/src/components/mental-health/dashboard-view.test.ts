import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import type { MentalHealthCase, MentalHealthEmergencyCase, MentalHealthReferral } from "./types";

Object.assign(globalThis, { React });
// เทสต์นี้ตรวจเฉพาะ HTML จึงไม่ต้องอ่านไฟล์สไตล์
require.extensions[".css"] = (module) => { module.exports = {}; };

const render = async (emergencyCases: MentalHealthEmergencyCase[], pendingReferrals: MentalHealthReferral[] = [], dueFollowUps: MentalHealthCase[] = [], more: Record<string, unknown> = {}) => renderToStaticMarkup(jsx((await import("./dashboard-view")).DashboardView, {
  unattendedCaseCount: 0,
  hospitalFollowUps: [],
  dueFollowUps,
  pendingReferrals,
  weekAppointments: [],
  awaitingAppointments: [],
  emergencyCases,
  alerts: [],
  crisisSignals: [],
  urgentScreenings: [],
  onRecordCrisisContact: () => {},
  onRecordScreeningContact: () => {},
  onOpenScreeningCase: () => {},
  onNoticesRead: () => {},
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
  ...more,
}));

test("ผลแบบประเมินที่เสี่ยงต่อชีวิตอยู่ในต้องช่วยด่วน เปิดเคสซ้ำไม่ได้เมื่อมีเคสแล้ว", async () => {
  const item = (name: string, hasOpenCase: boolean) => ({
    responseId: name, createdAt: "2027-01-01", hasOpenCase, caseOwnerName: null,
    student: { id: name, name, studentId: "681100001-1", year: "2", phone: "0810000001", guardianPhone: null, email: "a@example.test" },
  });
  const html = await render([], [], [], { urgentScreenings: [item("นักศึกษา ใหม่", false), item("นักศึกษา มีเคส", true)] });
  assert.match(html, /tel:0810000001/);
  assert.equal(html.match(/>บันทึกการติดต่อ</g)?.length, 2);
  assert.equal(html.match(/>เปิดเคส</g)?.length, 1);
  assert.match(html, /มีเคสอยู่ในคิวรอรับ/);
});

test("แจ้งเพื่อทราบรวมเป็นกล่องเดียว ผลเสี่ยงสูงของเคสที่ดูแลยังเห็นชื่อ", async () => {
  const alert = (id: string, type: string) => ({ id, type, priority: "MEDIUM", title: `หัวข้อ ${id}`, message: "", status: "OPEN", createdAt: "2027-01-01T00:00:00Z", studentName: "นักศึกษา ก" });
  const html = await render([], [], [], { alerts: [alert("a", "ADVISOR_FOLLOW_UP"), alert("b", "ADVISOR_FOLLOW_UP"), alert("c", "HIGH_RISK_SCREENING")] });
  assert.match(html, /แจ้งเพื่อทราบ <!-- -->2|แจ้งเพื่อทราบ 2/);
  assert.equal(html.match(/>รับทราบ</g)?.length, 1);
  assert.match(html, /รับทราบผลของ นักศึกษา ก/);
});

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
