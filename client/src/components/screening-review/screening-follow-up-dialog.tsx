"use client";

import { useState, type FormEvent } from "react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";
import type { ScreeningReviewItem } from "./screening-review-queue";

const UNREACHED = "ยังติดต่อไม่ได้";
const CONTACT_TYPES = ["พบตัว", "โทรศัพท์", "ออนไลน์", UNREACHED] as const;

/** บันทึกว่าได้ติดต่อนักศึกษาแล้วอย่างไร ใช้ร่วมกันทั้งอาจารย์และเจ้าหน้าที่ */
export function ScreeningFollowUpDialog({ basePath, item, onClose, onSaved, title = "บันทึกการติดตาม" }: {
  /** งานพัฒนานักศึกษาใช้ "บันทึกการติดต่อ" ให้ไม่ซ้ำกับการติดตามเคส */
  title?: string;
  basePath: string;
  item: Pick<ScreeningReviewItem, "responseId" | "studentName">;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [contactType, setContactType] = useState<(typeof CONTACT_TYPES)[number] | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (!contactType || !note.trim()) {
      setError("กรุณาเลือกช่องทางและระบุผลการติดตาม");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api.post(`${basePath}/${encodeURIComponent(item.responseId)}/follow-up`, { contactType, note: note.trim() });
      onSaved(contactType === UNREACHED
        ? `บันทึกแล้ว ยังต้องติดตาม ${item.studentName} ต่อ`
        : `บันทึกการติดตาม ${item.studentName} แล้ว`);
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกการติดตามไม่สำเร็จ กรุณาลองใหม่"));
      setSaving(false);
    }
  };

  return (
    <AppDialogShell labelledBy="screening-follow-up-title" onEscape={saving ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId="screening-follow-up-title" title={title} subtitle={item.studentName} onClose={onClose} busy={saving} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          <fieldset>
            <legend className="mb-2 text-sm font-bold text-slate-700">ติดต่อทาง</legend>
            <div className="grid grid-cols-2 gap-2">
              {CONTACT_TYPES.map((option) => (
                <label key={option} className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-3 text-sm font-semibold text-slate-900 hover:bg-slate-50 has-[:checked]:border-[#0057A8] has-[:checked]:bg-blue-50">
                  <input
                    type="radio" name="screening-contact" value={option} checked={contactType === option}
                    onChange={() => setContactType(option)} className="size-4 shrink-0 accent-[#0057A8]"
                  />
                  {option}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="space-y-1">
            <label htmlFor="screening-follow-up-note" className="text-sm font-bold text-slate-700">ผลการติดตาม</label>
            <textarea
              id="screening-follow-up-note" rows={4} maxLength={4000} value={note}
              onChange={(event) => setNote(event.target.value)} placeholder="พูดคุยเรื่องใด และจะทำอะไรต่อ"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
            />
            <p className="text-xs text-slate-600">บันทึกนี้อยู่ในประวัติการดูแลของนักศึกษา</p>
          </div>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
          <button type="button" onClick={onClose} disabled={saving} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
          <button type="submit" disabled={saving} className={UI_DIALOG_PRIMARY}>
            <ConfirmSubmitLabel busy={saving}>บันทึก</ConfirmSubmitLabel>
          </button>
        </div>
      </form>
    </AppDialogShell>
  );
}
