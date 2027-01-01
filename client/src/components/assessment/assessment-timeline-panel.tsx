"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatedDownloadButton } from "@/components/ui/animated-download-button";
import { SurveyRetainedAnswersDialog } from "@/components/assessment/survey-retained-answers-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { useListPagination } from "@/hooks/use-list-pagination";
import api from "@/lib/axios";
import { assessmentScoreText } from "@/lib/assessment-score";
import { downloadCsv, pushCsvSection, pushRetainedAnswerRows } from "@/lib/csv-export";
import { formatOfficialRecordCode } from "@/lib/official-ref";
import { UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";
import type { SurveyRetainedAnswerExportRow } from "@/types/survey";

export type AssessmentTimelineEntry = {
  id: string;
  retainedResponseId?: string;
  waveId: string;
  waveLabel: string;
  surveyId: string;
  surveyTitle: string;
  instrumentCode: string;
  instrument: string;
  status: "COMPLETED" | "NOT_COMPLETED" | "OVERDUE";
  totalScore: number | null;
  maxScore: number | null;
  scorePercent?: number | null;
  /** คะแนน GHQ-28 เต็ม 28 ที่เทียบกับเกณฑ์ 6 ได้ */
  symptomScore?: number | null;
  riskLevel: "NORMAL" | "MEDIUM" | "HIGH" | null;
  submittedAt: string | null;
  scheduledAt: string;
  closesAt: string | null;
};

type AssessmentTimelineListProps = {
  entries: AssessmentTimelineEntry[];
  formatThaiDate: (value: string) => string;
  answerAccess?: { endpoint: string; studentName: string };
  limit?: number;
  paginate?: boolean;
  loading?: boolean;
  error?: string;
};

type AssessmentTimelinePanelProps = Pick<AssessmentTimelineListProps, "formatThaiDate" | "limit"> & {
  /** เช่น /api/advisor/students/:id/assessment-history */
  endpoint: string;
  answerStudentName?: string;
};

/** แสดงไทม์ไลน์ผลประเมินรายรอบ รวมสถานะยังไม่ตอบ/หมดเขต แยกจากคะแนนปกติ */
export function AssessmentTimelinePanel({
  endpoint,
  answerStudentName,
  formatThaiDate,
  limit = 8,
}: AssessmentTimelinePanelProps) {
  const [result, setResult] = useState<{ endpoint: string; entries: AssessmentTimelineEntry[]; error?: string }>();
  const current = result?.endpoint === endpoint ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await api.get<{ timeline: AssessmentTimelineEntry[] }>(endpoint, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setResult({ endpoint, entries: response.data.timeline ?? [] });
        }
      } catch {
        if (!controller.signal.aborted) {
          setResult({ endpoint, entries: [], error: "ไม่สามารถโหลดประวัติแบบประเมินได้" });
        }
      }
    };
    void load();
    return () => controller.abort();
  }, [endpoint]);

  return <AssessmentTimelineList key={endpoint} entries={current?.entries ?? []} formatThaiDate={formatThaiDate} limit={limit}
    loading={!current} error={current?.error} answerAccess={answerStudentName === undefined ? undefined : { endpoint, studentName: answerStudentName }} />;
}

