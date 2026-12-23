"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { UI_BUTTON_SECONDARY, UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";
import { buildSurveyScoreBands, type ScoreBandInput } from "@/lib/survey-scoring-rules-input";
import type { SurveyScoringRules, SurveyVersionSummary } from "@/types/survey";

type SurveyPublishVersionModalProps = {
  open: boolean;
  isGhq28: boolean;
  publishing: boolean;
  latestVersion: SurveyVersionSummary | null;
  onCancel: () => void;
  onConfirm: (rules: SurveyScoringRules | undefined) => Promise<string | null>;
};

type BandRow = ScoreBandInput & { id: number };
const MAX_BANDS = 20;
const riskOptions = { NORMAL: "ปกติ", MEDIUM: "ควรติดตาม", HIGH: "ควรขอคำปรึกษา" } as const;
const fieldClass = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-normal text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700";

export function SurveyPublishVersionModal({
  open, isGhq28, publishing, latestVersion, onCancel, onConfirm,
}: SurveyPublishVersionModalProps) {
  const headingId = useId();
  const nextId = useRef(0);
  const [rows, setRows] = useState<BandRow[]>([]);
  const [error, setError] = useState<{ message: string; index?: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const rules = latestVersion?.scoringRules;
    setRows((rules?.scoreBands ?? []).map((band, id) => ({ ...band, id, min: String(band.min), max: String(band.max) })));
    nextId.current = rules?.scoreBands?.length ?? 0;
    setError(null);
  }, [open, latestVersion]);

  if (!open) return null;

  const updateRow = (id: number, change: Partial<ScoreBandInput>) => {
    setRows((current) => current.map((row) => row.id === id ? { ...row, ...change } : row));
    setError(null);
  };

  const handleConfirm = async () => {
    setError(null);
    const bands = buildSurveyScoreBands(rows);
    if ("error" in bands) {
      setError({ message: bands.error, index: bands.index });
      const rowId = `${headingId}-band-${rows[bands.index].id}`;
      window.requestAnimationFrame(() => document.getElementById(rowId)?.focus());
      return;
    }
    const existing = latestVersion?.scoringRules;
    // คงค่าเดิมของเวอร์ชันไว้เมื่อแก้เฉพาะช่วงคะแนน
    const scoringRules = bands.bands.length || existing
      ? {
        maxScore: existing?.maxScore,
        riskCutoffs: isGhq28 ? undefined : existing?.riskCutoffs,
        note: existing?.note,
        scoreBands: bands.bands,
      }
      : undefined;
    const failure = await onConfirm(scoringRules);
    if (failure) setError({ message: failure });
  };

  return (
    <AppDialogShell labelledBy={headingId} panelClassName="max-w-2xl" onEscape={publishing ? undefined : onCancel}>
      <AppDialogHeader titleId={headingId} title="เกณฑ์คะแนน" subtitle="เผยแพร่เกณฑ์สำหรับรอบใหม่"
        onClose={onCancel} busy={publishing} />

      <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
          <fieldset disabled={publishing} className="min-w-0 space-y-3">
            <legend className="text-sm font-semibold text-slate-950">เกณฑ์ตามคะแนนรวม</legend>
            <p className="text-sm text-slate-600">
              {isGhq28
                ? "คะแนนนอกช่วงใช้เกณฑ์เดิมของ GHQ-28"
                : latestVersion?.scoringRules?.riskCutoffs
                  ? "คะแนนนอกช่วงใช้เกณฑ์เดิม"
                  : "คะแนนที่ไม่อยู่ในช่วงใดจะแสดงเป็นคะแนนอย่างเดียว ไม่จัดระดับและไม่แจ้งเตือน"}
            </p>
            <div className="divide-y divide-slate-200">
              {rows.map((row, index) => (
                <div key={row.id} id={`${headingId}-band-${row.id}`} tabIndex={-1} role="group" aria-label={`ช่วงคะแนนที่ ${index + 1}`} className="space-y-2 py-3 first:pt-1">
                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.75rem] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_4.25rem_4.25rem_8rem_2.75rem]">
                    <label className="col-span-3 min-w-0 text-xs font-semibold text-slate-700 sm:col-span-1">
                      ชื่อผล
                      <input className={fieldClass} maxLength={120} value={row.label} onChange={(event) => updateRow(row.id, { label: event.target.value })} />
                    </label>
                    <label className="min-w-0 text-xs font-semibold text-slate-700">
                      จาก
                      <input type="number" step={1} className={fieldClass} value={row.min} onChange={(event) => updateRow(row.id, { min: event.target.value })} />
                    </label>
                    <label className="min-w-0 text-xs font-semibold text-slate-700">
                      ถึง
                      <input type="number" step={1} className={fieldClass} value={row.max} onChange={(event) => updateRow(row.id, { max: event.target.value })} />
                    </label>
                    <label className="order-last col-span-3 min-w-0 text-xs font-semibold text-slate-700 sm:order-none sm:col-span-1">
                      ระดับติดตาม
                      <select className={fieldClass} value={row.riskLevel}
                        onChange={(event) => updateRow(row.id, { riskLevel: event.target.value as ScoreBandInput["riskLevel"] })}>
                        {Object.entries(riskOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </label>
                    <button type="button" className="grid size-11 place-items-center rounded-lg text-slate-600 hover:bg-red-50 hover:text-red-700 focus-visible:outline focus-visible:outline-2"
                      aria-label={`ลบช่วงคะแนนที่ ${index + 1}`} onClick={() => { setRows((current) => current.filter(({ id }) => id !== row.id)); setError(null); }}>
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </div>
                  {error?.index === index ? <InlineAlert>{error.message}</InlineAlert> : null}
                </div>
              ))}
            </div>
            <button type="button" className={`${UI_BUTTON_SECONDARY} min-h-11`} disabled={rows.length >= MAX_BANDS}
              onClick={() => {
                const id = nextId.current++;
                setRows((current) => [...current, { id, label: "", min: "", max: "", riskLevel: "NORMAL" }]);
                setError(null);
              }}>
              <Plus className="size-4" aria-hidden /> เพิ่มช่วงคะแนน
            </button>
          </fieldset>
        {error && error.index === undefined ? <div className="mt-3"><InlineAlert>{error.message}</InlineAlert></div> : null}
      </div>

      <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-4 sm:px-6">
        <button type="button" className={UI_DIALOG_CANCEL} onClick={onCancel} disabled={publishing}>ยกเลิก</button>
        <button type="button" className={UI_DIALOG_PRIMARY} onClick={() => void handleConfirm()} disabled={publishing}>
          <ConfirmSubmitLabel busy={publishing}>บันทึกและเผยแพร่</ConfirmSubmitLabel>
        </button>
      </footer>
    </AppDialogShell>
  );
}
