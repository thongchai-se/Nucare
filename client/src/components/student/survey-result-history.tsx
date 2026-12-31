"use client";

import { useEffect, useState } from "react";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { formatThaiDate } from "@/lib/student-dashboard";
import { UI_BUTTON_SECONDARY } from "@/lib/ui-classes";
import type { ActiveStudentSurveyResult } from "@/types/survey";

type PastResult = ActiveStudentSurveyResult & { surveyTitle: string; waveLabel: string };
const PREVIEW_COUNT = 5;

/** ผลประเมินครั้งก่อนของนักศึกษาเอง ไม่รวมครั้งที่แสดงอยู่แล้วด้านบน */
export function SurveyResultHistory({ shownId }: { shownId?: string }) {
  const [results, setResults] = useState<PastResult[]>();
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void api.get<{ results: PastResult[] }>("/api/student/surveys/results", { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResults(data.results); })
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) setError(getApiErrorMessage(loadError, "โหลดผลย้อนหลังไม่สำเร็จ"));
      });
    return () => controller.abort();
  }, [attempt]);

  if (error) {
    return <InlineAlert>{error} <button type="button" className="font-semibold underline" onClick={() => setAttempt((value) => value + 1)}>ลองใหม่</button></InlineAlert>;
  }
  if (!results) return <InlineLoader label="กำลังโหลดผลย้อนหลัง" />;
  const past = results.filter(({ id }) => id !== shownId);
  if (!past.length) return null;
  const visible = expanded ? past : past.slice(0, PREVIEW_COUNT);

  return (
    <section aria-labelledby="assessment-history-heading" className="space-y-4">
      <h2 id="assessment-history-heading" className="font-display text-xl font-medium text-slate-950 sm:text-[1.7rem] sm:leading-8">ผลครั้งก่อน</h2>
      <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {visible.map((result) => (
          <li key={result.id} className="grid gap-x-6 gap-y-1 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center sm:px-5">
            <div className="min-w-0">
              <h3 className="font-semibold leading-snug text-slate-950 [overflow-wrap:anywhere]">{result.surveyTitle}</h3>
              <p className="mt-0.5 text-sm text-slate-600">{[formatThaiDate(result.submittedAt), result.waveLabel].filter(Boolean).join(" · ")}</p>
            </div>
            <p className="min-w-0 text-sm font-medium text-slate-900 [overflow-wrap:anywhere]">{result.distressLabel ?? "บันทึกคำตอบแล้ว"}</p>
            {result.totalScore != null ? (
              <p className="text-sm tabular-nums text-slate-700 sm:text-right">{result.totalScore}{result.maxScore ? ` / ${result.maxScore}` : ""} คะแนน</p>
            ) : null}
          </li>
        ))}
      </ul>
      {past.length > PREVIEW_COUNT ? (
        <div className="flex justify-center">
          <button type="button" className={UI_BUTTON_SECONDARY} aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
            {expanded ? "แสดงน้อยลง" : `ดูทั้งหมด ${past.length} ครั้ง`}
          </button>
        </div>
      ) : null}
    </section>
  );
}
