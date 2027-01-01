import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { useMemo, useState } from "react";
import { SurveyRetainedAnswersDialog } from "@/components/assessment/survey-retained-answers-dialog";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { RosterRow } from "@/components/ui/roster-table";
import { TableDownloadActions } from "@/components/ui/table-download-actions";
import { useListPagination } from "@/hooks/use-list-pagination";
import { useTableDownload } from "@/hooks/use-table-download";
import { UI_ACTION_SECONDARY_COMPACT, UI_SELECTED_RECORD } from "@/lib/ui-classes";
import { getUnratedResultLabel, summarizeSurveyResponses } from "@/lib/survey-response-summary";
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

/** จำนวนข้อที่มีอาการเป็นตัวตัดสินผลคัดกรอง GHQ-28 จึงแสดงคู่กับคะแนนรวม */
const symptomText = ({ symptomCount }: SurveyResponseRow, prefix = "") =>
  typeof symptomCount === "number" ? `${prefix}มีอาการ ${symptomCount} ข้อ` : "";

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
  const getRiskMeta = (row: SurveyResponseRow) => {
    const unratedLabel = getUnratedResultLabel(row);
    return unratedLabel
      ? { className: "border-slate-300 bg-white text-slate-600", label: unratedLabel }
      : surveyRiskMeta[row.riskLevel];
  };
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
    <button type="button" className={`${UI_ACTION_SECONDARY_COMPACT}`} onClick={() => setSelectedResponse(response)}
      aria-label={`ดูคำตอบของ ${response.student.name}`}>
      ดูคำตอบ
    </button>
  ) : null;
  const { distressCounts, bandCounts, riskAssessedCount, highRiskCount, latestSubmittedAt, averageScore } = useMemo(
    () => summarizeSurveyResponses(responses), [responses],
  );
  const metrics = [
    { label: "ส่งแล้ว", value: `${responses.length.toLocaleString("th-TH")} ครั้ง` },
    { label: "คะแนนเฉลี่ย", value: averageScore?.toLocaleString("th-TH", { maximumFractionDigits: 1 }) ?? "—" },
    ...(!isGhq28 && riskAssessedCount ? [{ label: "คัดกรองสูง", value: highRiskCount.toLocaleString("th-TH") }] : []),
    { label: "ส่งล่าสุด", value: formatThaiDateTime(latestSubmittedAt) },
  ];
  const standardLevels = (Object.keys(distressLabels) as Ghq28DistressLevel[]).map((level) => ({
    label: distressLabels[level], count: distressCounts[level], className: ghq28DistressMeta[level].className,
  }));
  const showStandardLevels = isGhq28 && (!bandCounts.size || standardLevels.some(({ count }) => count > 0));

  return (
    <section aria-labelledby="survey-response-detail-heading" className="space-y-4">
      <header className="ui-split-row flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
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

        <div className="divide-y divide-slate-100 md:hidden">
          {pagination.pageItems.map((response) => {
            const distressLevel = response.resultLabel ? null : response.distressLevel;
            const distressMeta = distressLevel ? ghq28DistressMeta[distressLevel] : null;
            const riskMeta = getRiskMeta(response);
            const selected = download.selectedIds.has(response.id);
            const result = isGhq28 && distressMeta
              ? { className: distressMeta.className, label: response.distressLabel ?? distressMeta.label }
              : { className: riskMeta.className, label: response.resultLabel ?? riskMeta.label };

            return (
              <article key={`mobile-response-${response.id}`} className={`flex items-start gap-3 px-4 py-3.5 ${selected ? UI_SELECTED_RECORD : ""}`}>
                {checkbox(response, selected)}
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-semibold text-slate-950">{response.student.name}</h3>
                  <p className="mt-0.5 truncate text-xs text-slate-600">
                    {response.student.studentId || "-"}
                    {response.student.studyYear ? ` · ปี ${response.student.studyYear}` : ""}
                    {response.student.section ? ` · ${response.student.section}` : ""}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className={`${STATUS_BADGE_COMPACT} ${result.className}`}>{result.label}</span>
                    <span className="font-semibold tabular-nums text-slate-700">
                      {formatSurveyScore(response)} · {formatSurveyPercent(response)}{symptomText(response, " · ")}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">ส่งเมื่อ {formatThaiDateTime(response.submittedAt)}</p>
                </div>
                <div className="shrink-0">{answerAction(response)}</div>
              </article>
            );
          })}
        </div>

        <div role="region" aria-label="ตารางรายชื่อผู้ตอบ" tabIndex={0} className="hidden overflow-x-auto focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-blue-700 md:block">
          <table className="w-full text-left text-sm [overflow-wrap:anywhere]">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-sm font-medium text-slate-600">
              <tr>
                <th scope="col" className="w-12"><span className="sr-only">เลือกรายการ</span></th>
                <th className="whitespace-nowrap hidden 2xl:table-cell px-4 py-4 font-medium">ส่งเมื่อ</th>
                <th className="whitespace-nowrap px-4 py-4 font-medium">นักศึกษา</th>
                <th className="whitespace-nowrap hidden 2xl:table-cell px-4 py-4 font-medium">ชั้นปี/เซค</th>
                <th className="whitespace-nowrap hidden 2xl:table-cell px-4 py-4 font-medium">แบบประเมิน</th>
                <th className="whitespace-nowrap px-4 py-4 font-medium">คะแนน</th>
                <th className="whitespace-nowrap hidden 2xl:table-cell px-4 py-4 font-medium">เปอร์เซ็นต์</th>
                <th className="whitespace-nowrap px-4 py-4 font-medium">ผลตามเกณฑ์</th>
                {showAnswersColumn ? <th scope="col" className="px-4 py-4 text-right font-medium">จัดการ</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagination.pageItems.map((response) => {
                const distressLevel = response.resultLabel ? null : response.distressLevel;
                const distressMeta = distressLevel ? ghq28DistressMeta[distressLevel] : null;
                const riskMeta = getRiskMeta(response);
                const selected = download.selectedIds.has(response.id);

                return (
                  <RosterRow key={response.id} selected={selected}>
                    <td className="px-4 py-4">{checkbox(response, selected)}</td>
                    <td className="hidden 2xl:table-cell min-w-28 px-4 py-4 text-slate-600">{formatThaiDateTime(response.submittedAt)}</td>
                    <td className="px-4 py-4">
                      <p className="min-w-40 font-medium text-slate-900">{response.student.name}</p>
                      <p className="mt-1 text-xs text-slate-600">{response.student.studentId || "-"}</p>
                      <p className="mt-1 text-xs text-slate-600 2xl:hidden">
                        ปี {response.student.studyYear || "-"}{response.student.section ? ` · ${response.student.section}` : ""} · ส่ง {formatThaiDateTime(response.submittedAt)}
                      </p>
                    </td>
                    <td className="hidden px-4 py-4 text-slate-600 2xl:table-cell">
                      ปี {response.student.studyYear || "-"} · {response.student.section || "-"}
                    </td>
                    <td className="hidden 2xl:table-cell px-4 py-4 text-slate-600">{response.instrument || "-"}</td>
                    <td className="whitespace-nowrap px-4 py-4 font-medium tabular-nums text-slate-900">
                      {formatSurveyScore(response)}
                      <span className="block text-xs font-normal text-slate-600 2xl:hidden">{formatSurveyPercent(response)}</span>
                      <span className="block text-xs font-normal text-slate-600">{symptomText(response)}</span>
                    </td>
                    <td className="hidden px-4 py-4 text-slate-600 2xl:table-cell">{formatSurveyPercent(response)}</td>
                    <td className="px-4 py-4">
                      {isGhq28 && distressMeta ? (
                        <span className={`${STATUS_BADGE_COMPACT} ${distressMeta.className}`}>
                          {response.distressLabel ?? distressMeta.label}
                        </span>
                      ) : (
                        <span className={`${STATUS_BADGE_COMPACT} ${riskMeta.className}`}>
                          {response.resultLabel ?? riskMeta.label}
                        </span>
                      )}
                    </td>
                    {showAnswersColumn ? <td className="px-4 py-4 text-right">{answerAction(response)}</td> : null}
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
