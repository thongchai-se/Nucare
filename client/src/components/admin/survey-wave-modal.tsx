"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { SkeletonBlock, SkeletonRegion } from "@/components/ui/page-loader";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/api-error";
import { buildNextWaveDraft, prepareSurveyWaveSubmission, toDateTimeLocalValue, type SurveyWaveSubmission } from "@/lib/survey-schedule";
import { UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY, UI_DIALOG_SECONDARY } from "@/lib/ui-classes";
import type { Survey, SurveyWaveSummary } from "@/types/survey";

const fieldClass = "block min-h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-950 placeholder:text-slate-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700";
const labelClass = "min-w-0 space-y-1.5 text-sm font-semibold text-slate-700";
const modeClass = "flex min-h-11 cursor-pointer items-center gap-2 px-3 text-sm font-semibold text-slate-800";

export function SurveyWaveModal({ survey, onClose, onCreate }: {
  survey: Survey;
  onClose: () => void;
  onCreate: (payload: SurveyWaveSubmission) => Promise<void>;
}) {
  const id = useId();
  const [draft, setDraft] = useState({ label: "", opensAt: "", closesAt: "", termKey: "", openNow: true });
  const [lastOpensAt, setLastOpensAt] = useState<string | null>(null);
  const [loadingSuggestion, setLoadingSuggestion] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const frequency = survey.frequency ?? "ONE_SHOT";

  useEffect(() => {
    const controller = new AbortController();
    void api.get<{ waves: SurveyWaveSummary[] }>(`/api/student-development/surveys/${encodeURIComponent(survey.id)}/waves`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const previous = data.waves[0]?.opensAt ?? null;
        setLastOpensAt(previous);
        // ใส่ชื่อรอบให้ก่อน จะได้กดสร้างได้ทันที ส่วนวันเปิดปิดยังเป็นของผู้ใช้
        const { label } = buildNextWaveDraft({
          frequency, scheduleEvery: survey.scheduleEvery ?? null, scheduleUnit: survey.scheduleUnit ?? null,
          lastOpensAt: previous ? new Date(previous) : null,
        });
        setDraft((current) => (current.label ? current : { ...current, label }));
      })
      .catch(() => { /* ใช้วันที่ปัจจุบันเป็นค่าแนะนำเมื่ออ่านรอบก่อนหน้าไม่ได้ */ })
      .finally(() => { if (!controller.signal.aborted) setLoadingSuggestion(false); });
    return () => controller.abort();
  }, [frequency, survey.id, survey.scheduleEvery, survey.scheduleUnit]);

  const updateDraft = (change: Partial<typeof draft>) => {
    setDraft((current) => ({ ...current, ...change }));
    setError("");
  };

  const applySuggestion = () => {
    const now = new Date();
    const suggested = buildNextWaveDraft({
      frequency, scheduleEvery: survey.scheduleEvery ?? null, scheduleUnit: survey.scheduleUnit ?? null,
      lastOpensAt: lastOpensAt ? new Date(lastOpensAt) : null, now,
    });
    updateDraft({
      label: suggested.label,
      opensAt: toDateTimeLocalValue(suggested.opensAt),
      closesAt: toDateTimeLocalValue(suggested.closesAt),
      openNow: suggested.opensAt <= now,
    });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const result = prepareSurveyWaveSubmission(draft, frequency);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onCreate(result.payload);
    } catch (failure) {
      setError(getApiErrorMessage(failure, "สร้างรอบแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppDialogShell labelledBy={id} panelClassName="max-w-xl" zIndexClassName="z-[240]" onEscape={saving ? undefined : onClose}>
      <AppDialogHeader titleId={id} title="เปิดรอบใหม่" subtitle={survey.title} onClose={onClose} busy={saving} />
      <form noValidate onSubmit={submit} className="flex min-h-0 flex-col" aria-busy={saving}>
        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
          <fieldset disabled={saving} className="min-w-0 space-y-5">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:items-end">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  <label htmlFor={`${id}-name`} className="text-sm font-semibold text-slate-700">ชื่อรอบ</label>
                  {loadingSuggestion ? (
                    <SkeletonRegion label="กำลังโหลดค่าแนะนำรอบแบบสอบถาม">
                      <SkeletonBlock className="h-10 w-28" />
                    </SkeletonRegion>
                  ) : (
                    <button type="button" className={UI_DIALOG_SECONDARY} onClick={applySuggestion}>
                      เติมค่าแนะนำ
                    </button>
                  )}
                </div>
                <input id={`${id}-name`} type="text" required placeholder="เช่น รอบภาคเรียนที่ 1" maxLength={200}
                  value={draft.label} onChange={(event) => updateDraft({ label: event.target.value })} className={fieldClass} />
              </div>
              <label className={labelClass}>
                <span className="block sm:flex sm:min-h-10 sm:items-center">รหัสเทอม / รอบ</span>
                <input type="text" placeholder="เช่น 1/2569" maxLength={40} value={draft.termKey}
                  onChange={(event) => updateDraft({ termKey: event.target.value })} className={fieldClass} />
              </label>
            </div>

            <div className="border-t border-slate-200 pt-4">
              <fieldset className="min-w-0 space-y-3">
                <legend className="text-sm font-semibold text-slate-950">การเปิดรับคำตอบ</legend>
                <div className="flex flex-wrap gap-x-2 rounded-xl bg-slate-50">
                  <label className={modeClass}>
                    <input type="radio" name={`${id}-opening`} checked={draft.openNow}
                      onChange={() => updateDraft({ openNow: true })} className="size-4 shrink-0 accent-blue-700" />
                    เปิดทันที
                  </label>
                  <label className={modeClass}>
                    <input type="radio" name={`${id}-opening`} checked={!draft.openNow}
                      onChange={() => updateDraft({ openNow: false })} className="size-4 shrink-0 accent-blue-700" />
                    กำหนดเวลา
                  </label>
                </div>
                <div className={`grid min-w-0 gap-3 ${draft.openNow ? "" : "sm:grid-cols-2"}`}>
                  {!draft.openNow ? (
                    <label className={labelClass}>
                      <span className="block">วันเวลาเปิด</span>
                      <input type="datetime-local" required value={draft.opensAt}
                        onChange={(event) => updateDraft({ opensAt: event.target.value })} className={fieldClass} />
                    </label>
                  ) : null}
                  <label className={labelClass}>
                    <span className="block">วันเวลาปิด <span className="font-normal text-slate-600">(ว่างได้)</span></span>
                    <input type="datetime-local" value={draft.closesAt}
                      onChange={(event) => updateDraft({ closesAt: event.target.value })} className={fieldClass} />
                  </label>
                </div>
              </fieldset>
            </div>
          </fieldset>
          <p className="text-sm text-slate-700">นักศึกษาในกลุ่มเป้าหมายจะได้รับแจ้งในแอป และทางอีเมลถ้าระบบเปิดส่งอีเมลไว้</p>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <footer className="flex shrink-0 flex-wrap justify-center gap-2 border-t border-slate-200 px-5 py-4 sm:px-6">
          <button type="button" className={UI_DIALOG_CANCEL} disabled={saving} onClick={onClose}>ยกเลิก</button>
          <button type="submit" className={UI_DIALOG_PRIMARY} disabled={saving}>
            <ConfirmSubmitLabel busy={saving}>{draft.openNow ? "สร้างและเปิดรอบนี้" : "สร้างรอบ (ยังไม่เปิด)"}</ConfirmSubmitLabel>
          </button>
        </footer>
      </form>
    </AppDialogShell>
  );
}
