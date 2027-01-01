"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CARE_CHOICE, CARE_LEGEND, CARE_RADIO, CARE_TEXTAREA, CareLevelFields, type CareRound } from "@/components/care-level-fields";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { CALL_CONTACT, UNREACHED_CONTACT, type CareFollowUp } from "@/lib/care-entries";
import { missingCareField, type CareEntryForm, type CareEntryKind } from "@/lib/care-entry-form";
import { CARE_ACTIVITY_LABELS, CARE_PROGRESS_LABELS, type CareActivityType, type CareProgress } from "@/lib/care-record";
import { formatMhCareNotePayload } from "@/lib/clinical-note-display";
import { formatThaiDate } from "@/lib/student-dashboard";
import { UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";
import type { MentalHealthCase } from "./types";

const KINDS: { value: CareEntryKind; label: string; hint: string }[] = [
  { value: "VISIT", label: "พบหรือให้คำปรึกษา", hint: "บันทึกแบบละเอียด" },
  { value: "CALL", label: "โทรหรือแชทถามอาการ", hint: "บันทึกสั้น ๆ ระหว่างนัด" },
  { value: "UNREACHED", label: "ติดต่อไม่ได้", hint: "กำหนดติดตามเดิมไม่เลื่อน" },
];
const INPUT = "mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900 outline-none focus:ring-2 focus:ring-blue-500 sm:text-sm";
const LABEL = "text-sm font-bold text-slate-700";
type TextField = Exclude<keyof CareEntryForm, "kind" | "sessionDate" | "activityType" | "progress">;
const TEXT_FIELDS: readonly TextField[] = ["subjective", "objective", "assessment", "plan", "confidentialNotes", "symptoms", "issue", "outcome", "note"];

/** บันทึกการดูแลหนึ่งครั้ง เลือกก่อนว่าพบ โทร หรือติดต่อไม่ได้ แล้วตั้งสีและรอบถัดไปในแบบเดียวกัน */
export function CareEntryDialog({ item, today, initialKind = null, previous, onClose, onSaved }: {
  item: MentalHealthCase;
  today: string;
  /** เลือกให้ล่วงหน้าเมื่อเปิดต่อจากนัดที่พบแล้ว */
  initialKind?: CareEntryKind | null;
  /** การติดตามล่าสุดที่มีประเด็น ใช้เติมให้และแสดงไว้อ้างอิง */
  previous?: CareFollowUp;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const id = useId();
  const current: CareRound = { level: item.careLevel ?? null, days: item.followUpDays ?? null };
  const [form, setForm] = useState<CareEntryForm>({
    kind: initialKind, sessionDate: today, activityType: "COUNSELING", progress: "",
    subjective: "", objective: "", assessment: "", plan: "", confidentialNotes: "", symptoms: "", issue: previous?.issue ?? "", outcome: "", note: "",
  });
  const [round, setRound] = useState(current);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // กันกดส่งซ้ำก่อนปุ่มถูกปิด ซึ่งจะได้บันทึกซ้ำสองรายการ
  const submitting = useRef(false);
  const { kind } = form;
  const change = (patch: Partial<CareEntryForm>) => { setForm((value) => ({ ...value, ...patch })); setError(""); };

  const chooseKind = (next: CareEntryKind) => {
    change({ kind: next });
    if (next === "UNREACHED" && round.level === "GREEN") setRound({ level: null, days: null });
  };
  const requestClose = () => {
    if (saving) return;
    const typed = TEXT_FIELDS.some((field) => form[field].trim() && !(field === "issue" && form.issue === previous?.issue));
    if (typed) setConfirmDiscard(true); else onClose();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) return;
    const missing = missingCareField(form, round.level, today);
    if (missing) return setError(missing);
    submitting.current = true;
    setSaving(true);
    setError("");
    const shared = { careLevel: round.level, followUpDays: round.days, outcome: form.outcome.trim() };
    try {
      if (kind === "VISIT") {
        await api.post("/api/mental-health/care-records", {
          studentId: item.studentId, referralId: item.referralId, sessionDate: form.sessionDate, activityType: form.activityType,
          progress: form.progress || undefined, ...formatMhCareNotePayload(form),
          confidentialNotes: form.confidentialNotes.trim() || undefined, followUp: shared,
        });
      } else {
        await api.post(`/api/mental-health/referrals/${encodeURIComponent(item.referralId)}/follow-ups`, {
          ...shared, contactType: kind === "CALL" ? CALL_CONTACT : UNREACHED_CONTACT, note: form.note.trim() || undefined,
          ...(kind === "CALL" ? { symptoms: form.symptoms.trim(), issue: form.issue.trim() } : {}),
        });
      }
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ ข้อความยังอยู่ครบ กรุณาลองอีกครั้ง"));
      submitting.current = false;
      setSaving(false);
      return;
    }
    onClose();
    await onSaved();
  };

  const text = (field: TextField, label: string, { rows = 2, max = 1000, placeholder, hint }: { rows?: number; max?: number; placeholder?: string; hint?: string } = {}) => (
    <div>
      <label htmlFor={`${id}-${field}`} className={LABEL}>{label}</label>
      {hint ? <p id={`${id}-${field}-hint`} className="mt-0.5 text-sm text-slate-600">{hint}</p> : null}
      <textarea
        id={`${id}-${field}`} rows={rows} maxLength={max} value={form[field]} placeholder={placeholder}
        onChange={(event) => change({ [field]: event.target.value })} aria-describedby={hint ? `${id}-${field}-hint` : undefined} className={CARE_TEXTAREA}
      />
    </div>
  );
  const optional = (field: TextField, label: string, hint: string, max: number) => (
    <details>
      <summary className="cursor-pointer py-3 text-sm font-semibold text-slate-800">เพิ่ม{label} (ไม่บังคับ)</summary>
      <p id={`${id}-${field}-hint`} className="text-sm text-slate-600">{hint}</p>
      <textarea
        aria-label={label} rows={2} maxLength={max} value={form[field]} onChange={(event) => change({ [field]: event.target.value })}
        aria-describedby={`${id}-${field}-hint`} className={CARE_TEXTAREA}
      />
    </details>
  );

  return (
    <>
      <AppDialogShell labelledBy={`${id}-title`} onEscape={saving || confirmDiscard ? undefined : requestClose} panelClassName="max-w-2xl">
        <AppDialogHeader titleId={`${id}-title`} title="บันทึกการดูแล" subtitle={item.name} onClose={requestClose} busy={saving} />
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          {/* fieldset เลื่อนเองไม่ได้ในกรอบ flex จึงให้ div เป็นกรอบเลื่อน */}
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-5 sm:p-6">
          <fieldset disabled={saving} className="min-w-0 space-y-5">
            <fieldset>
              <legend className={CARE_LEGEND}>ครั้งนี้ทำอะไร</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {KINDS.map(({ value, label, hint }) => (
                  <label key={value} className={CARE_CHOICE}>
                    <input type="radio" name={`${id}-kind`} checked={kind === value} onChange={() => chooseKind(value)} className={CARE_RADIO} />
                    <span>
                      <span className="block font-semibold text-slate-900">{label}</span>
                      <span className="block text-xs text-slate-600">{hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            {kind === "VISIT" ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className={LABEL}>วันที่พบ</span>
                    <input type="date" max={today} value={form.sessionDate} onChange={(event) => change({ sessionDate: event.target.value })} className={INPUT} />
                  </label>
                  <label className="block">
                    <span className={LABEL}>รูปแบบ</span>
                    <select value={form.activityType} onChange={(event) => change({ activityType: event.target.value as CareActivityType })} className={INPUT}>
                      {Object.entries(CARE_ACTIVITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                </div>
                {text("subjective", "นักศึกษาเล่าอะไร", { rows: 3, max: 1200, placeholder: "ความรู้สึก อาการ หรือสิ่งที่กังวล" })}
                {text("objective", "สิ่งที่คุณสังเกต", { max: 1200, placeholder: "สีหน้า ท่าทาง การพูดคุย" })}
                {text("assessment", "สรุปของคุณ", { max: 1200, placeholder: "ประเด็นหลักและความเสี่ยง" })}
                <fieldset>
                  <legend className={CARE_LEGEND}>อาการเทียบกับครั้งก่อน (ไม่บังคับ)</legend>
                  <div className="grid gap-2 sm:grid-cols-4">
                    {(["", ...Object.keys(CARE_PROGRESS_LABELS)] as (CareProgress | "")[]).map((value) => (
                      <label key={value} className={CARE_CHOICE}>
                        <input type="radio" name={`${id}-progress`} checked={form.progress === value} onChange={() => change({ progress: value })} className={CARE_RADIO} />
                        <span className="font-semibold text-slate-900">{value ? CARE_PROGRESS_LABELS[value] : "ไม่ระบุ"}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                {text("plan", "แผนต่อไป", { max: 3900, placeholder: "นัดครั้งถัดไป หรือสิ่งที่แนะนำ" })}
                {optional("confidentialNotes", "บันทึกลับ", "เห็นเฉพาะผู้เชี่ยวชาญที่ดูแลเคสนี้ และไม่อยู่ในเอกสารที่พิมพ์", 4000)}
                {text("outcome", "สรุปสั้นให้งานพัฒนานักศึกษา", { placeholder: "เช่น มาตามนัด อาการดีขึ้น", hint: "งานพัฒนานักศึกษาเห็นเฉพาะข้อความนี้ สี และวันที่พบ" })}
              </>
            ) : null}

            {kind === "CALL" ? (
              <>
                {previous ? (
                  <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-800 [overflow-wrap:anywhere]">
                    <p className="text-xs font-semibold text-slate-600">ครั้งก่อน {formatThaiDate(previous.createdAt)}</p>
                    {previous.symptoms ? <p className="mt-1">อาการ: {previous.symptoms}</p> : null}
                    {previous.outcome ? <p>ผลลัพธ์: {previous.outcome}</p> : null}
                  </div>
                ) : null}
                <p className="text-sm text-slate-700">งานพัฒนานักศึกษาเห็นอาการ ประเด็น และผลลัพธ์ในหน้าติดตามเคส</p>
                {text("symptoms", "อาการ")}
                {text("issue", "ประเด็นติดตาม")}
              </>
            ) : null}
            {kind === "CALL" || kind === "UNREACHED" ? (
              <>
                {text("outcome", "ผลลัพธ์", kind === "UNREACHED" ? { placeholder: "เช่น โทร 2 ครั้ง ไม่รับสาย", hint: "งานพัฒนานักศึกษาเห็นข้อความนี้ในหน้าติดตามเคส" } : {})}
                {optional("note", "บันทึกส่วนตัว", "เห็นเฉพาะคุณ และคนที่รับช่วงเคสนี้ต่อ", 2000)}
              </>
            ) : null}
            {kind ? <CareLevelFields name={id} value={round} current={current} unreached={kind === "UNREACHED"} onChange={(value) => { setRound(value); setError(""); }} /> : null}
          </fieldset>
          </div>
          {error ? <div className="shrink-0 px-5 pb-3 sm:px-6"><InlineAlert>{error}</InlineAlert></div> : null}
          <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
            <button type="button" onClick={requestClose} disabled={saving} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
            <button type="submit" disabled={saving || !kind} className={UI_DIALOG_PRIMARY}><ConfirmSubmitLabel busy={saving}>บันทึก</ConfirmSubmitLabel></button>
          </div>
        </form>
      </AppDialogShell>
      <ConfirmDialog
        open={confirmDiscard}
        title="ทิ้งข้อความที่เขียนไว้?"
        description="ข้อความในแบบนี้ยังไม่ได้บันทึก หากออกตอนนี้จะหายไป"
        confirmLabel="ทิ้งข้อความ"
        cancelLabel="เขียนต่อ"
        focusCancel
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={onClose}
      />
    </>
  );
}
