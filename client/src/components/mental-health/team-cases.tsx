"use client";

import { useState, type FormEvent } from "react";
import { Phone } from "lucide-react";
import { CareStatusBadge, FollowUpDueText } from "@/components/care-status-badge";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { useListPagination } from "@/hooks/use-list-pagination";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { formatThaiPhoneDisplay, phoneTelHref } from "@/lib/phone-display";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import {
  UI_ACTION_PRIMARY_COMPACT,
  UI_ACTION_SECONDARY_COMPACT,
  UI_DIALOG_CANCEL,
  UI_DIALOG_PRIMARY,
  UI_STATUS_DANGER,
  UI_STATUS_PENDING,
} from "@/lib/ui-classes";
import type { HospitalFollowUp, HospitalOutcome, TeamCase } from "./types";

const panelClass = "rounded-2xl border border-slate-200 bg-white";
const headingClass = "text-sm font-bold text-slate-900";
const rowClass = "flex flex-wrap items-center justify-between gap-3 p-4";

const outcomeOptions: Array<{ value: HospitalOutcome; label: string; hint: string }> = [
  { value: "ARRIVED", label: "ไปโรงพยาบาลแล้ว", hint: "จบการติดตาม" },
  { value: "NOT_ARRIVED", label: "ยังไม่ได้ไป", hint: "ติดตามต่อ" },
  { value: "UNREACHABLE", label: "ติดต่อไม่ได้", hint: "ติดตามต่อ" },
  { value: "STOPPED", label: "ยุติการติดตาม", hint: "ต้องระบุเหตุผล" },
];

