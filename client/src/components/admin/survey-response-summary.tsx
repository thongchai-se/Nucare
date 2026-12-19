import { useMemo, useState } from "react";
import { SurveyRetainedAnswersDialog } from "@/components/assessment/survey-retained-answers-dialog";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { RosterRow } from "@/components/ui/roster-table";
import { TableDownloadActions } from "@/components/ui/table-download-actions";
import { useListPagination } from "@/hooks/use-list-pagination";
import { useTableDownload } from "@/hooks/use-table-download";
import { UI_ACTION_SECONDARY_COMPACT, UI_SELECTED_RECORD } from "@/lib/ui-classes";
import { summarizeSurveyResponses } from "@/lib/survey-response-summary";
import type { Ghq28DistressLevel, Survey, SurveyResponseRow, SurveyRiskLevel } from "@/types/survey";

type SurveyResponseSummaryProps = {
  survey: Survey;
  responses: SurveyResponseRow[];
  isGhq28: boolean;
  surveyRiskMeta: Record<SurveyRiskLevel, { className: string; label: string }>;
  ghq28DistressMeta: Record<Ghq28DistressLevel, { className: string; label: string }>;
  formatThaiDateTime: (value: string | null) => string;
  formatSurveyScore: (response: SurveyResponseRow) => string;
  formatSurveyPercent: (response: SurveyResponseRow) => string;
  exportResponsesCsv: (rows: SurveyResponseRow[]) => void;
  exporting: boolean;
};

const distressLabels = {
  NORMAL: "ปกติ",
  MILD: "ระดับน้อย",
  MODERATE: "ระดับปานกลาง",
  SEVERE: "ระดับรุนแรง",
} satisfies Record<Ghq28DistressLevel, string>;

