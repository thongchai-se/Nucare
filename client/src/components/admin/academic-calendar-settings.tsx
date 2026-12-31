"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CalendarRange } from "lucide-react";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { UI_BUTTON_PRIMARY } from "@/lib/ui-classes";

const ENDPOINT = "/api/admin/system/academic-calendar";
const TERMS = [
  { key: "first", label: "ภาคต้นเริ่ม" },
  { key: "second", label: "ภาคปลายเริ่ม" },
  { key: "summer", label: "ภาคฤดูร้อนเริ่ม" },
] as const;

const labelClass = "block text-xs font-semibold text-slate-600";
const inputClass =
  "mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums text-slate-800 shadow-sm focus:border-[#0057A8] focus:outline-none focus:ring-2 focus:ring-[#0057A8]/30";

type TermStarts = Record<(typeof TERMS)[number]["key"], string>;
type Calendar = { currentAcademicYear: number; years: Array<TermStarts & { academicYear: number; isSet: boolean }> };

/** ตั้งวันเริ่มภาคเรียนรายปี รายงานตามช่วงเวลาใช้วันที่ชุดนี้ */
export function AcademicCalendarSettings() {
  const { pushToast } = useDashboardToast();
  const [calendar, setCalendar] = useState<Calendar>();
  const [selected, setSelected] = useState<number>();
  const [draft, setDraft] = useState<Partial<TermStarts>>({});
  const [revision, setRevision] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError("");
    api.get<Calendar>(ENDPOINT, { signal: controller.signal })
      .then(({ data }) => setCalendar(data))
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setLoadError(getApiErrorMessage(cause, "โหลดวันเริ่มภาคเรียนไม่สำเร็จ"));
      });
    return () => controller.abort();
  }, [revision]);

  const academicYear = selected ?? calendar?.currentAcademicYear;
  const year = calendar?.years.find((item) => item.academicYear === academicYear);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!year || saving) return;
    const starts = Object.fromEntries(TERMS.map(({ key }) => [key, draft[key] ?? year[key]])) as TermStarts;
    if (Object.values(starts).some((value) => !value)) {
      setError("กรุณาเลือกวันที่ให้ครบทั้งสามภาค");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const { data } = await api.put<Calendar>(`${ENDPOINT}/${year.academicYear}`, starts);
      setCalendar(data);
      setDraft({});
      pushToast({ title: `บันทึกภาคเรียนปีการศึกษา ${year.academicYear} แล้ว`, tone: "success" });
    } catch (cause) {
      setError(getApiErrorMessage(cause, "บันทึกวันเริ่มภาคเรียนไม่สำเร็จ"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center gap-2">
        <CalendarRange className="h-5 w-5 text-[#0057A8]" aria-hidden />
        <h3 className="font-bold text-slate-800">ภาคเรียน</h3>
      </div>
      {loadError ? (
        <InlineAlert>
          {loadError} <button type="button" className="font-semibold underline" onClick={() => setRevision((previous) => previous + 1)}>ลองใหม่</button>
        </InlineAlert>
      ) : null}
      {!calendar && !loadError ? <InlineLoader variant="form" rows={1} label="กำลังโหลดวันเริ่มภาคเรียน" /> : null}
      {calendar && year ? (
        <form onSubmit={submit} noValidate>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="term-year" className={labelClass}>ปีการศึกษา</label>
              <select
                id="term-year" className={inputClass} disabled={saving} value={year.academicYear}
                onChange={(event) => { setSelected(Number(event.target.value)); setDraft({}); setError(""); }}
              >
                {calendar.years.map(({ academicYear: option }) => (
                  <option key={option} value={option}>{option}{option === calendar.currentAcademicYear ? " (ปัจจุบัน)" : ""}</option>
                ))}
              </select>
            </div>
            {TERMS.map(({ key, label }) => (
              <div key={key}>
                <label htmlFor={`term-${key}`} className={labelClass}>{label}</label>
                <input
                  id={`term-${key}`} type="date" required disabled={saving} value={draft[key] ?? year[key]} className={inputClass}
                  onChange={(event) => { setDraft((previous) => ({ ...previous, [key]: event.target.value })); setError(""); }}
                />
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-600">
            {year.isSet ? "" : `ปีการศึกษา ${year.academicYear} ยังไม่ได้ตั้ง วันที่ที่เห็นเป็นค่าเริ่มต้นของระบบ `}
            ภาคหนึ่งจบเมื่อภาคถัดไปเริ่ม ใช้แบ่งช่วงในรายงาน
          </p>
          <button type="submit" className={`${UI_BUTTON_PRIMARY} mt-4`} disabled={saving || Object.keys(draft).length === 0}>
            {saving ? <span className="loader h-4 w-4 text-white" aria-hidden="true" /> : null}
            บันทึกภาคเรียน
          </button>
          {error ? <InlineAlert className="mt-3">{error}</InlineAlert> : null}
        </form>
      ) : null}
    </section>
  );
}