export function AssessmentTimelineList({ entries, formatThaiDate, answerAccess, limit = 8, paginate = false, loading, error }: AssessmentTimelineListProps) {
  const [selectedResponse, setSelectedResponse] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(limit);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const exportRequest = useRef<AbortController | null>(null);
  const eligible = useMemo(() => answerAccess ? entries.filter((entry) => entry.retainedResponseId) : entries, [answerAccess, entries]);
  const newestFirst = useMemo(() => paginate ? [...eligible].reverse() : [], [eligible, paginate]);
  const pagination = useListPagination(newestFirst, limit, { fixedRowsPerPage: limit });
  const visible = paginate ? pagination.pageItems : eligible.slice(-visibleCount).reverse();

  useEffect(() => () => exportRequest.current?.abort(), []);

  const exportAnswers = async () => {
    if (!answerAccess || exportRequest.current) return;
    const request = new AbortController();
    exportRequest.current = request;
    setExporting(true);
    setExportError("");
    try {
      const { data } = await api.get<{ responses: Array<AssessmentTimelineEntry & { responseId: string }>; answers: SurveyRetainedAnswerExportRow[] }>(
        `${answerAccess.endpoint}/export`, { signal: request.signal },
      );
      if (request.signal.aborted) return;
      const rows: unknown[][] = [["นักศึกษา", answerAccess.studentName]];
      pushCsvSection(rows, "ผลแบบสอบถาม", ["responseRef", "survey", "round", "submittedAt", "totalScore", "maxScore", "scorePercent", "riskLevel"],
        data.responses.map((row) => [
          formatOfficialRecordCode({ id: row.responseId, entityType: "SurveyResponse" }),
          row.surveyTitle, row.waveLabel, row.submittedAt, row.totalScore, row.maxScore, row.scorePercent, row.riskLevel,
        ]),
      );
      pushRetainedAnswerRows(rows, data.answers);
      downloadCsv("survey-answers.csv", rows);
    } catch {
      if (!request.signal.aborted) setExportError("ดาวน์โหลดคำตอบไม่สำเร็จ กรุณาลองอีกครั้ง");
    } finally {
      exportRequest.current = null;
      if (!request.signal.aborted) setExporting(false);
    }
  };

  return (
    <section className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-4" aria-label={answerAccess ? "คำตอบแบบสอบถาม" : "ไทม์ไลน์แบบประเมิน"}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-900">{answerAccess ? "คำตอบแบบสอบถาม" : "ไทม์ไลน์แบบประเมิน"}</h4>
        {answerAccess && !loading && !error && eligible.length > 0 ? (
          <AnimatedDownloadButton onClick={() => void exportAnswers()} busy={exporting} />
        ) : null}
      </div>
      {exportError ? <InlineAlert className="mb-3">{exportError}</InlineAlert> : null}
      {loading ? (
        <InlineLoader variant="list" label="กำลังโหลดประวัติแบบประเมิน" />
      ) : error ? (
        <p className="text-sm text-rose-700">{error}</p>
      ) : visible.length === 0 ? (
        <p className="text-sm text-slate-600">{answerAccess ? "ยังไม่มีคำตอบที่เปิดดูได้" : "ยังไม่ได้ทำแบบประเมินตามรอบ"}</p>
      ) : (
        <ul className="space-y-2">
          {visible.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5"
            >
              <div className="min-w-0 flex-1 basis-32 [overflow-wrap:anywhere]">
                <p className="text-sm font-semibold text-slate-900">{row.surveyTitle}</p>
                <p className="text-[11px] text-slate-600">
                  {row.waveLabel} · {formatThaiDate(row.submittedAt ?? row.scheduledAt)}{row.symptomScore != null ? " · 6 คะแนนขึ้นไปควรติดตาม" : ""}
                </p>
              </div>
              {row.status === "COMPLETED" ? (
                <div className="shrink-0 text-right">
                  <p className="text-sm font-bold tabular-nums text-slate-900">
                    {assessmentScoreText(row)}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-700">
                    {row.riskLevel === "HIGH"
                      ? "เสี่ยงสูง"
                      : row.riskLevel === "MEDIUM"
                        ? "เสี่ยงปานกลาง"
                        : row.riskLevel === "NORMAL"
                          ? "ปกติ"
                          : row.totalScore === null
                            ? "ไม่มีคะแนน"
                            : "ไม่จัดระดับ"}
                  </p>
                </div>
              ) : (
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    row.status === "OVERDUE"
                      ? "bg-rose-100 text-rose-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {row.status === "OVERDUE" ? "หมดเขต" : "ยังไม่ตอบ"}
                </span>
              )}
              {answerAccess && row.retainedResponseId ? (
                <button type="button" className={`${UI_ACTION_SECONDARY_COMPACT} whitespace-nowrap`}
                  aria-label={`ดูคำตอบ ${row.surveyTitle} ${row.waveLabel}`}
                  onClick={() => setSelectedResponse(row.retainedResponseId ?? null)}>
                  ดูคำตอบ
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {paginate && pagination.totalPages > 1 && !loading && !error ? (
        <ListPaginationFooter
          {...pagination}
          className="mt-3"
          onPrev={() => pagination.setCurrentPage((page) => page - 1)}
          onNext={() => pagination.setCurrentPage((page) => page + 1)}
        />
      ) : null}
      {!paginate && answerAccess && visible.length < eligible.length ? (
        <button type="button" className={`${UI_ACTION_SECONDARY_COMPACT} mt-3`} onClick={() => setVisibleCount((count) => count + limit)}>
          แสดงรอบเพิ่มเติม
        </button>
      ) : null}
      {answerAccess && selectedResponse && visible.some((row) => row.retainedResponseId === selectedResponse) ? (
        <SurveyRetainedAnswersDialog
          endpoint={`${answerAccess.endpoint}/${encodeURIComponent(selectedResponse)}/answers`}
          studentName={answerAccess.studentName}
          onClose={() => setSelectedResponse(null)}
        />
      ) : null}
    </section>
  );
}