export function SurveyResponseSummary({
  survey,
  responses,
  isGhq28,
  surveyRiskMeta,
  ghq28DistressMeta,
  formatThaiDateTime,
  formatSurveyScore,
  formatSurveyPercent,
  exportResponsesCsv,
  exporting,
}: SurveyResponseSummaryProps) {
  const [selectedResponse, setSelectedResponse] = useState<SurveyResponseRow | null>(null);
  const download = useTableDownload(responses, (row) => row.id, exportResponsesCsv);
  const checkbox = (row: SurveyResponseRow, selected: boolean) => (
    <AnimatedCheckbox checked={selected} disabled={exporting}
      aria-label={`เลือกคำตอบของ ${row.student.name} ${row.waveLabel ?? ""}`.trim()}
      onChange={(event) => download.toggleRow(row.id, event.target.checked)} />
  );
  const pagination = useListPagination(responses, survey.id, { fixedRowsPerPage: 10 });
  const showAnswersColumn = useMemo(() => responses.some((response) => response.hasRetainedAnswers), [responses]);
  const answerAction = (response: SurveyResponseRow) => response.hasRetainedAnswers ? (
    <button type="button" className={`${UI_ACTION_SECONDARY_COMPACT} whitespace-nowrap max-xl:min-h-11`} onClick={() => setSelectedResponse(response)}
      aria-label={`ดูคำตอบของ ${response.student.name}`}>
      ดูคำตอบ
    </button>
  ) : null;
  const { distressCounts, bandCounts, highRiskCount, latestSubmittedAt, averageScore } = useMemo(
    () => summarizeSurveyResponses(responses), [responses],
  );
  const metrics = [
    { label: "ส่งแล้ว", value: `${responses.length.toLocaleString("th-TH")} ครั้ง` },
    { label: "คะแนนเฉลี่ย", value: averageScore?.toLocaleString("th-TH", { maximumFractionDigits: 1 }) ?? "—" },
    ...(!isGhq28 ? [{ label: "คัดกรองสูง", value: highRiskCount.toLocaleString("th-TH") }] : []),
    { label: "ส่งล่าสุด", value: formatThaiDateTime(latestSubmittedAt) },
  ];
  const standardLevels = (Object.keys(distressLabels) as Ghq28DistressLevel[]).map((level) => ({
    label: distressLabels[level], count: distressCounts[level], className: ghq28DistressMeta[level].className,
  }));
  const showStandardLevels = isGhq28 && (!bandCounts.size || standardLevels.some(({ count }) => count > 0));

  return (
    <section aria-labelledby="survey-response-detail-heading" className="space-y-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 id="survey-response-detail-heading" className="text-lg font-bold text-slate-900 [overflow-wrap:anywhere]">{survey.title}</h3>
        </div>
        <TableDownloadActions download={download} subject="ผลแบบสอบถาม" busy={exporting} />
      </header>

      {responses.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white px-4 py-5 text-sm text-slate-600">
          ยังไม่มีคำตอบสำหรับแบบสอบถามนี้
        </p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-2 border-b border-slate-200 px-4 py-3 text-sm">
            {metrics.map(({ label, value }) => (
              <div key={label} className="flex flex-wrap items-baseline gap-x-2">
                <dt className="text-slate-600">{label}</dt>
                <dd className="font-semibold tabular-nums text-slate-950">{value}</dd>
              </div>
            ))}
          </dl>
          {averageScore !== null && (showStandardLevels || bandCounts.size > 0) ? (
            <dl aria-label="จำนวนผลตามเกณฑ์" className="flex flex-wrap gap-2 border-b border-slate-200 px-4 py-3 text-xs">
              {showStandardLevels ? standardLevels.map(({ label, count, className }) => (
                <div key={label} className={`inline-flex items-baseline gap-2 rounded-lg border px-2.5 py-1 ${count ? className : "border-slate-200 text-slate-600"}`}>
                  <dt>{label}</dt>
                  <dd className="font-semibold tabular-nums">{count.toLocaleString("th-TH")}</dd>
                </div>
              )) : null}
              {Array.from(bandCounts, ([label, count]) => (
                <div key={label} className="inline-flex min-w-0 max-w-full items-baseline gap-2 rounded-lg border border-slate-200 px-2.5 py-1 text-slate-700">
                  <dt className="min-w-0 [overflow-wrap:anywhere]">{label}</dt>
                  <dd className="shrink-0 font-semibold tabular-nums">{count.toLocaleString("th-TH")}</dd>
                </div>
              ))}
            </dl>
          ) : null}

        <div className="max-h-[32rem] space-y-3 overflow-y-auto p-3 xl:hidden">
          {pagination.pageItems.map((response) => {
            const distressLevel = response.resultLabel ? null : response.distressLevel;
            const distressMeta = distressLevel ? ghq28DistressMeta[distressLevel] : null;
            const riskMeta = surveyRiskMeta[response.riskLevel];
            const selected = download.selectedIds.has(response.id);
            const metricSurface = selected ? "bg-blue-100" : "bg-slate-50";

            return (
              <article key={`mobile-response-${response.id}`} className={`rounded-2xl border p-4 ${selected ? `border-blue-600 ${UI_SELECTED_RECORD}` : "border-slate-200 bg-white"}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  {checkbox(response, selected)}
                  <div className="min-w-0 flex-1 basis-32">
                    <h3 className="text-sm font-bold text-slate-950 [overflow-wrap:anywhere]">{response.student.name}</h3>
                    <p className="mt-1 text-xs text-slate-500">{response.student.studentId || "-"}</p>
                  </div>
                  <div className="flex min-w-0 max-w-full items-start sm:max-w-[52%]">
                    {isGhq28 && distressMeta ? (
                      <span className={`max-w-full rounded-lg border px-2.5 py-1 text-xs font-semibold [overflow-wrap:anywhere] ${distressMeta.className}`}>
                        {response.distressLabel ?? distressMeta.label}
                      </span>
                    ) : (
                      <span className={`max-w-full rounded-lg border px-2.5 py-1 text-xs font-semibold [overflow-wrap:anywhere] ${riskMeta.className}`}>
                        {response.resultLabel ?? riskMeta.label}
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div className={`rounded-xl p-3 ${metricSurface}`}>
                    <p className="text-xs font-bold text-slate-500">คะแนน</p>
                    <p className="mt-1 font-black text-slate-950">{formatSurveyScore(response)}</p>
                  </div>
                  <div className={`rounded-xl p-3 ${metricSurface}`}>
                    <p className="text-xs font-bold text-slate-500">เปอร์เซ็นต์</p>
                    <p className="mt-1 font-black text-slate-950">{formatSurveyPercent(response)}</p>
                  </div>
                  <div className={`col-span-2 min-w-0 rounded-xl p-3 ${metricSurface}`}>
                    <p className="text-xs font-bold text-slate-500">ชั้นปี/Section</p>
                    <p className="mt-1 font-semibold text-slate-950 [overflow-wrap:anywhere]">
                      ปี {response.student.studyYear || "-"} · {response.student.section || "-"}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500">ส่งเมื่อ {formatThaiDateTime(response.submittedAt)}</p>
                  {answerAction(response)}
                </div>
              </article>
            );
          })}
        </div>

        <div role="region" aria-label="ตารางรายชื่อผู้ตอบ" tabIndex={0} className="hidden max-h-[30rem] overflow-auto focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-blue-700 xl:block">
          <table className="w-full min-w-[55rem] text-left text-sm [overflow-wrap:anywhere]">
            <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-500 shadow-[0_1px_0_rgba(148,163,184,0.2)]">
              <tr>
                <th scope="col" className="w-12"><span className="sr-only">เลือกรายการ</span></th>
                <th className="px-4 py-3">ส่งเมื่อ</th>
                <th className="px-4 py-3">นักศึกษา</th>
                <th className="px-4 py-3">ชั้นปี/Section</th>
                <th className="px-4 py-3">แบบประเมิน</th>
                <th className="px-4 py-3">คะแนน</th>
                <th className="px-4 py-3">เปอร์เซ็นต์</th>
                <th className="px-4 py-3">ผลตามเกณฑ์</th>
                {showAnswersColumn ? <th scope="col" className="px-4 py-3">คำตอบ</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagination.pageItems.map((response) => {
                const distressLevel = response.resultLabel ? null : response.distressLevel;
                const distressMeta = distressLevel ? ghq28DistressMeta[distressLevel] : null;
                const riskMeta = surveyRiskMeta[response.riskLevel];
                const selected = download.selectedIds.has(response.id);

                return (
                  <RosterRow key={response.id} selected={selected}>
                    <td className="px-4 py-4">{checkbox(response, selected)}</td>
                    <td className="min-w-28 px-4 py-4 text-slate-600">{formatThaiDateTime(response.submittedAt)}</td>
                    <td className="px-4 py-4">
                      <p className="font-bold text-slate-900">{response.student.name}</p>
                      <p className="mt-1 text-xs text-slate-500">{response.student.studentId || "-"}</p>
                    </td>
                    <td className="px-4 py-4 text-slate-600">
                      ปี {response.student.studyYear || "-"} · {response.student.section || "-"}
                    </td>
                    <td className="px-4 py-4 text-slate-600">{response.instrument || "-"}</td>
                    <td className="px-4 py-4 font-bold text-slate-900">{formatSurveyScore(response)}</td>
                    <td className="px-4 py-4 text-slate-600">{formatSurveyPercent(response)}</td>
                    <td className="px-4 py-4">
                      {isGhq28 && distressMeta ? (
                        <span className={`inline-block max-w-full rounded-lg border px-2.5 py-1 text-xs font-semibold ${distressMeta.className}`}>
                          {response.distressLabel ?? distressMeta.label}
                        </span>
                      ) : (
                        <span className={`inline-block max-w-full rounded-lg border px-2.5 py-1 text-xs font-semibold ${riskMeta.className}`}>
                          {response.resultLabel ?? riskMeta.label}
                        </span>
                      )}
                    </td>
                    {showAnswersColumn ? <td className="px-4 py-4">{answerAction(response)}</td> : null}
                  </RosterRow>
                );
              })}
            </tbody>
          </table>
        </div>
        <ListPaginationFooter
          total={pagination.total}
          rangeStart={pagination.rangeStart}
          rangeEnd={pagination.rangeEnd}
          currentPage={pagination.currentPage}
          canGoPrev={pagination.canGoPrev}
          canGoNext={pagination.canGoNext}
          onPrev={() => pagination.setCurrentPage(pagination.currentPage - 1)}
          onNext={() => pagination.setCurrentPage(pagination.currentPage + 1)}
        />
        </div>
      )}
      {selectedResponse ? (
        <SurveyRetainedAnswersDialog
          endpoint={`/api/student-development/surveys/${encodeURIComponent(survey.id)}/responses/${encodeURIComponent(selectedResponse.id)}/answers`}
          studentName={selectedResponse.student.name}
          onClose={() => setSelectedResponse(null)}
        />
      ) : null}
    </section>
  );
}
