"use client";

import { useState, type FormEvent } from "react";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import type { ConversationMatter, ConversationOrigin } from "@/lib/conversation-matters";
import { localDateInputValue } from "@/lib/schedule-datetime";
import { UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

const UNREACHED = "ยังติดต่อไม่ได้";
const CONTACT_TYPES = ["พบตัว", "โทรศัพท์", "ออนไลน์", UNREACHED] as const;
const FIELD = "w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500";

/** รายการเรื่องที่ค้างให้เลือกปิดพร้อมกัน */
export function MatterChecklist({ legend, matters, selected, onToggle, disabled }: {
  legend: string;
  matters: ConversationMatter[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-2 text-sm font-bold text-slate-700">{legend}</legend>
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {matters.map((matter) => (
          <label key={matter.id} className="flex cursor-pointer items-start gap-3 px-3 py-3 hover:bg-slate-50">
            <AnimatedCheckbox checked={selected.has(matter.id)} onChange={() => onToggle(matter.id)} />
            <span className="min-w-0">
              <span className="line-clamp-2 text-sm text-slate-900 [overflow-wrap:anywhere]">{matter.label}</span>
              <span className="mt-0.5 block text-xs text-slate-600">{matter.detail}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function useMatterSelection(initial?: string) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(initial ? [initial] : []));
  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  return [selected, toggle] as const;
}

type DialogProps = {
  studentId: string;
  studentName: string;
  matters: ConversationMatter[];
  origin?: ConversationOrigin;
  onClose: () => void;
  onSaved: (message: string) => void;
  /** ข้อมูลเปลี่ยนระหว่างเปิดฟอร์ม ให้โหลดรายการใหม่โดยไม่ปิดฟอร์ม */
  onStale: () => void;
};

/** ที่เดียวสำหรับจดการพูดคุยกับนักศึกษาในที่ปรึกษา และเลือกว่าการคุยครั้งนี้จบเรื่องไหน */
export function ConversationRecordDialog({ studentId, studentName, matters, origin, onClose, onSaved, onStale }: DialogProps) {
  const today = localDateInputValue();
  const [contactType, setContactType] = useState<(typeof CONTACT_TYPES)[number] | null>(null);
  const [careDate, setCareDate] = useState(today);
  const [note, setNote] = useState("");
  const [selected, toggle] = useMatterSelection(origin?.id);
  const [reporterNote, setReporterNote] = useState("");
  const [studentNote, setStudentNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const unreached = contactType === UNREACHED;
  const closing = unreached ? [] : matters.filter(({ id }) => selected.has(id));
  const reporters = [...new Set(closing.flatMap(({ reporter }) => reporter ?? []))];
  const repliesToStudent = closing.some(({ kind }) => kind === "consultation");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (!contactType || !note.trim()) {
      setError("กรุณาเลือกช่องทางและเขียนสรุปการพูดคุย");
      return;
    }
    if (!careDate || careDate > today) {
      setError("กรุณาเลือกวันที่คุย ไม่เกินวันนี้");
      return;
    }
    setSaving(true);
    setError("");
    const idsOf = (kind: ConversationMatter["kind"]) => closing.filter((matter) => matter.kind === kind).map(({ id }) => id);
    try {
      await api.post(`/api/advisor/students/${encodeURIComponent(studentId)}/care-records`, {
        contactType,
        note: note.trim(),
        careDate: careDate === today ? undefined : careDate,
        closeAlertIds: idsOf("alert"),
        closeConsultationIds: idsOf("consultation"),
        reporterNote: reporters.length ? reporterNote.trim() || undefined : undefined,
        studentNote: repliesToStudent ? studentNote.trim() || undefined : undefined,
      });
      onSaved(unreached
        ? "บันทึกแล้ว ยังต้องติดตามต่อ"
        : closing.length
          ? `บันทึกแล้ว ปิด ${closing.length.toLocaleString("th-TH")} เรื่อง`
          : "บันทึกแล้ว ดูได้ในประวัตินักศึกษา");
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
      setSaving(false);
      if ((saveError as { response?: { status?: number } }).response?.status === 409) onStale();
    }
  };

  return (
    <AppDialogShell labelledBy="conversation-title" onEscape={saving ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId="conversation-title" title="บันทึกการพูดคุย" subtitle={studentName} onClose={onClose} busy={saving} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          <fieldset>
            <legend className="mb-2 text-sm font-bold text-slate-700">ติดต่อทาง</legend>
            <div className="grid grid-cols-2 gap-2">
              {CONTACT_TYPES.map((option) => (
                <label key={option} className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-3 text-sm font-semibold text-slate-900 hover:bg-slate-50 has-[:checked]:border-[#0057A8] has-[:checked]:bg-blue-50">
                  <input
                    type="radio" name="contact-type" value={option} checked={contactType === option}
                    onChange={() => setContactType(option)} className="size-4 shrink-0 accent-[#0057A8]"
                  />
                  {option}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="space-y-1">
            <label htmlFor="conversation-note" className="text-sm font-bold text-slate-700">{unreached ? "ลองติดต่ออย่างไร" : "สรุปการพูดคุย"}</label>
            <textarea
              id="conversation-note" rows={4} maxLength={4000} value={note} onChange={(event) => setNote(event.target.value)}
              placeholder={unreached ? "เช่น โทร 2 ครั้งไม่รับสาย จะลองใหม่พรุ่งนี้" : "คุยเรื่องใด และจะทำอะไรต่อ"} className={FIELD}
            />
            <p className="text-xs text-slate-600">เก็บในประวัติการดูแล ไม่ส่งถึงนักศึกษาหรือผู้แจ้ง</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <label htmlFor="conversation-date" className="text-sm font-bold text-slate-700">วันที่คุย</label>
            <input
              id="conversation-date" type="date" max={today} value={careDate} onChange={(event) => setCareDate(event.target.value)}
              className="min-h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          {matters.length && !unreached ? (
            <MatterChecklist legend="การคุยครั้งนี้จบเรื่องไหนบ้าง" matters={matters} selected={selected} onToggle={toggle} disabled={saving} />
          ) : null}
          {reporters.length ? (
            <div className="space-y-1">
              <label htmlFor="conversation-reporter-note" className="text-sm font-bold text-slate-700">ข้อความถึงผู้แจ้ง (ไม่บังคับ)</label>
              <textarea
                id="conversation-reporter-note" rows={2} maxLength={2000} value={reporterNote}
                onChange={(event) => setReporterNote(event.target.value)} className={FIELD}
              />
              <p className="text-xs text-slate-600">{reporters.join(", ")} จะเห็นข้อความนี้ ถ้าเว้นว่างจะเห็นว่า “พูดคุยและติดตามแล้ว”</p>
            </div>
          ) : null}
          {repliesToStudent ? (
            <div className="space-y-1">
              <label htmlFor="conversation-student-note" className="text-sm font-bold text-slate-700">ข้อความถึงนักศึกษา (ไม่บังคับ)</label>
              <textarea
                id="conversation-student-note" rows={2} maxLength={2000} value={studentNote}
                onChange={(event) => setStudentNote(event.target.value)} className={FIELD}
              />
              <p className="text-xs text-slate-600">นักศึกษาจะเห็นข้อความนี้ในคำขอปรึกษา</p>
            </div>
          ) : null}
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <DialogActions saving={saving} onClose={onClose} />
      </form>
    </AppDialogShell>
  );
}

function DialogActions({ saving, onClose }: { saving: boolean; onClose: () => void }) {
  return (
    <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
      <button type="button" onClick={onClose} disabled={saving} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
      <button type="submit" disabled={saving} className={UI_DIALOG_PRIMARY}>
        <ConfirmSubmitLabel busy={saving}>บันทึก</ConfirmSubmitLabel>
      </button>
    </div>
  );
}

/**
 * ปิดเรื่องของนักศึกษาที่ไม่ได้อยู่ในที่ปรึกษา เช่น นักศึกษาที่ขอคุยกับอาจารย์ผู้สอน
 * ไม่มีสิทธิ์เขียนประวัติการดูแล จึงมีเพียงข้อความตอบกลับ
 */
export function ConversationReplyDialog({ studentName, origin, onClose, onSaved }: {
  studentName: string;
  origin: ConversationOrigin;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const toStudent = origin.kind === "consultation";

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (!toStudent && !note.trim()) {
      setError("กรุณาเขียนผลการติดตามถึงผู้แจ้ง");
      return;
    }
    setSaving(true);
    setError("");
    const id = encodeURIComponent(origin.id);
    try {
      if (toStudent) await api.patch(`/api/advisor/consultation-requests/${id}`, { status: "CLOSED", advisorNote: note.trim() || undefined });
      else await api.patch(`/api/alerts/${id}/close`, { resolutionNote: note.trim() });
      onSaved("บันทึกและปิดเรื่องแล้ว");
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
      setSaving(false);
    }
  };

  return (
    <AppDialogShell labelledBy="conversation-reply-title" onEscape={saving ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId="conversation-reply-title" title="บันทึกการพูดคุย" subtitle={studentName} onClose={onClose} busy={saving} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          <div className="space-y-1">
            <label htmlFor="conversation-reply" className="text-sm font-bold text-slate-700">
              {toStudent ? "ข้อความถึงนักศึกษา (ไม่บังคับ)" : "ข้อความถึงผู้แจ้ง"}
            </label>
            <textarea id="conversation-reply" rows={4} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} className={FIELD} />
            <p className="text-xs text-slate-600">
              {toStudent ? "นักศึกษาจะเห็นข้อความนี้" : "ผู้แจ้งจะเห็นข้อความนี้"} นักศึกษาคนนี้ไม่ได้อยู่ในที่ปรึกษาของคุณ จึงไม่มีประวัติการดูแลให้บันทึก
            </p>
          </div>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <DialogActions saving={saving} onClose={onClose} />
      </form>
    </AppDialogShell>
  );
}
