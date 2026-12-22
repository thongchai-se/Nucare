import assert from "node:assert/strict";
import test from "node:test";
import type { StudentFacingSurvey } from "../types/survey";
import { clearSurveyDrafts, readSurveyDraft, saveSurveyDraft } from "./student-survey-draft";

const question = (id: string) => ({
  id, type: "TEXT" as const, prompt: id, order: 1, description: null, isRequired: true, options: [], minValue: null, maxValue: null,
});
const survey: StudentFacingSurvey = {
  id: "survey", title: "แบบประเมินสมมติ", waveId: "wave", waveLabel: "รอบสมมติ", closesAt: null, description: null,
  questions: [question("a"), question("b")],
};

/** ที่เก็บจำลองซึ่งเปิดเผยคีย์แบบเดียวกับ sessionStorage */
const createStorage = (): Storage => Object.create({
  getItem(this: Record<string, string>, key: string) { return Object.hasOwn(this, key) ? this[key] : null; },
  setItem(this: Record<string, string>, key: string, value: string) { this[key] = value; },
  removeItem(this: Record<string, string>, key: string) { delete this[key]; },
});

test("restores answers for the same student and round only", () => {
  const storage = createStorage();
  assert.equal(saveSurveyDraft(storage, "s1", survey, { a: "x", gone: "y" }, 1), true);
  assert.deepEqual(readSurveyDraft(storage, "s1", survey), { answers: { a: "x" }, index: 1 });
  assert.equal(readSurveyDraft(storage, "s2", survey), null);
  assert.equal(readSurveyDraft(storage, "s1", { ...survey, waveId: "next" }), null);
});

test("clears the draft when answers are empty and on logout", () => {
  const storage = createStorage();
  storage.setItem("other", "keep");
  saveSurveyDraft(storage, "s1", survey, { a: "x" }, 0);
  saveSurveyDraft(storage, "s1", survey, {}, 0);
  assert.equal(readSurveyDraft(storage, "s1", survey), null);
  saveSurveyDraft(storage, "s1", survey, { a: "x" }, 0);
  clearSurveyDrafts(storage);
  assert.deepEqual(Object.keys(storage), ["other"]);
});

test("ignores damaged drafts and blocked storage", () => {
  const storage = createStorage();
  storage.setItem("nucare:survey-draft:s1:wave", "{oops");
  assert.equal(readSurveyDraft(storage, "s1", survey), null);
  storage.setItem("nucare:survey-draft:s1:wave", JSON.stringify({ answers: { a: { bad: 1 } }, index: 99 }));
  assert.equal(readSurveyDraft(storage, "s1", survey), null);
  const blocked = { setItem() { throw new Error("blocked"); } } as unknown as Storage;
  assert.equal(saveSurveyDraft(blocked, "s1", survey, { a: "x" }, 0), false);
});
