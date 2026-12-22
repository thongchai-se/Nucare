"use client";

import { InlineLoader } from "@/components/ui/page-loader";
import { useId } from "react";
import { AlertCircle } from "lucide-react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { UI_DIALOG_CANCEL } from "@/lib/ui-classes";
import type { SurveyAdminPreview } from "@/types/survey";

type SurveyPreviewModalProps = {
  open: boolean;
  loading: boolean;
  error: string;
  preview: SurveyAdminPreview | null;
  onClose: () => void;
};

type PreviewQuestion = SurveyAdminPreview["questions"][number];

const MAX_SCALE_BUTTONS = 11;

/** แสดงตัวควบคุมคำตอบแบบอ่านอย่างเดียวตามชนิดคำถาม เหมือนที่นักศึกษาจะเห็น (กดตอบไม่ได้) */
function PreviewAnswerField({ question }: { question: PreviewQuestion }) {
  const fieldClass =
    "w-full min-w-0 cursor-not-allowed rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-400";

  switch (question.type) {
    case "TEXT":
      return <input type="text" disabled placeholder="พิมพ์คำตอบ" className={fieldClass} aria-label="ช่องคำตอบ" />;
    case "TEXTAREA":
      return <textarea disabled rows={3} placeholder="พิมพ์คำตอบ" className={fieldClass} aria-label="ช่องคำตอบ" />;
    case "NUMBER":
      return <input type="number" disabled placeholder="ตัวเลข" className={fieldClass} aria-label="ช่องคำตอบ" />;
    case "DATE":
      return <input type="date" disabled className={fieldClass} aria-label="ช่องคำตอบ" />;
    case "SINGLE_CHOICE":
    case "MULTIPLE_CHOICE": {
      return (
        <ul className="space-y-2">
          {question.options.map((option) => (
            <li key={option.value}>
              <label className="flex cursor-not-allowed items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700">
                {question.type === "MULTIPLE_CHOICE" ? <AnimatedCheckbox disabled />
                  : <input type="radio" disabled className="size-4 shrink-0 border-slate-300" />}
                <span className="min-w-0 [overflow-wrap:anywhere]">{option.label}</span>
              </label>
            </li>
          ))}
        </ul>
      );
    }
    case "SCALE": {
      const min = question.minValue ?? 1;
      const max = question.maxValue ?? 5;
      const count = max - min + 1;
      if (count < 2 || count > MAX_SCALE_BUTTONS) {
        return (
          <div className="flex items-center gap-3 text-xs font-semibold text-slate-500">
            <span>{min}</span>
            <input type="range" disabled min={min} max={max} className="min-w-0 flex-1" aria-label="ระดับคะแนน" />
            <span>{max}</span>
          </div>
        );
      }
      return (
        <div className="flex flex-wrap gap-2" aria-label="ระดับคะแนน">
          {Array.from({ length: count }, (_, index) => min + index).map((value) => (
            <span
              key={value}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-400"
            >
              {value}
            </span>
          ))}
        </div>
      );
    }
    default:
      return null;
  }
}

/**
 * Modal พรีวิวแบบสอบถามมุมมองนักศึกษา (อ่านอย่างเดียว ไม่บันทึกคำตอบ);
 * ปิดได้จากปุ่ม X, ปุ่มปิดด้านล่าง หรือกด Escape
 */
export function SurveyPreviewModal({ open, loading, error, preview, onClose }: SurveyPreviewModalProps) {
  const titleId = useId();

  if (!open) {
    return null;
  }

  const orderedQuestions = preview ? [...preview.questions].sort((a, b) => a.order - b.order) : [];

  return (
    <AppDialogShell labelledBy={titleId} panelClassName="max-w-2xl" onEscape={onClose}>
      <AppDialogHeader titleId={titleId} title="พรีวิวแบบสอบถามมุมมองนักศึกษา" subtitle={preview?.title}
        onClose={onClose} closeLabel="ปิดพรีวิว" />

        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50 p-5">
          {loading ? (
            <InlineLoader variant="form" label="กำลังโหลดพรีวิวแบบสอบถาม" />
          ) : error ? (
            <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
              <p className="min-w-0 text-sm font-semibold text-red-700 [overflow-wrap:anywhere]">{error}</p>
            </div>
          ) : preview ? (
            <div className="space-y-4">
              {preview.description ? (
                <p className="whitespace-pre-line rounded-xl border border-slate-200 bg-white p-4 text-sm leading-6 text-slate-600 [overflow-wrap:anywhere]">
                  {preview.description}
                </p>
              ) : null}
              {orderedQuestions.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
                  ยังไม่มีคำถามที่บันทึกไว้
                </p>
              ) : (
                orderedQuestions.map((question, index) => (
                  <section key={question.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="text-sm font-bold leading-6 text-slate-900 [overflow-wrap:anywhere]">
                      {index + 1}. {question.prompt}
                      {question.isRequired ? <span className="ml-1 text-red-500">*</span> : null}
                    </p>
                    {question.description ? (
                      <p className="mt-1 whitespace-pre-line text-xs leading-5 text-slate-600 [overflow-wrap:anywhere]">{question.description}</p>
                    ) : null}
                    <div className="mt-3">
                      <PreviewAnswerField question={question} />
                    </div>
                  </section>
                ))
              )}
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 justify-center border-t border-slate-100 p-4">
          <button
            type="button"
            onClick={onClose}
            className={UI_DIALOG_CANCEL}
          >
            ปิด
          </button>
        </div>
    </AppDialogShell>
  );
}
