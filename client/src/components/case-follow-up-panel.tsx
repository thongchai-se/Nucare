"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { CareStatusBadge, FollowUpDueText } from "@/components/care-status-badge";
import { FollowUpEntry, type FollowUpRecord } from "@/components/follow-up-entry";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { CARE_LEVELS, CARE_STATUS, type CareLevel } from "@/lib/care-level";
import { formatThaiDate } from "@/lib/student-dashboard";
import {
  UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY,
} from "@/lib/ui-classes";

const DETAIL_LIMIT = 1000;
const NOTE_LIMIT = 2000;
const RECENT_COUNT = 3;
const UNREACHED = "ยังติดต่อไม่ได้";
const contactOptions = [
  { value: "พบตัว", label: "พบตัว" },
  { value: "โทรศัพท์", label: "โทรศัพท์" },
  { value: "ออนไลน์", label: "ออนไลน์" },
  { value: UNREACHED, label: "ยังไม่ได้พบหรือติดต่อไม่ได้" },
];
const choiceClass = "flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-4 py-2.5 text-sm hover:bg-slate-50 has-[:checked]:border-[#0057A8] has-[:checked]:bg-blue-50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50";
const radioClass = "size-4 shrink-0 accent-[#0057A8]";
const legendClass = "mb-2 text-sm font-bold text-slate-700";
const textareaClass = "mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-base outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 sm:text-sm";

type FollowUpCase = {
  referralId: string;
  studentName: string;
  careLevel?: CareLevel | null;
  followUpDays?: number | null;
  followUpDueAt?: string | null;
};
type FollowUpItem = FollowUpRecord & { note: string | null };
type PanelProps = {
  basePath: "/api/mental-health" | "/api/student-development";
  item: FollowUpCase;
  onSaved: () => void | Promise<void>;
};

const followUpsPath = (basePath: string, referralId: string) =>
  `${basePath}/referrals/${encodeURIComponent(referralId)}/follow-ups`;

