"use client";

import { useEffect, useState } from "react";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/api-error";
import { buildSurveyOverview, type SurveyOverviewSummary } from "@/lib/survey-response-summary";
import type { Survey } from "@/types/survey";

const countFormat = new Intl.NumberFormat("th-TH");
const averageFormat = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 1 });
const formatPercent = (value: number | null) => value === null ? "—" : `${averageFormat.format(value)}%`;

export function SurveyResultsOverview({
  surveys,
  formatDateTime,
}: {
  surveys: Survey[];
  formatDateTime: (value: string | null) => string;
}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    attempt: number;
    summaries: SurveyOverviewSummary[];
    error?: never;
  } | { attempt: number; error: string; summaries?: never } | null>(null);

  useEffect(() => {
    const request = new AbortController();
    void api.get<{ summaries: SurveyOverviewSummary[] }>("/api/student-development/surveys/overview", {
      signal: request.signal,
    }).then(({ data }) => {
      if (!request.signal.aborted) setResult({ attempt, summaries: data.summaries });
    }).catch((error: unknown) => {
      if (!request.signal.aborted) {
        setResult({ attempt, error: getApiErrorMessage(error, "โหลดภาพรวมผลแบบสอบถามไม่สำเร็จ") });
      }
    });
    return () => request.abort();
  }, [attempt]);

  if (!result || result.attempt !== attempt) return <InlineLoader variant="table" label="กำลังโหลดภาพรวมแบบสอบถาม" />;
  if (result.error !== undefined) {
    return (
      <InlineAlert>
        {result.error}{" "}
        <button type="button" className="font-semibold underline" onClick={() => setAttempt((value) => value + 1)}>
          ลองอีกครั้ง
        </button>
      </InlineAlert>
    );
  }

  const overview = buildSurveyOverview(surveys, result.summaries);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <p className="border-b border-slate-200 px-4 py-2 text-xs text-slate-600 md:hidden">
        เลื่อนตารางเพื่อดูคะแนนเฉลี่ย
      </p>
      <div
        role="region"
        aria-label="ตารางภาพรวมผลแบบสอบถาม"
        tabIndex={0}
        className="overflow-x-auto rounded-t-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
      >
        <table className="w-full min-w-[34rem] text-left text-sm [overflow-wrap:anywhere]">
          <caption className="sr-only">จำนวนการส่งคำตอบและคะแนนเฉลี่ยของแต่ละแบบสอบถาม</caption>
          <thead className="border-b border-slate-200 bg-slate-50 text-left text-sm font-medium text-slate-600">
            <tr>
              <th scope="col" className="min-w-48 px-4 py-4 font-medium">แบบสอบถาม</th>
              <th scope="col" className="whitespace-nowrap px-4 py-4 text-right font-medium">ส่งแล้ว (ครั้ง)</th>
              <th scope="col" className="hidden xl:table-cell whitespace-nowrap px-4 py-4 text-right font-medium">มีคะแนน (ครั้ง)</th>
              <th scope="col" className="whitespace-nowrap px-4 py-4 text-right font-medium">คะแนนเฉลี่ย</th>
              <th scope="col" className="whitespace-nowrap px-4 py-4 text-right font-medium">เฉลี่ย (%)</th>
              <th scope="col" className="hidden xl:table-cell whitespace-nowrap px-4 py-4 font-medium">ส่งล่าสุด</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {overview.rows.map((row) => (
              <tr key={row.survey.id} className="align-top">
                <th scope="row" className="max-w-md px-4 py-4 font-medium text-slate-900">
                  {row.survey.title}
                  {row.survey.status === "ARCHIVED" ? (
                    <span className="mt-1 block text-xs font-normal text-slate-600">เก็บถาวร</span>
                  ) : null}
                </th>
                <td className="px-4 py-4 text-right tabular-nums text-slate-800">{countFormat.format(row.responseCount)}</td>
                <td className="hidden xl:table-cell px-4 py-4 text-right tabular-nums text-slate-800">{countFormat.format(row.scoredCount)}</td>
                <td className="whitespace-nowrap px-4 py-4 text-right tabular-nums text-slate-800">
                  {row.averageScore !== null && row.maxScore !== null
                    ? `${averageFormat.format(row.averageScore)} / ${countFormat.format(row.maxScore)}`
                    : row.scoredCount > 0 ? "หลายคะแนนเต็ม" : "—"}
                </td>
                <td className="px-4 py-4 text-right font-semibold tabular-nums text-slate-900">
                  {formatPercent(row.averagePercent)}
                </td>
                <td className="hidden xl:table-cell whitespace-nowrap px-4 py-4 text-slate-600">{formatDateTime(row.latestSubmittedAt)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
            <tr>
              <th scope="row" className="px-4 py-4">รวมทุกแบบสอบถาม</th>
              <td className="px-4 py-4 text-right tabular-nums">{countFormat.format(overview.responseCount)}</td>
              <td className="hidden xl:table-cell px-4 py-4 text-right tabular-nums">{countFormat.format(overview.scoredCount)}</td>
              <td className="px-4 py-4 text-right">—</td>
              <td className="px-4 py-4 text-right tabular-nums">{formatPercent(overview.averagePercent)}</td>
              <td className="hidden xl:table-cell whitespace-nowrap px-4 py-4">{formatDateTime(overview.latestSubmittedAt)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="border-t border-slate-200 px-4 py-4 text-xs leading-5 text-slate-600">
        เปอร์เซ็นต์เฉลี่ยคิดจากผลตอบที่มีคะแนนบันทึกไว้ โดยให้น้ำหนักเท่ากันทุกผลตอบ
      </p>
    </div>
  );
}
