"use client";

import { useEffect, useId, useState } from "react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import api from "@/lib/axios";
import type { SurveyRetainedAnswer } from "@/types/survey";

export function SurveyRetainedAnswersDialog({ endpoint, studentName, onClose }: {
  endpoint: string;
  studentName: string;
  onClose: () => void;
}) {
  const headingId = useId();
  const [result, setResult] = useState<{ endpoint: string; answers: SurveyRetainedAnswer[] | null }>();
  const current = result?.endpoint === endpoint ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    void api.get<{ answers: SurveyRetainedAnswer[] }>(endpoint, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResult({ endpoint, answers: data.answers }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ endpoint, answers: null }); });
    return () => controller.abort();
  }, [endpoint]);

  return (
    <AppDialogShell labelledBy={headingId} panelClassName="max-w-xl" onEscape={onClose}>
      <AppDialogHeader titleId={headingId} title="คำตอบที่บันทึกไว้" subtitle={studentName} onClose={onClose} closeLabel="ปิดคำตอบ" />
      <div className="min-h-0 overflow-y-auto overscroll-contain bg-slate-50 p-4 sm:p-5">
        {!current ? (
          <InlineLoader variant="form" label="กำลังโหลดคำตอบ" />
        ) : !current.answers ? <InlineAlert>โหลดคำตอบไม่สำเร็จ กรุณาเปิดดูอีกครั้ง</InlineAlert> : current.answers.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-600">
            ไม่มีคำตอบที่บันทึกไว้
          </p>
        ) : (
          <dl className="space-y-3">
            {current.answers.map((answer) => (
              <div key={answer.questionId} className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
                <dt className="flex gap-2 text-sm font-bold leading-6 text-slate-900">
                  <span className="shrink-0 tabular-nums text-slate-600">{answer.order}.</span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{answer.prompt}</span>
                </dt>
                <dd className="mt-2 border-t border-slate-100 pt-2 text-sm leading-6 text-slate-700">
                  {Array.isArray(answer.value) ? (
                    <ul className="list-disc space-y-1 pl-5 marker:text-slate-500">
                      {answer.value.map((option, index) => (
                        <li key={index} className="whitespace-pre-wrap [overflow-wrap:anywhere]">{option}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{answer.value}</p>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </AppDialogShell>
  );
}
