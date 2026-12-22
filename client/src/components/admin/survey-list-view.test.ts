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

test("SurveyListView shows open round count, round badge/details, and view/close action", () => {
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
  const all = [withOpenRound, withoutOpenRound];

  const html = renderToStaticMarkup(
    jsx(SurveyListView, {
      surveys: all,
      activeSurveys: all,
      archivedSurveys: [],
      displaySurveys: all,
      editorOpen: false,
      loadingData: false,
      serverError: "",
      viewMode: "active",
      openMenuSurveyId: null,
      restoringId: null,
      togglingSurveyId: null,
      duplicatingId: null,
      statusLabels: { DRAFT: "ฉบับร่าง", PUBLISHED: "เผยแพร่", ARCHIVED: "เก็บถาวร" },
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
      setViewMode: () => {},
      setOpenMenuSurveyId: () => {},
      setServerError: () => {},
    })
  );

  assert.match(html, /มีรอบเปิดอยู่/);
  assert.doesNotMatch(html, /เปิดใช้งานอยู่/);
  assert.match(html, /เปิดรอบอยู่/);
  assert.match(html, /รอบต้นภาค 1\/2569/);
  assert.match(html, /ปิดรับ 30 ธ\.ค\. 2569 23:59/);
  assert.match(html, /ดู\/ปิดรอบ/);
  assert.match(html, /ยังไม่มีรอบที่เปิด/);
});