/** แบบบันทึกการติดตามหนึ่งครั้ง ใช้ได้เฉพาะเคสที่ผู้ใช้เป็นผู้ดูแล */
function FollowUpDialog({ basePath, item, previous, onClose, onSaved }: PanelProps & {
  /** บันทึกล่าสุดที่มีประเด็น ใช้เติมให้และแสดงไว้อ้างอิง */
  previous?: FollowUpRecord;
  onClose: () => void;
}) {
  const id = useId();
  const [level, setLevel] = useState<CareLevel | null>(item.careLevel ?? null);
  const [days, setDays] = useState<number | null>(item.followUpDays ?? null);
  const [contactType, setContactType] = useState("");
  const [symptoms, setSymptoms] = useState("");
  const [issue, setIssue] = useState(previous?.issue ?? "");
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // ยังไม่ได้คุยกันจึงยังไม่ถามอาการและประเด็น
  const reached = contactType !== UNREACHED;
  const rounds = CARE_LEVELS.find((option) => option.level === level)?.rounds ?? [];

  const selectLevel = (next: (typeof CARE_LEVELS)[number]) => {
    setLevel(next.level);
    // เริ่มที่รอบสั้นสุดของสี ผู้ดูแลขยายเองได้
    setDays(next.level === item.careLevel ? item.followUpDays ?? null : next.rounds[0]?.days ?? null);
  };

  const selectContact = (value: string) => {
    setContactType(value);
    if (value === UNREACHED && level === "GREEN") {
      setLevel(null);
      setDays(null);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const missing = !contactType ? "กรุณาเลือกวิธีติดตาม"
      : reached && !symptoms.trim() ? "กรุณาบันทึกอาการ"
        : reached && !issue.trim() ? "กรุณาบันทึกประเด็นติดตาม"
          : !outcome.trim() ? "กรุณาบันทึกผลลัพธ์"
            : !level ? "กรุณาเลือกสี" : "";
    if (missing) {
      setError(missing);
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api.post(followUpsPath(basePath, item.referralId), {
        careLevel: level, followUpDays: days, contactType, outcome: outcome.trim(),
        ...(reached ? { symptoms: symptoms.trim(), issue: issue.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ ข้อความยังอยู่ครบ กรุณาลองใหม่"));
      setSaving(false);
      return;
    }
    onClose();
    await onSaved();
  };

  return (
    <AppDialogShell labelledBy={`${id}-title`} onEscape={saving ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId={`${id}-title`} title="บันทึกการติดตาม" subtitle={item.studentName} onClose={onClose} busy={saving} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          {previous ? (
            <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-800 [overflow-wrap:anywhere]">
              <p className="text-xs font-semibold text-slate-600">ครั้งก่อน {formatThaiDate(previous.createdAt)}</p>
              {previous.symptoms ? <p className="mt-1">อาการ: {previous.symptoms}</p> : null}
              {previous.outcome ? <p>ผลลัพธ์: {previous.outcome}</p> : null}
            </div>
          ) : null}
          <fieldset>
            <legend className={legendClass}>วิธีติดตาม</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {contactOptions.map(({ value, label }) => (
                <label key={value} className={choiceClass}>
                  <input
                    type="radio" name={`${id}-contact`} checked={contactType === value}
                    onChange={() => selectContact(value)} className={radioClass}
                  />
                  <span className="font-semibold text-slate-900">{label}</span>
                </label>
              ))}
            </div>
            {contactType === UNREACHED && item.followUpDueAt ? (
              <p className="mt-2 text-xs text-slate-600">กำหนดติดตามเดิมจะไม่เลื่อนออกไป</p>
            ) : null}
          </fieldset>
          <div className="space-y-4">
            <p id={`${id}-shared`} className="text-sm text-slate-700">
              งานพัฒนานักศึกษาเห็น{reached ? "อาการ ประเด็น และผลลัพธ์" : "ผลลัพธ์"}ในหน้าติดตามเคส
            </p>
            {[
              ...(reached ? [
                { key: "symptoms", label: "อาการ", value: symptoms, onChange: setSymptoms },
                { key: "issue", label: "ประเด็นติดตาม", value: issue, onChange: setIssue },
              ] : []),
              { key: "outcome", label: "ผลลัพธ์", value: outcome, onChange: setOutcome },
            ].map(({ key, label, value, onChange }) => (
              <div key={key}>
                <label htmlFor={`${id}-${key}`} className="text-sm font-bold text-slate-700">{label}</label>
                <textarea
                  id={`${id}-${key}`} rows={2} maxLength={DETAIL_LIMIT} value={value} required
                  onChange={(event) => onChange(event.target.value)} aria-describedby={`${id}-shared`} className={textareaClass}
                />
              </div>
            ))}
            <details>
              <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-semibold text-slate-700">เพิ่มบันทึกส่วนตัว (ไม่บังคับ)</summary>
              <textarea
                aria-label="บันทึกส่วนตัว" rows={2} maxLength={NOTE_LIMIT} value={note} onChange={(event) => setNote(event.target.value)}
                aria-describedby={`${id}-note-hint`} className={textareaClass}
              />
              <p id={`${id}-note-hint`} className="text-xs text-slate-600">เห็นเฉพาะผู้ดูแลเคส</p>
            </details>
          </div>
          <fieldset>
            <legend className={legendClass}>สีการติดตาม</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {CARE_LEVELS.map((option) => (
                <label key={option.level} className={choiceClass}>
                  <input
                    type="radio" name={`${id}-level`} checked={level === option.level} className={radioClass}
                    disabled={option.level === "GREEN" && contactType === UNREACHED} onChange={() => selectLevel(option)}
                  />
                  <span className={`size-3 shrink-0 rounded-full ${CARE_STATUS[option.level].dot}`} aria-hidden />
                  <span>
                    <span className="block font-semibold text-slate-900">{CARE_STATUS[option.level].label}</span>
                    <span className="block text-xs text-slate-600">{option.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {rounds.length > 1 ? (
            <fieldset>
              <legend className={legendClass}>ติดตามอีกครั้งใน</legend>
              <div className="grid grid-cols-2 gap-2">
                {rounds.map((round) => (
                  <label key={round.days} className={choiceClass}>
                    <input
                      type="radio" name={`${id}-round`} checked={days === round.days}
                      onChange={() => setDays(round.days)} className={radioClass}
                    />
                    <span className="font-semibold text-slate-900">{round.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          {level === "GREEN" ? (
            <p className="text-sm text-slate-700">ระบบจะไม่เตือนตามรอบ หากไม่ต้องดูแลต่อให้ปิดเคส</p>
          ) : null}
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

/** สี กำหนดถัดไป และผลติดตามล่าสุดของเคสที่ผู้ใช้ดูแล ผู้เรียกใช้รหัสเคสเป็น key */
export function CaseFollowUpPanel({ basePath, item, onSaved }: PanelProps) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [items, setItems] = useState<FollowUpItem[]>([]);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const { referralId, careLevel } = item;

  useEffect(() => {
    const request = new AbortController();
    setError("");
    api.get<{ items: FollowUpItem[] }>(followUpsPath(basePath, referralId), { signal: request.signal })
      .then(({ data }) => {
        if (!request.signal.aborted) setItems(data.items);
      })
      .catch((loadError) => {
        if (!request.signal.aborted) setError(getApiErrorMessage(loadError, "โหลดประวัติการติดตามไม่สำเร็จ"));
      });
    return () => request.abort();
  }, [basePath, referralId, revision]);

  const refresh = () => setRevision((value) => value + 1);

  return (
    <section aria-label="การติดตามของเคสนี้" className="space-y-3 rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">การติดตาม</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <CareStatusBadge status={careLevel ?? "UNSET"} />
            <FollowUpDueText dueAt={item.followUpDueAt} className="text-sm" />
            {careLevel ? null : <span className="text-sm text-slate-600">เลือกสีเพื่อให้ระบบเตือนตามรอบ</span>}
          </div>
        </div>
        <button type="button" onClick={() => setOpen(true)} className={careLevel ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT}>
          บันทึกการติดตาม
        </button>
      </div>
      {error ? (
        <div>
          <InlineAlert>{error}</InlineAlert>
          <button type="button" onClick={refresh} className={`${UI_ACTION_SECONDARY_COMPACT} mt-2`}>ลองใหม่</button>
        </div>
      ) : null}
      {items.length ? (
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {(showAll ? items : items.slice(0, RECENT_COUNT)).map((entry) => (
            <FollowUpEntry key={entry.id} entry={entry} note={entry.note} />
          ))}
        </ul>
      ) : null}
      {items.length > RECENT_COUNT ? (
        <button type="button" aria-expanded={showAll} onClick={() => setShowAll((value) => !value)} className={UI_ACTION_SECONDARY_COMPACT}>
          {showAll ? "แสดงน้อยลง" : `ดูทั้งหมด (${items.length})`}
        </button>
      ) : null}
      {open ? (
        <FollowUpDialog
          basePath={basePath}
          item={item}
          previous={items.find((entry) => entry.issue)}
          onClose={() => setOpen(false)}
          onSaved={async () => {
            refresh();
            await onSaved();
          }}
        />
      ) : null}
    </section>
  );
}
