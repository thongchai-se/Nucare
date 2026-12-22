"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowRightLeft, ClipboardList, HeartHandshake, Hospital, MessageSquare } from "lucide-react";
import { InlineAlert } from "@/components/ui/inline-alert";
import { MetricCard } from "@/components/ui/metric-card";
import { InlineLoader } from "@/components/ui/page-loader";
import api from "@/lib/axios";
import { UI_BUTTON_SECONDARY } from "@/lib/ui-classes";

type Period = { period: "month" | "all" } | { from: string; to: string };
type Overview = {
  period: { from: string | null; to: string | null };
  surveys: { id: string | null; title: string; count: number }[];
  senders: { advisor: number; instructor: number; unknown: number };
  instructorConsultations: number;
  unclassifiedConsultations: number;
  specialist: { referral: number; direct: number; identifiedChat: number };
  hospital: { case: number; chat: number };
};

const month: Period = { period: "month" };
const numbers = new Intl.NumberFormat("th-TH");
const dates = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeZone: "Asia/Bangkok" });
const dateInput = "min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-800";

function MetricDetails({ items }: { items: { id?: string | null; label: string; count: number }[] }) {
  return (
    <dl className="space-y-1.5 text-sm leading-5 text-slate-600">
      {items.map(({ id, label, count }) => (
        <div key={id ?? label} className="flex items-baseline justify-between gap-3">
          <dt className="min-w-0 [overflow-wrap:anywhere]">{label}</dt>
          <dd className="shrink-0 font-semibold tabular-nums text-slate-800">{numbers.format(count)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CareOverviewPanel() {
  const [period, setPeriod] = useState<Period>(month);
  const [mode, setMode] = useState("month");
  const [datesDraft, setDatesDraft] = useState({ from: "", to: "" });
  const [result, setResult] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setError(false);
    void api.get<Overview>("/api/student-development/care-overview", { params: period, signal: abort.signal, timeout: 15_000 })
      .then(({ data }) => { if (!abort.signal.aborted) setResult(data); })
      .catch(() => { if (!abort.signal.aborted) setError(true); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [period, attempt]);

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (datesDraft.from && datesDraft.to && datesDraft.from <= datesDraft.to) setPeriod(datesDraft);
  }

  const formattedPeriod = result?.period.from && result.period.to
    ? `${dates.format(new Date(result.period.from))} ถึง ${dates.format(new Date(result.period.to))}`
    : "ทุกช่วงเวลา";

  return (
    <section aria-labelledby="care-overview-heading" className="space-y-4">
      <header className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <h2 id="care-overview-heading" className="text-lg font-semibold text-slate-950">ภาพรวมการดูแลนักศึกษา</h2>
          {result && !loading && !error ? (
            <p className="mt-1 text-sm text-slate-600" role="status">{formattedPeriod}</p>
          ) : null}
        </div>
        <form onSubmit={applyRange} className="grid min-w-0 grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
          <label className="col-span-2 block text-sm font-semibold text-slate-700 sm:min-w-36">
            <span className="sr-only">ช่วงรายงาน</span>
            <select className={dateInput} value={mode} onChange={(event) => {
              const next = event.target.value;
              setMode(next);
              if (next === "month" || next === "all") setPeriod({ period: next });
            }}>
              <option value="month">เดือนนี้</option>
              <option value="custom">เลือกวันที่</option>
              <option value="all">ทั้งหมด</option>
            </select>
          </label>
          {mode === "custom" ? (
            <>
              <label className="block min-w-0 text-sm font-semibold text-slate-700">จากวันที่
                <input className={`mt-1 ${dateInput}`} type="date" required value={datesDraft.from} max={datesDraft.to || undefined}
                  onChange={(event) => setDatesDraft({ ...datesDraft, from: event.target.value })} />
              </label>
              <label className="block min-w-0 text-sm font-semibold text-slate-700">ถึงวันที่
                <input className={`mt-1 ${dateInput}`} type="date" required value={datesDraft.to} min={datesDraft.from || undefined}
                  onChange={(event) => setDatesDraft({ ...datesDraft, to: event.target.value })} />
              </label>
              <button className={`${UI_BUTTON_SECONDARY} col-span-2 min-h-11`} type="submit">แสดงรายงาน</button>
            </>
          ) : null}
        </form>
      </header>
      {loading ? <InlineLoader variant="cards" rows={3} label="กำลังโหลดภาพรวมการดูแล" /> : error ? (
        <InlineAlert>
          โหลดภาพรวมการดูแลไม่สำเร็จ <button className="ml-2 font-semibold underline" type="button" onClick={() => setAttempt((n) => n + 1)}>ลองอีกครั้ง</button>
        </InlineAlert>
      ) : result ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 sm:[&>*:last-child]:col-span-2 xl:grid-cols-6 xl:[&>*]:col-span-2 xl:[&>*:nth-child(n+4)]:col-span-3">
            <MetricCard icon={ClipboardList} label="ส่งต่อจากแบบสอบถาม"
              value={numbers.format(result.surveys.reduce((sum, survey) => sum + survey.count, 0))}
              subtitle={result.surveys.length === 0 ? "ไม่มีเคสในช่วงนี้" : undefined}
              details={result.surveys.length > 0 ? <MetricDetails items={result.surveys.map(({ id, title, count }) => ({ id, label: title, count }))} /> : undefined}
            />
            <MetricCard icon={ArrowRightLeft} tone="slate" label="อาจารย์ส่งต่อ (ทุกหน่วย)"
              value={numbers.format(result.senders.advisor + result.senders.instructor + result.senders.unknown)}
              subtitle="รวมที่ส่งไปทีมสุขภาพจิต"
              details={<MetricDetails items={[
                { label: "อาจารย์ที่ปรึกษา", count: result.senders.advisor },
                { label: "อาจารย์ผู้สอน", count: result.senders.instructor },
                ...(result.senders.unknown > 0 ? [{ label: "รายการย้อนหลังที่จำแนกไม่ได้", count: result.senders.unknown }] : []),
              ]} />}
            />
            <MetricCard icon={MessageSquare} tone="slate" label="คำขอปรึกษาอาจารย์ผู้สอน"
              value={numbers.format(result.instructorConsultations)}
              details={result.unclassifiedConsultations > 0 ? <MetricDetails items={[
                { label: "รายการย้อนหลังที่จำแนกไม่ได้", count: result.unclassifiedConsultations },
              ]} /> : undefined}
            />
            <MetricCard icon={HeartHandshake} label="พบผู้เชี่ยวชาญ"
              value={numbers.format(result.specialist.referral + result.specialist.direct + result.specialist.identifiedChat)}
              details={<MetricDetails items={[
                { label: "เคสส่งต่อ", count: result.specialist.referral },
                { label: "นักศึกษาขอโดยตรง", count: result.specialist.direct },
                { label: "แชทระบุตัวตนที่รับแล้ว", count: result.specialist.identifiedChat },
              ]} />}
            />
            <MetricCard icon={Hospital} tone="slate" label="ส่งต่อโรงพยาบาล"
              value={numbers.format(result.hospital.case + result.hospital.chat)}
              details={<MetricDetails items={[
                { label: "เคสผู้เชี่ยวชาญ", count: result.hospital.case },
                { label: "แชทระบุตัวตน", count: result.hospital.chat },
              ]} />}
            />
          </div>
          <p className="text-xs leading-5 text-slate-600">รายการเดียวอาจนับในหลายหัวข้อ</p>
        </>
      ) : null}
    </section>
  );
}
