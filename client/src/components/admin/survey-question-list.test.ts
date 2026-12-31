import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import type { SurveyQuestionForm } from "./survey-question-list";

Object.assign(globalThis, { React });
require.extensions[".css"] = (module) => { module.exports = {}; };

const noop = () => {};

const choice = (clientId: string, prompt: string): SurveyQuestionForm => ({
  clientId,
  prompt,
  type: "SINGLE_CHOICE",
  description: null,
  isRequired: true,
  retainAnswer: false,
  options: [{ label: "ไม่เลย", value: "a", score: 3 }, { label: "บ่อย", value: "b", score: 5 }],
  minValue: null,
  maxValue: null,
});

const render = async (usesGhqScoring: boolean) => renderToStaticMarkup(
  jsx((await import("./survey-question-list")).SurveyQuestionList, {
    questions: [choice("q1", "ข้อแรก"), choice("q2", "ข้อสอง")],
    activeClientId: "q2",
    usesGhqScoring,
    focusQuestion: noop, changeQuestionType: noop, addQuestion: noop, removeQuestion: noop, moveQuestion: noop,
    updateQuestion: noop, updateQuestionOption: noop, addQuestionOption: noop, removeQuestionOption: noop,
  })
);

test("SurveyQuestionList เปิดแก้เฉพาะข้อที่เลือก ข้ออื่นพับเป็นแถว", async () => {
  const html = await render(false);
  assert.equal(html.match(/<textarea/g)?.length, 1);
  assert.match(html, /aria-expanded="false"[^>]*>.*ข้อแรก/);
  assert.match(html, /ข้อ 2<\/h3>/);
  assert.match(html, /คำตอบข้อนี้จะไม่ถูกบันทึก/);
  assert.match(html, /value="3"/);
});

test("SurveyQuestionList ล็อกคะแนนตัวเลือกตามเกณฑ์ GHQ", async () => {
  const html = await render(true);
  assert.match(html, /aria-label="คะแนนตัวเลือก 1"[^>]*readonly=""[^>]*value="0"/);
  assert.match(html, /aria-label="คะแนนตัวเลือก 2"[^>]*readonly=""[^>]*value="1"/);
  assert.doesNotMatch(html, /value="5"/);
});
