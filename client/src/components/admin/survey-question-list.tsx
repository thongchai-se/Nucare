"use client";

import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from "lucide-react";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";
import type { SurveyQuestion, SurveyQuestionOption, SurveyQuestionType } from "@/types/survey";

export type SurveyQuestionForm = Omit<SurveyQuestion, "id" | "order"> & {
  clientId: string;
  id?: string;
  order?: number;
};

export type SurveyQuestionActions = {
  focusQuestion: (clientId: string) => void;
  changeQuestionType: (clientId: string, type: SurveyQuestionType) => void;
  addQuestion: (type?: SurveyQuestionType, afterClientId?: string) => void;
  removeQuestion: (clientId: string) => void;
  moveQuestion: (clientId: string, direction: -1 | 1) => void;
  updateQuestion: (clientId: string, nextQuestion: Partial<SurveyQuestionForm>) => void;
  updateQuestionOption: (questionClientId: string, optionIndex: number, nextOption: Partial<SurveyQuestionOption>) => void;
  addQuestionOption: (questionClientId: string) => void;
  removeQuestionOption: (questionClientId: string, optionIndex: number) => void;
};

const questionTypeLabels: Record<SurveyQuestionType, string> = {
  TEXT: "คำตอบสั้น",
  TEXTAREA: "คำตอบยาว",
  SINGLE_CHOICE: "เลือกได้ข้อเดียว",
  MULTIPLE_CHOICE: "เลือกได้หลายข้อ",
  SCALE: "คะแนน/ระดับ",
  NUMBER: "ตัวเลข",
  DATE: "วันที่",
};

const FIELD = "mt-1.5 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 read-only:bg-slate-50";
const LABEL = "block min-w-0 text-sm font-semibold text-slate-700";
const ICON_BUTTON = "inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40";
const CHECK = "inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-semibold text-slate-700";

const numberOrNull = (value: string): number | null => (value === "" ? null : Number(value));

