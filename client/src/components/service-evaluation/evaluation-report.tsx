"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { evaluationScoreLabels, type EvaluationPage, type EvaluationReport } from "@/lib/service-evaluation";
import { UI_BUTTON_SECONDARY } from "@/lib/ui-classes";

const integer = new Intl.NumberFormat("th-TH");
const scoreFormat = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("th-TH", { style: "percent", maximumFractionDigits: 1 });

export function EvaluationPagination<T>({ data, busy, onPageChange }: {
  data: EvaluationPage<T>;
  busy: boolean;
  onPageChange: (page: number) => void;
}) {
  const offset = (data.page - 1) * data.pageSize;
  return (
    <ListPaginationFooter total={data.total} rangeStart={data.items.length ? offset + 1 : 0}
      rangeEnd={offset + data.items.length} currentPage={data.page} pending={busy}
      canGoPrev={data.page > 1} canGoNext={offset + data.pageSize < data.total}
      onPrev={() => onPageChange(data.page - 1)} onNext={() => onPageChange(data.page + 1)} />
  );
}

export function EvaluationResults({ endpoint, id }: { endpoint: string; id: string }) {
  const [result, setResult] = useState<{ key: string; data: EvaluationReport }>();
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const key = `${endpoint}/${encodeURIComponent(id)}/results`;
  const data = result?.key === key ? result.data : undefined;
  const showCommentPreview = loading && data?.comments.page !== page;

  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    setError("");
    void api.get<EvaluationReport>(key, { params: { page }, signal: request.signal })
      .then(({ data: response }) => { if (!request.signal.aborted) setResult({ key, data: response }); })
      .catch((failure: unknown) => {
        if (!request.signal.aborted) setError(getApiErrorMessage(failure, "โหลดผลแบบประเมินไม่สำเร็จ"));
      }).finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [attempt, key, page]);

  if (loading && !data) return <InlineLoader variant="chart" label="กำลังโหลดผลแบบประเมิน" />;
  const refresh = () => setAttempt((count) => count + 1);
  const refreshButton = <button type="button" className={UI_BUTTON_SECONDARY} disabled={loading} onClick={refresh}>
    <RefreshCw className="size-4" aria-hidden /> โหลดผลล่าสุด
  </button>;
  if (!data) return <div className="space-y-3"><InlineAlert>{error}</InlineAlert>{refreshButton}</div>;

  return (
    <section className="space-y-5">
      {loading && !showCommentPreview && <LoadingStatus label="กำลังอัปเดตผลแบบประเมิน" />}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="break-words text-xl font-semibold text-slate-950">{data.evaluation.title}</h2>
          {data.evaluation.description ? <p className="whitespace-pre-wrap break-words text-sm text-slate-600">{data.evaluation.description}</p> : null}
        </div>
        {refreshButton}
      </div>
      {error ? <InlineAlert>{error}</InlineAlert> : null}
      <dl className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <div>
          <dt className="text-sm text-slate-600">จำนวนผู้ตอบ</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums text-slate-950">{integer.format(data.responseCount)}</dd>
        </div>
        <div>
          <dt className="text-sm text-slate-600">คะแนนเฉลี่ยรวม</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums text-slate-950">
            {data.average === null ? "—" : <>{scoreFormat.format(data.average)} <span className="text-sm font-normal text-slate-600">/ 5</span></>}
          </dd>
        </div>
      </dl>

      <section className="space-y-3" aria-label="คะแนนรายข้อ">
        <h3 className="text-lg font-semibold text-slate-950">คะแนนรายข้อ</h3>
        {data.responseCount === 0 ? <InlineAlert tone="info">ยังไม่มีคำตอบสำหรับแบบประเมินนี้</InlineAlert> : null}
        <ol className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {data.questions.map(({ question, count, average, distribution }, index) => (
            <li key={index} className="space-y-3 p-4 sm:px-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="min-w-0 break-words text-sm font-semibold leading-6 text-slate-950">{index + 1}. {question}</h4>
                {average !== null ? <p className="text-sm tabular-nums text-slate-600">เฉลี่ย <strong className="text-slate-900">{scoreFormat.format(average)} / 5</strong> · {integer.format(count)} คำตอบ</p> : null}
              </div>
              <dl className="grid grid-cols-3 gap-2 sm:grid-cols-6" aria-label="การกระจายคะแนน">
                {distribution.map((ratingCount, score) => (
                  <div key={score} className="rounded-lg bg-slate-50 p-2.5">
                    <dt className="text-xs font-semibold text-slate-700" title={evaluationScoreLabels[score]}>{score} คะแนน</dt>
                    <dd className="mt-1 text-sm font-medium tabular-nums text-slate-900">
                      {integer.format(ratingCount)} <span className="text-xs font-normal text-slate-600">({count ? percent.format(ratingCount / count) : "—"})</span>
                    </dd>
                    <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
                      <div className="h-full rounded-full bg-[#0057A8]" style={{ width: `${count ? ratingCount / count * 100 : 0}%` }} />
                    </div>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ol>
      </section>

      {data.evaluation.collectComment ? (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-label="ความคิดเห็นเพิ่มเติม">
          <h3 className="px-4 pt-4 text-lg font-semibold text-slate-950 sm:px-6">ความคิดเห็นเพิ่มเติม ({integer.format(data.comments.total)})</h3>
          {data.comments.items.length ? (
            <div className="relative">
              {showCommentPreview ? <InlineLoader fill rows={data.comments.items.length} label="กำลังโหลดความคิดเห็นเพิ่มเติม" /> : null}
              <ul className={`divide-y divide-slate-200 px-4 sm:px-6 ${showCommentPreview ? "invisible" : ""}`}>
                {data.comments.items.map(({ id: commentId, comment }) => (
                  <li key={commentId} className="whitespace-pre-wrap py-3 text-sm leading-6 text-slate-800 [overflow-wrap:anywhere]">{comment}</li>
                ))}
              </ul>
            </div>
          ) : <p className="px-4 py-4 text-sm text-slate-600 sm:px-6">ยังไม่มีความคิดเห็นเพิ่มเติม</p>}
          <EvaluationPagination data={data.comments} busy={loading} onPageChange={setPage} />
        </section>
      ) : null}
    </section>
  );
}
