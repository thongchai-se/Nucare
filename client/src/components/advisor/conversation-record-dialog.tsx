"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import {
  AFTER_TALK, FOLLOW_UP_CHOICES, followUpDaysOf, TALK_PROGRESS, type AfterTalk, type FollowUpDays, type RecordedAppointment, type TalkProgress,
} from "@/lib/advisor-follow-up";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import type { ConversationMatter, ConversationOrigin } from "@/lib/conversation-matters";
import { localDateInputValue } from "@/lib/schedule-datetime";
import { UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

const UNREACHED = "ยังติดต่อไม่ได้";
const CONTACT_TYPES = ["พบตัว", "โทรศัพท์", "ออนไลน์", UNREACHED] as const;
const CHOICE = "flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-3 text-sm font-semibold text-slate-900 hover:bg-slate-50 has-[:checked]:border-[#0057A8] has-[:checked]:bg-blue-50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60";
const RADIO = "size-4 shrink-0 accent-[#0057A8]";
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

type Option<T> = { value: T; label: string; hint?: string; disabled?: boolean };

/** คำถามที่เลือกได้ข้อเดียว ทุกคำถามในฟอร์มนี้หน้าตาเดียวกัน */
function ChoiceField<T extends string | number>({ name, legend, options, value, onChange, className }: {
  name: string; legend: string; options: readonly Option<T>[]; value: T | null; onChange: (value: T) => void; className: string;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-bold text-slate-700">{legend}</legend>
      <div className={`grid gap-2 ${className}`}>
        {options.map((option) => (
          <label key={option.value} className={CHOICE}>
            <input type="radio" name={name} checked={value === option.value} disabled={option.disabled} onChange={() => onChange(option.value)} className={RADIO} />
            <span>{option.label}{option.hint ? <span className="block text-xs font-normal text-slate-600">{option.hint}</span> : null}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type AppointmentOutcome = "TALKED" | "ABSENT";
/** นัดที่ถึงเวลาแล้วต้องรู้ก่อนว่าได้คุยหรือไม่ */
function OutcomeField({ appointment, value, onChange }: { appointment: RecordedAppointment; value: AppointmentOutcome; onChange: (value: AppointmentOutcome) => void }) {
  return (
    <ChoiceField
      name="appointment-outcome" legend="ได้คุยกันไหม" className="grid-cols-2" value={value} onChange={onChange}
      options={[{ value: "TALKED", label: "ได้คุยแล้ว" }, { value: "ABSENT", label: appointment.contactType === "โทรศัพท์" ? "โทรแล้วไม่รับ" : "นักศึกษาไม่มา" }]}
    />
  );
}
const saveAbsent = ({ requestId }: RecordedAppointment) =>
  api.patch(`/api/advisor/consultation-requests/${encodeURIComponent(requestId)}`, { status: "CANCELLED", noShow: true });
const ABSENT_SAVED = "บันทึกว่านักศึกษาไม่มาตามนัดแล้ว";

type DialogProps = {
  studentId: string;
  studentName: string;
  matters: ConversationMatter[];
  origin?: ConversationOrigin;
  /** มีเมื่อเปิดจากนัด */
  appointment?: RecordedAppointment;
  onClose: () => void;
  /** next บอกให้เปิดฟอร์มนัดพบหรือส่งต่อ */
  onSaved: (message: string, next?: AfterTalk) => void;
  /** เคยคุยแล้ว จึงเทียบอาการกับครั้งก่อนได้ */
  talkedBefore: boolean;
  /** ส่งต่อไม่ได้เมื่อทุกหน่วยงานมีเรื่องอยู่แล้ว */
  canRefer: boolean;
  /** ผลล่าสุดยังเสี่ยงสูง */
  highRisk: boolean;
  /** ข้อมูลเปลี่ยนระหว่างเปิดฟอร์ม ให้โหลดรายการใหม่โดยไม่ปิดฟอร์ม */
  onStale: () => void;
};

/**
 * ที่เดียวสำหรับจดการพูดคุยกับนักศึกษาในที่ปรึกษา ถามเฉพาะสิ่งที่ระบบยังไม่รู้
 * เปิดจากนัด ช่องทางและวันที่มาจากนัด ส่วนช่องที่ไม่บังคับพับไว้
 */
export function ConversationRecordDialog({
  studentId, studentName, matters, origin, appointment, talkedBefore, canRefer, highRisk, onClose, onSaved, onStale,
}: DialogProps) {
  const today = localDateInputValue();
  const [outcome, setOutcome] = useState<AppointmentOutcome>("TALKED");
  const [contactType, setContactType] = useState<(typeof CONTACT_TYPES)[number] | null>(appointment?.contactType ?? null);
  const [careDate, setCareDate] = useState(appointment?.date ?? today);
  const [note, setNote] = useState("");
  const [selected, toggle] = useMatterSelection(origin?.id);
  const [reporterNote, setReporterNote] = useState("");
  const [studentNote, setStudentNote] = useState("");
  const [progress, setProgress] = useState<TalkProgress | null>(null);
  const [next, setNext] = useState<AfterTalk | null>(null);
  const [followUpDays, setFollowUpDays] = useState<FollowUpDays>(7);
  const [rebook, setRebook] = useState<"YES" | "NO" | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const absent = Boolean(appointment?.past) && outcome === "ABSENT";
  const unreached = contactType === UNREACHED;
  const closing = unreached ? [] : matters.filter(({ id }) => selected.has(id));
  const reporters = [...new Set(closing.flatMap(({ reporter }) => reporter ?? []))];
  const repliesToStudent = closing.some(({ kind }) => kind === "consultation");
  // มีแค่เรื่องที่เปิดมา ไม่ต้องถามว่าจบเรื่องไหน
  const askMatters = !unreached && matters.some(({ id }) => id !== origin?.id);
  const fail = (message: string) => { setError(message); };
  const pick = <T,>(set: (value: T) => void) => (value: T) => { set(value); setError(""); };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (absent && appointment) {
      if (!rebook) return fail("กรุณาเลือกว่าจะนัดใหม่หรือไม่");
      setSaving(true);
      setError("");
      try {
        await saveAbsent(appointment);
        onSaved(ABSENT_SAVED, rebook === "YES" ? "APPOINTMENT" : undefined);
      } catch (saveError) {
        setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
        setSaving(false);
      }
      return;
    }
    if (!contactType) return fail("กรุณาเลือกช่องทางที่ติดต่อ");
    if (!note.trim()) return fail(unreached ? "กรุณาเขียนว่าลองติดต่ออย่างไร" : "กรุณาเขียนสรุปการพูดคุย");
    if (!careDate || careDate > today) {
      setShowMore(true);
      return fail("กรุณาเลือกวันที่คุย ไม่เกินวันนี้");
    }
    if (!unreached && !next) return fail("กรุณาเลือกว่าจะทำอะไรต่อ");
    // นัดใหม่ไม่ได้ถ้านัดเดิมยังไม่ปิด
    if (next === "APPOINTMENT" && matters.some(({ id, kind }) => kind === "consultation" && !selected.has(id))) {
      return fail("เลือกปิดคำขอหรือนัดเดิมก่อน จึงนัดพบครั้งต่อไปได้");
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
        ...(unreached || !next ? {} : { progress: progress ?? undefined, nextFollowUpDays: followUpDaysOf(next, followUpDays) }),
      });
      onSaved(unreached
        ? "บันทึกแล้ว ยังต้องติดตามต่อ"
        : closing.length > 1
          ? `บันทึกแล้ว ปิด ${closing.length.toLocaleString("th-TH")} เรื่อง`
          : "บันทึกแล้ว ดูได้ในประวัตินักศึกษา", unreached ? undefined : next ?? undefined);
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
      setSaving(false);
      if ((saveError as { response?: { status?: number } }).response?.status === 409) onStale();
    }
  };

  const extras = [appointment ? "ช่องทางและวันที่คุย" : "วันที่คุย", reporters.length ? "ข้อความถึงผู้แจ้ง" : "", repliesToStudent ? "ข้อความถึงนักศึกษา" : ""].filter(Boolean);
  const submitLabel = absent ? (rebook === "YES" ? "บันทึกและเลือกเวลานัด" : "บันทึก")
    : unreached ? "บันทึก" : AFTER_TALK.find(({ value }) => value === next)?.submit ?? "บันทึก";

  return (
    <AppDialogShell labelledBy="conversation-title" onEscape={saving ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader
        titleId="conversation-title" title={appointment ? "บันทึกผลนัด" : "บันทึกการพูดคุย"}
        subtitle={appointment ? `${studentName} · นัด ${appointment.when}` : studentName} onClose={onClose} busy={saving}
      />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          {appointment?.past ? <OutcomeField appointment={appointment} value={outcome} onChange={pick(setOutcome)} /> : null}
          {absent ? (
            <ChoiceField
              name="rebook" legend="จะทำอะไรต่อ" className="sm:grid-cols-2" value={rebook} onChange={pick(setRebook)}
              options={[{ value: "YES", label: "นัดใหม่", hint: "เลือกวันเวลาในขั้นต่อไป" }, { value: "NO", label: "ยังไม่นัด", hint: "นักศึกษาส่งคำขอใหม่เองได้" }]}
            />
          ) : (
            <>
              {appointment ? null : (
                <ChoiceField
                  name="contact-type" legend="ติดต่อทาง" className="grid-cols-2" value={contactType} onChange={pick(setContactType)}
                  options={CONTACT_TYPES.map((value) => ({ value, label: value }))}
                />
              )}
              <div className="space-y-1">
                <label htmlFor="conversation-note" className="text-sm font-bold text-slate-700">{unreached ? "ลองติดต่ออย่างไร" : "สรุปการพูดคุย"}</label>
                <textarea
                  id="conversation-note" rows={3} maxLength={4000} value={note} onChange={(event) => { setNote(event.target.value); setError(""); }}
                  placeholder={unreached ? "เช่น โทร 2 ครั้งไม่รับสาย จะลองใหม่พรุ่งนี้" : "คุยเรื่องใด และตกลงกันว่าอย่างไร"} className={FIELD}
                />
                <p className="text-xs text-slate-600">เก็บในประวัติการดูแล นักศึกษาไม่เห็นข้อความนี้</p>
              </div>
              {askMatters ? <MatterChecklist legend="เรื่องไหนจบแล้ว" matters={matters} selected={selected} onToggle={toggle} disabled={saving} /> : null}
              {unreached ? (
                <p className="text-sm text-slate-700">เรื่องของนักศึกษาคนนี้ยังอยู่ในงานวันนี้ ให้ลองติดต่อใหม่</p>
              ) : contactType ? (
                <>
                  {talkedBefore ? (
                    <ChoiceField name="talk-progress" legend="อาการเทียบกับครั้งก่อน (ไม่บังคับ)" className="grid-cols-3" options={TALK_PROGRESS} value={progress} onChange={setProgress} />
                  ) : null}
                  <ChoiceField
                    name="after-talk" legend="จะทำอะไรต่อ" className="sm:grid-cols-2" value={next} onChange={pick(setNext)}
                    options={AFTER_TALK.map(({ value, label, hint }) => value === "REFER" && !canRefer
                      ? { value, label, hint: "ส่งต่อไว้แล้วทั้งสองหน่วยงาน", disabled: true } : { value, label, hint })}
                  />
                  {next === "FOLLOW_UP" ? (
                    <ChoiceField
                      name="follow-up-days" legend="เตือนอีกครั้งใน" className="grid-cols-3" value={followUpDays} onChange={setFollowUpDays}
                      options={FOLLOW_UP_CHOICES.map(({ days, label }) => ({ value: days, label }))}
                    />
                  ) : null}
                  {highRisk && next === "DONE" ? (
                    <p className="text-sm text-amber-900">ผลประเมินล่าสุดยังเสี่ยงสูง ควรติดตามต่อหรือส่งต่อ ถ้าแน่ใจแล้วบันทึกได้</p>
                  ) : null}
                </>
              ) : null}
              {contactType ? <MoreFields open={showMore} onToggle={setShowMore} summary={extras.join(" · ")}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {appointment ? (
                    <div className="space-y-1">
                      <label htmlFor="conversation-channel" className="text-sm font-bold text-slate-700">ช่องทาง</label>
                      <select
                        id="conversation-channel" value={contactType} className={`min-h-11 ${FIELD}`}
                        onChange={(event) => setContactType(event.target.value as (typeof CONTACT_TYPES)[number])}
                      >
                        {CONTACT_TYPES.filter((option) => option !== UNREACHED).map((option) => <option key={option} value={option}>{option}</option>)}
                      </select>
                    </div>
                  ) : null}
                  <div className="space-y-1">
                    <label htmlFor="conversation-date" className="text-sm font-bold text-slate-700">วันที่คุย</label>
                    <input
                      id="conversation-date" type="date" max={today} value={careDate} onChange={(event) => { setCareDate(event.target.value); setError(""); }}
                      className={`min-h-11 ${FIELD}`}
                    />
                  </div>
                </div>
                {reporters.length ? (
                  <div className="space-y-1">
                    <label htmlFor="conversation-reporter-note" className="text-sm font-bold text-slate-700">ข้อความถึงผู้แจ้ง</label>
                    <textarea
                      id="conversation-reporter-note" rows={2} maxLength={2000} value={reporterNote}
                      onChange={(event) => setReporterNote(event.target.value)} className={FIELD}
                    />
                    <p className="text-xs text-slate-600">ถึง {reporters.join(", ")} ถ้าเว้นว่างจะเห็นว่า “พูดคุยและติดตามแล้ว”</p>
                  </div>
                ) : null}
                {repliesToStudent ? (
                  <div className="space-y-1">
                    <label htmlFor="conversation-student-note" className="text-sm font-bold text-slate-700">ข้อความถึงนักศึกษา</label>
                    <textarea
                      id="conversation-student-note" rows={2} maxLength={2000} value={studentNote}
                      onChange={(event) => setStudentNote(event.target.value)} className={FIELD}
                    />
                    <p className="text-xs text-slate-600">นักศึกษาเห็นในประวัติการปรึกษา</p>
                  </div>
                ) : null}
              </MoreFields> : null}
            </>
          )}
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <DialogActions saving={saving} onClose={onClose} label={submitLabel} />
      </form>
    </AppDialogShell>
  );
}

/** ช่องที่ไม่บังคับ พับไว้ให้ฟอร์มหลักสั้น */
function MoreFields({ open, onToggle, summary, children }: { open: boolean; onToggle: (open: boolean) => void; summary: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200">
      <button
        type="button" aria-expanded={open} onClick={() => onToggle(!open)}
        className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40"
      >
        <span className="min-w-0"><span className="block text-sm font-semibold text-slate-800">เพิ่มเติม (ไม่บังคับ)</span><span className="block text-xs text-slate-600">{summary}</span></span>
        <ChevronDown className={`size-4 shrink-0 text-slate-600 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open ? <div className="space-y-4 border-t border-slate-200 p-4">{children}</div> : null}
    </div>
  );
}

function DialogActions({ saving, onClose, label = "บันทึก" }: { saving: boolean; onClose: () => void; label?: string }) {
  return (
    <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
      <button type="button" onClick={onClose} disabled={saving} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
      <button type="submit" disabled={saving} className={UI_DIALOG_PRIMARY}>
        <ConfirmSubmitLabel busy={saving}>{label}</ConfirmSubmitLabel>
      </button>
    </div>
  );
}

/**
 * ปิดเรื่องของนักศึกษาที่ไม่ได้อยู่ในที่ปรึกษา เช่น นักศึกษาที่ขอคุยกับอาจารย์ผู้สอน
 * ไม่มีสิทธิ์เขียนประวัติการดูแล จึงมีเพียงข้อความตอบกลับ
 */
export function ConversationReplyDialog({ studentName, origin, appointment, onClose, onSaved }: {
  studentName: string;
  origin: ConversationOrigin;
  appointment?: RecordedAppointment;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<AppointmentOutcome>("TALKED");
  const toStudent = origin.kind === "consultation";
  const absent = Boolean(appointment?.past) && outcome === "ABSENT";

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (!absent && !toStudent && !note.trim()) {
      setError("กรุณาเขียนผลการติดตามถึงผู้แจ้ง");
      return;
    }
    setSaving(true);
    setError("");
    const id = encodeURIComponent(origin.id);
    try {
      if (absent && appointment) await saveAbsent(appointment);
      else if (toStudent) await api.patch(`/api/advisor/consultation-requests/${id}`, { status: "CLOSED", advisorNote: note.trim() || undefined });
      else await api.patch(`/api/alerts/${id}/close`, { resolutionNote: note.trim() });
      onSaved(absent ? ABSENT_SAVED : "บันทึกและปิดเรื่องแล้ว");
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
      setSaving(false);
    }
  };

  return (
    <AppDialogShell labelledBy="conversation-reply-title" onEscape={saving ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId="conversation-reply-title" title={appointment ? "บันทึกผลนัด" : "บันทึกการพูดคุย"} subtitle={appointment ? `${studentName} · นัด ${appointment.when}` : studentName} onClose={onClose} busy={saving} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          {appointment?.past ? <OutcomeField appointment={appointment} value={outcome} onChange={(value) => { setOutcome(value); setError(""); }} /> : null}
          {absent ? null : <div className="space-y-1">
            <label htmlFor="conversation-reply" className="text-sm font-bold text-slate-700">
              {toStudent ? "ข้อความถึงนักศึกษา (ไม่บังคับ)" : "ข้อความถึงผู้แจ้ง"}
            </label>
            <textarea id="conversation-reply" rows={4} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} className={FIELD} />
            <p className="text-xs text-slate-600">
              {toStudent ? "นักศึกษาจะเห็นข้อความนี้" : "ผู้แจ้งจะเห็นข้อความนี้"} นักศึกษาคนนี้ไม่ได้อยู่ในที่ปรึกษาของคุณ จึงไม่มีประวัติการดูแลให้บันทึก
            </p>
          </div>}
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <DialogActions saving={saving} onClose={onClose} />
      </form>
    </AppDialogShell>
  );
}
