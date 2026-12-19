"use client";

import { useId, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { roleLabelMap } from "@/lib/roles";
import {
  evaluationDraftSchema, evaluationRoles, evaluationScheduleSchema, evaluationThaiTimestamp,
  type EvaluationDraft, type EvaluationListItem,
} from "@/lib/service-evaluation";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

const fieldClass = "mt-2 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-normal text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700";
const draftEndpoint = "/api/student-development/service-evaluations";
const emptyDraft: EvaluationDraft = { title: "", description: "", questions: [""], audienceRoles: ["STUDENT"], collectComment: false };

export function EvaluationEditor({ item, onBack, onSaved }: { item: EvaluationListItem | null; onBack: () => void; onSaved: () => void }) {
  const [draft, setDraft] = useState<EvaluationDraft>(() => item ? {
    title: item.title, description: item.description, questions: item.questions, audienceRoles: item.audienceRoles, collectComment: item.collectComment,
  } : emptyDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const parsed = evaluationDraftSchema.safeParse(draft);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "กรุณาตรวจข้อมูลแบบประเมิน");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (item) await api.patch(`${draftEndpoint}/${encodeURIComponent(item.id)}`, { ...parsed.data, revision: item.revision });
      else await api.post(draftEndpoint, parsed.data);
      onSaved();
    } catch (failure) {
      setError(getApiErrorMessage(failure, "บันทึกฉบับร่างไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void save(event)} className="space-y-5" aria-busy={busy || undefined}>
      <h2 className="text-lg font-semibold text-slate-950">{item ? "แก้ไขฉบับร่าง" : "สร้างแบบประเมิน"}</h2>
      <fieldset disabled={busy} className="min-w-0 space-y-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <legend className="sr-only">รายละเอียดแบบประเมิน</legend>
        <label className="block text-sm font-semibold text-slate-900">
          ชื่อแบบประเมิน
          <input required maxLength={120} className={fieldClass} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
        </label>
        <label className="block text-sm font-semibold text-slate-900">
          คำอธิบาย <span className="font-normal text-slate-600">(ไม่บังคับ)</span>
          <textarea maxLength={700} rows={2} className={fieldClass} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
        </label>

        <fieldset className="min-w-0 border-t border-slate-200 pt-4 [contain:inline-size]">
          <legend className="pr-2 text-sm font-semibold text-slate-900">บทบาทผู้ตอบ</legend>
          <div className="grid gap-x-4 sm:grid-cols-2 xl:grid-cols-3">
            {evaluationRoles.map((role) => (
              <label key={role} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-slate-800">
                <AnimatedCheckbox checked={draft.audienceRoles.includes(role)} onChange={(event) => setDraft({
                  ...draft, audienceRoles: event.target.checked ? [...draft.audienceRoles, role] : draft.audienceRoles.filter((value) => value !== role),
                })} />
                {roleLabelMap[role]}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="min-w-0 space-y-3 border-t border-slate-200 pt-4">
          <legend className="pr-2 text-sm font-semibold text-slate-900">คำถามให้คะแนน</legend>
          <p className="text-sm text-slate-600">ทุกข้อใช้คะแนน 0 (น้อยมาก) ถึง 5 (มากที่สุด)</p>
          {draft.questions.map((question, index) => (
            <div key={index} className="flex items-end gap-2">
              <label className="min-w-0 flex-1 text-sm font-medium text-slate-900">
                คำถามข้อ {index + 1}
                <input required maxLength={240} value={question} className={fieldClass} onChange={(event) => setDraft({
                  ...draft, questions: draft.questions.map((value, i) => i === index ? event.target.value : value),
                })} />
              </label>
              <button type="button" aria-label={`ลบคำถามข้อ ${index + 1}`} disabled={draft.questions.length === 1}
                className="grid size-11 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 disabled:opacity-50"
                onClick={() => setDraft({ ...draft, questions: draft.questions.filter((_, i) => i !== index) })}>
                <Trash2 className="size-4" aria-hidden />
              </button>
            </div>
          ))}
          <button type="button" className={UI_BUTTON_SECONDARY} disabled={draft.questions.length >= 20}
            onClick={() => setDraft({ ...draft, questions: [...draft.questions, ""] })}>
            <Plus className="size-4" aria-hidden /> เพิ่มคำถาม
          </button>
        </fieldset>

        <label className="flex min-h-11 cursor-pointer items-center gap-3 border-t border-slate-200 pt-3 text-sm font-medium text-slate-900">
          <AnimatedCheckbox checked={draft.collectComment} onChange={(event) => setDraft({ ...draft, collectComment: event.target.checked })} />
          <span>เพิ่มช่องความคิดเห็นท้ายแบบประเมิน <span className="font-normal text-slate-600">(ผู้ตอบเว้นว่างได้)</span></span>
        </label>
      </fieldset>

      {error ? <InlineAlert>{error}</InlineAlert> : null}
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" className={UI_BUTTON_SECONDARY} onClick={onBack} disabled={busy}>ยกเลิก</button>
        <button type="submit" className={UI_BUTTON_PRIMARY} disabled={busy}>{busy ? "กำลังบันทึก…" : "บันทึกฉบับร่าง"}</button>
      </div>
    </form>
  );
}

export function EvaluationPublishDialog({ item, onCancel, onSaved }: { item: EvaluationListItem; onCancel: () => void; onSaved: () => void }) {
  const prefix = useId();
  const [scheduled, setScheduled] = useState(false);
  const [opensAt, setOpensAt] = useState("");
  const [closesAt, setClosesAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const parsed = evaluationScheduleSchema.safeParse({
      opensAt: scheduled ? evaluationThaiTimestamp(opensAt) : undefined,
      closesAt: evaluationThaiTimestamp(closesAt),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.code === "custom" ? "เวลาปิดรับต้องอยู่หลังเวลาเปิดรับ" : "กรุณาตรวจสอบวันเวลาเปิดและปิดรับ");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.patch(`${draftEndpoint}/${encodeURIComponent(item.id)}/status`, { action: "publish", revision: item.revision, ...parsed.data });
      onSaved();
    } catch (failure) {
      setError(getApiErrorMessage(failure, "เปิดรับคำตอบไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppDialogShell labelledBy={`${prefix}-title`} panelClassName="max-w-lg" onEscape={busy ? undefined : onCancel}>
      <AppDialogHeader titleId={`${prefix}-title`} title="เปิดรับคำตอบ" subtitle={item.title} onClose={onCancel} busy={busy} />
      <form onSubmit={(event) => void save(event)} className="min-h-0 overflow-y-auto" aria-busy={busy || undefined}>
        <fieldset disabled={busy} className="min-w-0 space-y-4 px-5 py-4 sm:px-6">
          <legend className="sr-only">กำหนดเวลาเปิดและปิดรับ</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-800">
            <label className="flex min-h-11 items-center gap-2"><input type="radio" name={`${prefix}-mode`} checked={!scheduled} onChange={() => setScheduled(false)} /> เปิดทันที</label>
            <label className="flex min-h-11 items-center gap-2"><input type="radio" name={`${prefix}-mode`} checked={scheduled} onChange={() => setScheduled(true)} /> ตั้งเวลาเปิด</label>
          </div>
          {scheduled ? (
            <label className="block text-sm font-semibold text-slate-900">วันเวลาเปิดรับ
              <input type="datetime-local" required className={fieldClass} value={opensAt} onChange={(event) => setOpensAt(event.target.value)} />
            </label>
          ) : null}
          <label className="block text-sm font-semibold text-slate-900">วันเวลาปิดรับ <span className="font-normal text-slate-600">(ไม่บังคับ)</span>
            <input type="datetime-local" className={fieldClass} value={closesAt} onChange={(event) => setClosesAt(event.target.value)} />
          </label>
          <p className="text-sm leading-6 text-slate-600">ใช้เวลาไทย (UTC+7) เมื่อเริ่มเปิดรับแล้วจะล็อกคำถามและบทบาทผู้ตอบ</p>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </fieldset>
        <div className="flex flex-wrap justify-center gap-2 border-t border-slate-200 px-5 py-3 sm:px-6">
          <button type="button" className={UI_DIALOG_CANCEL} disabled={busy} onClick={onCancel}>ยกเลิก</button>
          <button type="submit" className={UI_DIALOG_PRIMARY} disabled={busy}>{busy ? "กำลังบันทึก…" : scheduled ? "บันทึกกำหนดการ" : "เปิดรับทันที"}</button>
        </div>
      </form>
    </AppDialogShell>
  );
}
