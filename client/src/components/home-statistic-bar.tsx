"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CareCoverageFigure } from "@/components/care-coverage-figure";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import type { CareCoverage } from "@/lib/care-coverage";
import { RISK_LABELS } from "@/lib/risk-labels";
import { UI_BUTTON_SECONDARY, UI_INLINE_ACTION } from "@/lib/ui-classes";

type RiskCounts = { NORMAL: number; MEDIUM: number; HIGH: number; unscreened: number };
type HomeCareSummary = {
  totalStudents: number;
  needsCare: number;
  inCare: number;
  openReferrals: number;
  /** OKR 08 ของปีการศึกษาปัจจุบัน */
  careCoverage: CareCoverage & { label: string };
  risk: RiskCounts;
  byStudyYear: Array<{ studyYear: number | null; label: string; totalStudents: number; risk: RiskCounts }>;
};

const SEGMENTS: ReadonlyArray<{ key: keyof RiskCounts; label: string; color: string }> = [
  { key: "NORMAL", label: RISK_LABELS.normal, color: "bg-emerald-600" },
  { key: "MEDIUM", label: RISK_LABELS.medium, color: "bg-amber-400" },
  { key: "HIGH", label: RISK_LABELS.high, color: "bg-red-600" },
  { key: "unscreened", label: RISK_LABELS.none, color: "bg-slate-300" },
];

const formatCount = (value: number) => value.toLocaleString("th-TH");

function RiskRow({ label, total, risk, strong = false }: { label: string; total: number; risk: RiskCounts; strong?: boolean }) {
  return (
    <tr className={strong ? "font-semibold text-slate-900" : "text-slate-700"}>
      <th scope="row" className={`py-3 pr-2 text-left align-middle sm:pr-4 ${strong ? "font-semibold" : "font-medium"}`}>
        <span className="block whitespace-nowrap text-sm sm:text-base">{label}</span>
        <span className="block whitespace-nowrap text-xs font-normal text-slate-600">{formatCount(total)} คน</span>
      </th>
      <td className="hidden w-1/2 py-3 pr-6 align-middle sm:table-cell" aria-hidden="true">
        <span className="flex h-4 gap-0.5 overflow-hidden rounded">
          {SEGMENTS.map(({ key, color }) => risk[key] ? (
            <span key={key} className={`${color} min-w-1`} style={{ flexGrow: risk[key], flexBasis: 0 }} />
          ) : null)}
        </span>
      </td>
      {SEGMENTS.map(({ key }) => (
        <td key={key} className="px-1 py-3 text-right align-middle text-sm tabular-nums sm:px-3 sm:text-base">{formatCount(risk[key])}</td>
      ))}
    </tr>
  );
}

/** แถบสถิติหน้าแรกสำหรับผู้บริหาร ตัวเลขรวมเท่านั้น */
export function HomeStatisticBar() {
  const [summary, setSummary] = useState<HomeCareSummary | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setError("");
    try {
      const { data } = await api.get<HomeCareSummary>("/api/executive/home-summary", { signal });
      setSummary(data);
    } catch (cause) {
      if (!signal?.aborted) setError(getApiErrorMessage(cause, "โหลดสถิติไม่สำเร็จ กรุณาลองใหม่"));
    }
  }, []);

  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    return () => request.abort();
  }, [load]);

  const figures = summary ? [
    { label: "ต้องการการดูแล", value: summary.needsCare, unit: "คน", hint: "ผลเสี่ยงปานกลางขึ้นไป หรือมีการส่งต่อที่ยังไม่ปิด" },
    { label: "มีผู้ดูแลตอนนี้", value: summary.inCare, unit: "คน", hint: "มีทีมรับเคสแล้วและยังไม่ปิด" },
    { label: "การส่งต่อที่ยังไม่ปิด", value: summary.openReferrals, unit: "เคส", hint: "รวมเคสที่รอรับ" },
  ] : [];

  return (
    <section id="statistics" aria-labelledby="statistics-heading" className="border-t border-slate-100 bg-white py-6 sm:py-8 lg:py-10">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="statistics-heading" className="text-pretty text-2xl font-bold leading-tight text-slate-900 sm:text-3xl">ภาพรวมการดูแลนักศึกษา</h2>
          <Link href="/executive" className={`${UI_BUTTON_SECONDARY} min-h-11`}>ดูรายงานเต็ม</Link>
        </div>

        {error ? (
          <InlineAlert className="mt-5">
            <span className="flex flex-wrap items-center justify-between gap-2">
              {error}
              <button type="button" onClick={() => void load()} className={UI_INLINE_ACTION}>ลองใหม่</button>
            </span>
          </InlineAlert>
        ) : !summary ? (
          <div className="mt-5"><InlineLoader label="กำลังโหลดสถิติ" rows={3} /></div>
        ) : (
          <>
            <dl className="mt-5 grid divide-y divide-slate-200 border-y border-slate-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {figures.map(({ label, value, unit, hint }) => (
                <div key={label} className="flex items-center justify-between gap-4 py-3 sm:block sm:px-6 sm:py-5 sm:first:pl-0">
                  <dt>
                    <span className="block font-semibold text-slate-900">{label}</span>
                    <span className="block text-sm leading-relaxed text-slate-600">{hint}</span>
                  </dt>
                  <dd className="shrink-0 text-slate-600 sm:mt-2">
                    <span className="text-3xl font-bold tabular-nums text-slate-900">{formatCount(value)}</span> {unit}
                  </dd>
                </div>
              ))}
            </dl>

            <CareCoverageFigure coverage={summary.careCoverage} period={summary.careCoverage.label} className="border-t-0" />

            <h3 className="mt-7 text-lg font-semibold text-slate-900 sm:text-xl">ผลคัดกรองล่าสุด</h3>
            {summary.totalStudents ? (
              <table className="mt-2 w-full border-collapse">
                <caption className="sr-only">จำนวนนักศึกษาตามผลคัดกรองล่าสุด ภาพรวมและรายชั้นปี</caption>
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-600 sm:text-sm">
                    <th scope="col" className="py-2 text-left font-medium">ชั้นปี</th>
                    <th className="hidden sm:table-cell" aria-hidden="true" />
                    {SEGMENTS.map(({ key, label, color }) => (
                      <th key={key} scope="col" className="px-1 py-2 text-right align-bottom font-medium leading-snug sm:whitespace-nowrap sm:px-3">
                        <span className={`mr-1.5 inline-block size-2.5 rounded-full ${color}`} aria-hidden="true" />
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <RiskRow label="ทั้งคณะ" total={summary.totalStudents} risk={summary.risk} strong />
                  {summary.byStudyYear.map(({ studyYear, label, totalStudents, risk }) => (
                    <RiskRow key={studyYear ?? "unknown"} label={label} total={totalStudents} risk={risk} />
                  ))}
                </tbody>
              </table>
            ) : <p className="mt-2 text-slate-600">ยังไม่มีนักศึกษาในระบบ</p>}
          </>
        )}
      </div>
    </section>
  );
}
