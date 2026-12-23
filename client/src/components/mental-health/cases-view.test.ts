import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import type { MentalHealthCase } from "./types";

Object.assign(globalThis, { React });
// เทสต์นี้ตรวจเฉพาะ HTML จึงไม่ต้องอ่านไฟล์สไตล์
require.extensions[".css"] = (module) => { module.exports = {}; };

const caseItem = (name: string, isUrgent: boolean) => ({
  referralId: name, studentId: name, name, maskedStudentId: "681100001-1", year: "2", riskLevel: "none",
  advisorName: "อาจารย์ ตัวอย่าง", reason: "นอนไม่หลับ", isUrgent, status: "PENDING",
  createdAt: "2026-12-23T01:00:00.000Z", careSessionCount: 0, recentCareSessions: [],
}) as unknown as MentalHealthCase;

test("รายชื่อคิวติดป้ายด่วนให้เห็นก่อนเปิดรายละเอียด", async () => {
  const { CasesView } = await import("./cases-view");
  const html = renderToStaticMarkup(jsx(CasesView, {
    mode: "queue",
    searchQuery: "",
    setSearchQuery: () => {},
    filteredActiveCases: [caseItem("นักศึกษา ก", false), caseItem("นักศึกษา ข", true)],
    getRiskClasses: () => ({ label: "ยังไม่ประเมิน", badge: "" }) as never,
    getCaseStatusLabel: () => "รอรับเคส",
    formatThaiDate: (value: string) => value,
    formatQueueWait: () => "รอ 1 ชั่วโมง",
    openCareModal: () => {},
    openAppointmentModal: () => {},
    onUpdateAppointmentStatus: () => {},
    scheduledAppointmentsByReferral: new Map(),
    awaitingAppointmentsByReferral: new Map(),
    today: "2026-12-23",
    updatingAppointment: false,
    onAcceptCase: () => {},
    onCloseCase: () => {},
  }));
  const [list, detail] = html.split('aria-label="รายละเอียดเคส"');
  assert.deepEqual(list.match(/นักศึกษา [กข]|>ด่วน</g), ["นักศึกษา ก", "นักศึกษา ข", ">ด่วน<"]);
  assert.doesNotMatch(detail, />ด่วน</);
});