/** รายการคำถามคอลัมน์เดียว เปิดแก้ทีละข้อในตำแหน่งของมันเอง */
export function SurveyQuestionList({
  questions, activeClientId, usesGhqScoring,
  focusQuestion, changeQuestionType, addQuestion, removeQuestion, moveQuestion,
  updateQuestion, updateQuestionOption, addQuestionOption, removeQuestionOption,
}: SurveyQuestionActions & {
  questions: SurveyQuestionForm[];
  activeClientId: string | null;
  usesGhqScoring: boolean;
}) {
  // โฟกัสช่องคำถามเฉพาะตอนผู้ใช้กดเลือกหรือเพิ่มข้อเอง ไม่แย่งโฟกัสตอนเปิดหน้าต่าง
  const focusPrompt = useRef(false);
  const promptRef = (element: HTMLTextAreaElement | null) => {
    if (!element || !focusPrompt.current) return;
    focusPrompt.current = false;
    element.focus({ preventScroll: true });
  };
  const add = (after?: SurveyQuestionForm) => {
    focusPrompt.current = true;
    addQuestion(after?.type, after?.clientId);
  };

  return (
    <div className="space-y-3">
      <ol aria-label="คำถาม" className="space-y-3">
        {questions.map((question, index) => {
          const number = index + 1;
          const choice = question.type === "SINGLE_CHOICE" || question.type === "MULTIPLE_CHOICE";

          if (question.clientId !== activeClientId) {
            return (
              <li key={question.clientId}>
                <button type="button" aria-expanded={false}
                  onClick={() => { focusPrompt.current = true; focusQuestion(question.clientId); }}
                  className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700">
                  <span className="w-7 shrink-0 text-sm font-semibold tabular-nums text-slate-600">{number}.</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">
                      {question.prompt.trim() || "ยังไม่ได้ใส่คำถาม"}
                    </span>
                    <span className="block text-xs text-slate-600">
                      {questionTypeLabels[question.type]}{question.isRequired ? "" : " · ไม่บังคับตอบ"}
                    </span>
                  </span>
                  <ChevronDown className="size-4 shrink-0 text-slate-600" aria-hidden />
                </button>
              </li>
            );
          }

          return (
            <li key={question.clientId} id={`survey-question-${question.clientId}`}
              className="scroll-my-4 space-y-4 rounded-xl border-2 border-blue-500 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="shrink-0 text-base font-bold text-slate-900">ข้อ {number}</h3>
                <select aria-label="ชนิดคำตอบ" value={question.type} className={`${FIELD} !mt-0 max-w-56`}
                  onChange={(event) => changeQuestionType(question.clientId, event.target.value as SurveyQuestionType)}>
                  {Object.entries(questionTypeLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
                </select>
              </div>

              <label className={LABEL}>
                คำถาม
                <textarea ref={promptRef} rows={2} maxLength={800} value={question.prompt}
                  onChange={(event) => updateQuestion(question.clientId, { prompt: event.target.value })}
                  placeholder="พิมพ์คำถาม" className={`${FIELD} resize-y text-base leading-7`} />
              </label>

              {choice ? (
                <fieldset className="space-y-2">
                  <legend className="mb-2 text-sm font-semibold text-slate-700">ตัวเลือกและคะแนน</legend>
                  {question.options.map((option, optionIndex) => (
                    <div key={`${question.clientId}-${optionIndex}`} className="grid grid-cols-[minmax(0,1fr)_4.5rem_2.75rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_2.75rem]">
                      <input type="text" aria-label={`ตัวเลือก ${optionIndex + 1}`} value={option.label} className={`${FIELD} !mt-0`}
                        onChange={(event) => updateQuestionOption(question.clientId, optionIndex, { label: event.target.value })} />
                      <input type="number" aria-label={`คะแนนตัวเลือก ${optionIndex + 1}`} min={-100000} max={100000} step={1}
                        readOnly={usesGhqScoring} value={usesGhqScoring ? optionIndex : option.score ?? ""} className={`${FIELD} !mt-0`}
                        onChange={(event) => updateQuestionOption(question.clientId, optionIndex, { score: numberOrNull(event.target.value) })} />
                      <button type="button" className={ICON_BUTTON} aria-label={`ลบตัวเลือก ${optionIndex + 1}`}
                        disabled={question.options.length <= 2} onClick={() => removeQuestionOption(question.clientId, optionIndex)}>
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    </div>
                  ))}
                  <button type="button" className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11`} onClick={() => addQuestionOption(question.clientId)}>
                    <Plus className="size-4" aria-hidden /> เพิ่มตัวเลือก
                  </button>
                </fieldset>
              ) : null}

              {question.type === "SCALE" || question.type === "NUMBER" ? (
                <div className="grid grid-cols-2 gap-3">
                  <label className={LABEL}>
                    ค่าต่ำสุด
                    <input type="number" value={question.minValue ?? ""} className={FIELD}
                      onChange={(event) => updateQuestion(question.clientId, { minValue: numberOrNull(event.target.value) })} />
                  </label>
                  <label className={LABEL}>
                    ค่าสูงสุด
                    <input type="number" value={question.maxValue ?? ""} className={FIELD}
                      onChange={(event) => updateQuestion(question.clientId, { maxValue: numberOrNull(event.target.value) })} />
                  </label>
                </div>
              ) : null}

              <QuestionExtras key={question.clientId} question={question} showPoints={!usesGhqScoring && !choice} updateQuestion={updateQuestion} />

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
                <div className="flex flex-wrap gap-x-5">
                  <label className={CHECK}>
                    <AnimatedCheckbox checked={question.isRequired}
                      onChange={(event) => updateQuestion(question.clientId, { isRequired: event.target.checked })} />
                    จำเป็นต้องตอบ
                  </label>
                  <label className={CHECK}>
                    <AnimatedCheckbox checked={question.retainAnswer ?? false}
                      onChange={(event) => updateQuestion(question.clientId, { retainAnswer: event.target.checked })} />
                    เก็บคำตอบข้อนี้
                  </label>
                </div>
                <div className="flex gap-2">
                  <button type="button" className={ICON_BUTTON} aria-label="เลื่อนข้อนี้ขึ้น" title="เลื่อนขึ้น"
                    disabled={index === 0} onClick={() => moveQuestion(question.clientId, -1)}>
                    <ArrowUp className="size-4" aria-hidden />
                  </button>
                  <button type="button" className={ICON_BUTTON} aria-label="เลื่อนข้อนี้ลง" title="เลื่อนลง"
                    disabled={index === questions.length - 1} onClick={() => moveQuestion(question.clientId, 1)}>
                    <ArrowDown className="size-4" aria-hidden />
                  </button>
                  <button type="button" className={ICON_BUTTON} aria-label="เพิ่มคำถามต่อจากข้อนี้" title="เพิ่มข้อถัดไป"
                    onClick={() => add(question)}>
                    <Plus className="size-4" aria-hidden />
                  </button>
                  <button type="button" className={`${ICON_BUTTON} border-red-200 text-red-600 hover:bg-red-50`} aria-label="ลบคำถามข้อนี้" title="ลบคำถาม"
                    disabled={questions.length <= 1} onClick={() => removeQuestion(question.clientId)}>
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </div>
              </div>
              {question.retainAnswer ? null : (
                <p className="text-sm text-slate-700">คำตอบข้อนี้จะไม่ถูกบันทึก เหลือเฉพาะคะแนน และเปิดดูย้อนหลังไม่ได้</p>
              )}
            </li>
          );
        })}
      </ol>

      <button type="button" className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11 w-full justify-center`}
        onClick={() => add(questions.at(-1))}>
        <Plus className="size-4" aria-hidden /> เพิ่มคำถาม
      </button>
    </div>
  );
}

/** ช่องที่ใช้ไม่บ่อยพับไว้ เปิดให้เองเมื่อมีค่าอยู่แล้ว */
function QuestionExtras({ question, showPoints, updateQuestion }: {
  question: SurveyQuestionForm;
  showPoints: boolean;
  updateQuestion: SurveyQuestionActions["updateQuestion"];
}) {
  const [open, setOpen] = useState(() => Boolean(question.description || question.pointsWhenAnswered != null));
  const numericAnswer = question.type === "SCALE" || (question.type === "NUMBER" && (question.maxValue ?? 0) > 0);

  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="group">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-800 [&::-webkit-details-marker]:hidden">
        <ChevronDown className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
        {showPoints ? "คำอธิบายและคะแนน" : "คำอธิบายใต้คำถาม"}
      </summary>
      <div className="space-y-3 pt-1">
        <label className={LABEL}>
          คำอธิบายใต้คำถาม
          <input type="text" maxLength={1200} value={question.description || ""} placeholder="เว้นว่างได้" className={FIELD}
            onChange={(event) => updateQuestion(question.clientId, { description: event.target.value })} />
        </label>
        {showPoints ? (
          <label className={`${LABEL} max-w-xs`}>
            คะแนนคงที่เมื่อตอบ
            <input type="number" min={-100000} max={100000} step={1} value={question.pointsWhenAnswered ?? ""} className={FIELD}
              onChange={(event) => updateQuestion(question.clientId, { pointsWhenAnswered: numberOrNull(event.target.value) })} />
            <span className="mt-1 block text-xs font-normal text-slate-600">
              {numericAnswer ? "เว้นว่างเพื่อใช้ตัวเลขที่ตอบเป็นคะแนน" : "เว้นว่างหากข้อนี้ไม่มีคะแนน"}
            </span>
          </label>
        ) : null}
      </div>
    </details>
  );
}