/** เคสที่ส่งโรงพยาบาลแล้วและยังต้องโทรถามผล */
export function HospitalFollowUps({ items, formatThaiDate, onRecord }: {
  items: HospitalFollowUp[];
  formatThaiDate: (value: string) => string;
  onRecord: (item: HospitalFollowUp) => void;
}) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="mh-hospital-title" className={panelClass}>
      <h2 id="mh-hospital-title" className={`${headingClass} border-b border-slate-200 px-4 py-3`}>
        รอผลจากโรงพยาบาล ({items.length})
      </h2>
      <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
        {items.map((item) => {
          const phones = [
            { label: "นักศึกษา", value: item.phone },
            { label: "ผู้ปกครอง", value: item.guardianPhone },
          ].filter(({ value }) => phoneTelHref(value));
          return (
            <li key={item.referralId} className={rowClass}>
              <div className="min-w-0 flex-[1_1_16rem]">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-slate-900">{item.studentName}</p>
                  {item.latest ? <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_PENDING}`}>{item.latest}</span> : null}
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {item.studentCode || "ไม่ระบุรหัส"}{item.year && item.year !== "-" ? ` · ปี ${item.year}` : ""} · ส่งต่อ {formatThaiDate(item.hospitalReferredAt)}
                </p>
                {item.note ? (
                  <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700 [overflow-wrap:anywhere]">{item.note}</p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {phones.map(({ label, value }) => (
                  <a key={label} href={phoneTelHref(value) ?? undefined} className={UI_ACTION_SECONDARY_COMPACT}>
                    <Phone className="size-3.5" aria-hidden="true" /> {label} {formatThaiPhoneDisplay(value)}
                  </a>
                ))}
                <button type="button" onClick={() => onRecord(item)} className={UI_ACTION_PRIMARY_COMPACT}>บันทึกผล</button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** บันทึกว่านักศึกษาไปถึงโรงพยาบาลหรือไม่ */
export function HospitalOutcomeDialog({ item, onClose, onSaved }: {
  item: HospitalFollowUp;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [outcome, setOutcome] = useState<HospitalOutcome | null>(null);
  const [note, setNote] = useState(item.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (!outcome) {
      setError("กรุณาเลือกผล");
      return;
    }
    if (outcome === "STOPPED" && !note.trim()) {
      setError("กรุณาระบุเหตุผลที่ยุติการติดตาม");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api.patch(`/api/mental-health/referrals/${item.referralId}/hospital-outcome`, {
        outcome, note: note.trim() || undefined,
      });
      onSaved();
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกผลไม่สำเร็จ กรุณาลองใหม่"));
      setSaving(false);
    }
  };

  return (
    <AppDialogShell labelledBy="mh-hospital-outcome-title" onEscape={saving ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId="mh-hospital-outcome-title" title="ผลจากโรงพยาบาล" subtitle={item.studentName} onClose={onClose} busy={saving} />
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-bold text-slate-700">ผลล่าสุด</legend>
            {outcomeOptions.map((option) => (
              <label key={option.value} className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 hover:bg-slate-50 has-[:checked]:border-[#0057A8] has-[:checked]:bg-blue-50">
                <input
                  type="radio" name="hospital-outcome" value={option.value} checked={outcome === option.value}
                  onChange={() => setOutcome(option.value)} className="size-4 accent-[#0057A8]"
                />
                <span className="flex-1 text-sm font-semibold text-slate-900">{option.label}</span>
                <span className="text-xs text-slate-600">{option.hint}</span>
              </label>
            ))}
          </fieldset>
          <div className="space-y-1">
            <label htmlFor="mh-hospital-note" className="text-sm font-bold text-slate-700">
              บันทึกภายใน{outcome === "STOPPED" ? "" : " (ไม่บังคับ)"}
            </label>
            <textarea
              id="mh-hospital-note" rows={3} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)}
              aria-describedby="mh-hospital-note-hint"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
            />
            <p id="mh-hospital-note-hint" className="text-xs text-slate-600">อาจารย์เห็นเฉพาะผลที่เลือก ไม่เห็นบันทึกนี้</p>
          </div>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
          <button type="button" onClick={onClose} disabled={saving} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
          <button type="submit" disabled={saving} className={UI_DIALOG_PRIMARY}>
            <ConfirmSubmitLabel busy={saving}>บันทึกผล</ConfirmSubmitLabel>
          </button>
        </div>
      </form>
    </AppDialogShell>
  );
}

/** เคสที่คนอื่นในทีมดูแล เห็นเฉพาะชื่อและผู้ดูแลจนกว่าจะรับช่วง */
export function TeamCases({ items, busy, formatThaiDate, onTakeOver }: {
  items: TeamCase[];
  busy: boolean;
  formatThaiDate: (value: string) => string;
  onTakeOver: (item: TeamCase) => void;
}) {
  const pagination = useListPagination(items, "", { fixedRowsPerPage: 5 });
  if (!items.length) return null;
  return (
    <section aria-labelledby="mh-team-title" className={panelClass}>
      <div className="border-b border-slate-200 px-4 py-3">
        <h2 id="mh-team-title" className={headingClass}>เคสของคนอื่นในทีม ({items.length})</h2>
        <p className="mt-1 text-xs text-slate-600">รับช่วงเมื่อผู้ดูแลเดิมลา ลาออก หรือส่งมอบเคสให้คุณ</p>
      </div>
      <ul className="divide-y divide-slate-100">
        {pagination.pageItems.map((item) => (
          <li key={item.referralId} className={rowClass}>
            <div className="min-w-0 flex-[1_1_16rem]">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-slate-900">{item.studentName}</p>
                {item.stage === "CARE" && item.careLevel ? <CareStatusBadge status={item.careLevel} /> : null}
                {item.ownerAvailable ? null : <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_DANGER}`}>ไม่มีผู้ดูแล</span>}
                {item.stage === "HOSPITAL" ? <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_PENDING}`}>รอผลโรงพยาบาล</span> : null}
              </div>
              <p className="mt-1 text-xs text-slate-600">
                {item.studentCode || "ไม่ระบุรหัส"}{item.year && item.year !== "-" ? ` · ปี ${item.year}` : ""} · ผู้ดูแล{item.ownerAvailable ? "" : "เดิม"} {item.ownerName || "ไม่ระบุ"} · ล่าสุด {formatThaiDate(item.lastActivityAt)}
              </p>
              {item.stage === "CARE" ? <FollowUpDueText dueAt={item.followUpDueAt} /> : null}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => onTakeOver(item)}
              className={item.ownerAvailable ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT}
            >
              รับช่วงเคส
            </button>
          </li>
        ))}
      </ul>
      {pagination.totalPages > 1 ? (
        <ListPaginationFooter
          {...pagination}
          onPrev={() => pagination.setCurrentPage((page) => page - 1)}
          onNext={() => pagination.setCurrentPage((page) => page + 1)}
        />
      ) : null}
    </section>
  );
}
