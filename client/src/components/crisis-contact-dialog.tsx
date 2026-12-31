"use client";

import { isAxiosError } from "axios";
import { useId, useState, type FormEvent } from "react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { CRISIS_OUTCOMES, type CrisisOutcome } from "@/lib/crisis-contact";
import { UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

const ESCALATE = "ESCALATE";
const choiceClass = "flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 px-4 py-3 hover:bg-slate-50 has-[:checked]:border-[#0057A8] has-[:checked]:bg-blue-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#0057A8]/40";

/** บันทึกผลหลังติดต่อนักศึกษาที่แชท AI แจ้งว่าต้องติดต่อโดยเร็ว ใช้ร่วมกันทั้งที่ปรึกษาและผู้เชี่ยวชาญ */
export function CrisisContactDialog({ studentId, studentName, detail, lastDetectedAt, escalate, onClose, onSaved, onStale }: {
  studentId: string;
  studentName: string;
  /** จำนวนครั้งและครั้งล่าสุดที่พบ */
  detail: string;
  lastDetectedAt: string;
  /** ขั้นต่อไปเมื่อต้องดูแลต่อ เปิดฟอร์มเดิมของแต่ละบทบาท */
  escalate?: { label: string; hint: string; onSelect: () => void };
  onClose: () => void;
  onSaved: (message: string) => void;
  /** มีคนบันทึกไปก่อน หรือแชทพบข้อความใหม่ ต้องโหลดข้อมูลใหม่ */
  onStale: (message: string) => void;
}) {
  const id = useId();
  const [outcome, setOutcome] = useState<CrisisOutcome | typeof ESCALATE | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const options = [...CRISIS_OUTCOMES, ...(escalate ? [{ value: ESCALATE, label: escalate.label, hint: escalate.hint } as const] : [])];

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (!outcome) {
      setError("กรุณาเลือกผลการติดต่อ");
      return;
    }
    if (outcome === ESCALATE) {
      escalate?.onSelect();
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api.post("/api/alerts/crisis-contacts", { studentId, outcome, lastDetectedAt });
      onSaved(outcome === "UNREACHABLE" ? "บันทึกแล้ว เรื่องนี้ยังรอติดต่อใหม่" : "บันทึกผลและปิดเรื่องแล้ว");
    } catch (saveError) {
      const message = getApiErrorMessage(saveError, "บันทึกผลการติดต่อไม่สำเร็จ กรุณาลองใหม่");
      if (isAxiosError(saveError) && saveError.response?.status === 409) {
        onStale(message);
        return;
      }
      setError(message);
      setSaving(false);
    }
  };

  return (
    <AppDialogShell labelledBy={`${id}-title`} onEscape={saving ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId={`${id}-title`} title="บันทึกผลการติดต่อ" subtitle={studentName} onClose={onClose} busy={saving} />
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          <p className="text-sm text-slate-700">แชท AI {detail}</p>
          <fieldset disabled={saving}>
            <legend className="mb-2 text-sm font-bold text-slate-700">ผลการติดต่อ</legend>
            <div className="space-y-2">
              {options.map(({ value, label, hint }) => (
                <label key={value} className={choiceClass}>
                  <input
                    type="radio" name={`${id}-outcome`} value={value} checked={outcome === value}
                    onChange={() => { setOutcome(value); setError(""); }} className="mt-0.5 size-4 shrink-0 accent-[#0057A8]"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-900">{label}</span>
                    <span className="mt-0.5 block text-xs text-slate-600">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="text-xs text-slate-600">ถ้าแชทพบข้อความแบบนี้อีก ระบบจะแจ้งใหม่ทันที</p>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
          <button type="button" onClick={onClose} disabled={saving} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
          <button type="submit" disabled={saving} className={UI_DIALOG_PRIMARY}>
            <ConfirmSubmitLabel busy={saving}>{outcome === ESCALATE ? "ต่อไป" : "บันทึก"}</ConfirmSubmitLabel>
          </button>
        </div>
      </form>
    </AppDialogShell>
  );
}
