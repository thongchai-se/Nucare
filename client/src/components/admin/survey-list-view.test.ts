import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import type { Survey } from "@/types/survey";
import { SurveyListView } from "./survey-list-view";

Object.assign(globalThis, { React });

const makeSurvey = (overrides: Partial<Survey> & Pick<Survey, "id" | "title">): Survey => ({
  description: "คำอธิบายแบบสอบถาม",
  status: "PUBLISHED",
  isActive: true,
  startsAt: null,
  endsAt: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-10T00:00:00.000Z",
  questionCount: 28,
  responseCount: 12,
  questions: [],
  waves: [],
  ...overrides,
});

test("SurveyListView บอกสถานะจากรอบที่เปิด และมีปุ่มหลักตามสถานะ", () => {
  const withOpenRound = makeSurvey({
    id: "s-open",
    title: "GHQ-28 ต้นเทอม",
    waves: [
      {
        id: "w-1",
        label: "รอบต้นภาค 1/2569",
        status: "OPEN",
        opensAt: "2026-12-01T00:00:00.000Z",
        closesAt: "2026-12-30T16:59:00.000Z",
        termKey: "1/2569",
      },
    ],
  });
  const withoutOpenRound = makeSurvey({
    id: "s-idle",
    title: "แบบสำรวจความเครียด",
    isActive: true,
    waves: [],
  });
  const followUp = makeSurvey({ id: "s-9q", title: "9Q", instrumentCode: "Q9", isActive: false, responseCount: 0 });
  const all = [withOpenRound, withoutOpenRound, followUp];

  const html = renderToStaticMarkup(
    jsx(SurveyListView, {
      activeSurveys: all,
      archivedSurveys: [],
      displaySurveys: all,
      loadingData: false,
      viewMode: "active",
      restoringId: null,
      duplicatingId: null,
      formatThaiDateTime: (value: string | null) =>
        value?.startsWith("2026-12-30") ? "30 ธ.ค. 2569 23:59" : "10 ธ.ค. 2569 09:00",
      handleCreateNew: () => {},
      handleSelectSurvey: () => {},
      handleToggleSurveyActive: () => {},
      handleRequestDeleteSurvey: () => {},
      handleRestoreSurvey: () => {},
      handleDuplicateSurvey: () => {},
      handleRequestCreateWave: () => {},
      handleManageWaves: () => {},
      handleViewResults: () => {},
      setViewMode: () => {},
      linkedSurveyIds: new Set(["s-9q"]),
    })
  );

  assert.match(html, /เปิดรับคำตอบ/);
  assert.match(html, /รอบต้นภาค 1\/2569/);
  assert.match(html, /ปิดรับ 30 ธ\.ค\. 2569 23:59/);
  assert.match(html, /ดู\/ปิดรอบ/);
  // สถานะมาจากรอบเท่านั้น แม้แบบจะถูกตั้งเปิดค้างไว้โดยไม่มีรอบ
  assert.match(html, /ยังไม่เปิดรับคำตอบ/);
  assert.match(html, /ส่งให้อัตโนมัติตามผลประเมิน/);
  // ดูผลได้เฉพาะแบบที่มีคำตอบแล้ว
  // ตารางมาตรฐานมีทั้งแบบจอกว้างและแบบมือถือ จึงนับเป็นสองเท่า
  assert.equal(html.match(/ดูผล</g)?.length, 4);
  assert.doesNotMatch(html, /เก็บถาวร/);
});

test("SurveyListView แยกรายการเก็บถาวร มีแต่ปุ่มดึงกลับ", () => {
  const archived = makeSurvey({ id: "s-old", title: "แบบเดิม", status: "ARCHIVED", isActive: false, responseCount: 0 });
  const noop = () => {};

  const html = renderToStaticMarkup(
    jsx(SurveyListView, {
      activeSurveys: [],
      archivedSurveys: [archived],
      displaySurveys: [archived],
      loadingData: false,
      viewMode: "archived",
      restoringId: null,
      duplicatingId: null,
      formatThaiDateTime: () => "",
      handleCreateNew: noop,
      handleSelectSurvey: noop,
      handleToggleSurveyActive: noop,
      handleRequestDeleteSurvey: noop,
      handleRestoreSurvey: noop,
      handleDuplicateSurvey: noop,
      handleRequestCreateWave: noop,
      handleManageWaves: noop,
      handleViewResults: noop,
      setViewMode: noop,
      linkedSurveyIds: new Set<string>(),
    })
  );

  assert.match(html, /ดึงกลับ/);
  assert.match(html, /เก็บถาวร \(1\)/);
  assert.doesNotMatch(html, /เพิ่มแบบสอบถาม|เปิดรอบ/);
});
