"use client";

import { useEffect, useState } from "react";
import { SETTINGS_INPUT, SETTINGS_LABEL, SettingsCard } from "@/components/admin/settings-card";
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

const labelClass = SETTINGS_LABEL;
const inputClass = `${SETTINGS_INPUT} tabular-nums`;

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

  const submit = async () => {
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
    <SettingsCard id="settings-calendar" title="ภาคเรียน" description="ภาคหนึ่งจบเมื่อภาคถัดไปเริ่ม ใช้แบ่งช่วงในรายงาน" error={error} onSubmit={() => void submit()}
      footer={
        <button type="submit" className={UI_BUTTON_PRIMARY} disabled={!year || saving || Object.keys(draft).length === 0}>
          {saving ? <span className="loader h-4 w-4 text-white" aria-hidden="true" /> : null}บันทึกภาคเรียน
        </button>
      }>
      {loadError ? (
        <InlineAlert>
          {loadError} <button type="button" className="font-semibold underline" onClick={() => setRevision((previous) => previous + 1)}>ลองใหม่</button>
        </InlineAlert>
      ) : null}
      {!calendar && !loadError ? <InlineLoader variant="form" rows={1} label="กำลังโหลดวันเริ่มภาคเรียน" /> : null}
      {calendar && year ? (
        <>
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
          {year.isSet ? null : <p className="mt-3 text-sm leading-6 text-slate-600">ปีการศึกษา {year.academicYear} ยังไม่ได้ตั้ง วันที่ที่เห็นเป็นค่าเริ่มต้นของระบบ</p>}
        </>
      ) : null}
    </SettingsCard>
  );
}
