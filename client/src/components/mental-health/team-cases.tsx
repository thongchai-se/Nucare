"use client";

import { RecordTable } from "@/components/ui/record-table";
import { RosterPersonCell, RosterTableCard } from "@/components/ui/roster-table";
import { studentLine } from "@/lib/student-id";
import { useState, type FormEvent } from "react";
import { Phone } from "lucide-react";
import { CareStatusBadge, FollowUpDueText } from "@/components/care-status-badge";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { useListPagination } from "@/hooks/use-list-pagination";
import { describeFollowUpDue } from "@/lib/care-level";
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
  UI_STATUS_DONE,
  UI_STATUS_PENDING,
} from "@/lib/ui-classes";
import { HandoverMessageField } from "./handover-message-field";
import type { HospitalFollowUp, HospitalOutcome, TeamCase } from "./types";

type OutcomeOption = { value: HospitalOutcome; label: string; hint: string };
const SHARED_OPTIONS: OutcomeOption[] = [
  { value: "UNREACHABLE", label: "ติดต่อไม่ได้", hint: "อยู่ในงานวันนี้ต่อ" },
  { value: "STOPPED", label: "ยุติการติดตาม", hint: "ส่งคืนให้ที่ปรึกษาดูแลต่อ" },
];
const ARRIVAL_OPTIONS: OutcomeOption[] = [
  { value: "ARRIVED", label: "ไปโรงพยาบาลแล้ว", hint: "เตือนให้ติดตามทุก 7 วัน" },
  { value: "NOT_ARRIVED", label: "ยังไม่ได้ไป", hint: "อยู่ในงานวันนี้ต่อ" },
  ...SHARED_OPTIONS,
];
/** ไปถึงแล้ว จึงถามผลการติดตามประจำสัปดาห์แทน */
const WEEKLY_OPTIONS: OutcomeOption[] = [
  { value: "ARRIVED", label: "ติดตามแล้ว", hint: "เตือนอีกครั้งใน 7 วัน" },
  ...SHARED_OPTIONS,
];
/** ปุ่มของแถว ใช้คำเดียวกันทุกหน้า */
export const hospitalActionLabel = ({ arrived }: Pick<HospitalFollowUp, "arrived">) => arrived ? "บันทึกการติดตาม" : "บันทึกผล";

type HospitalProps = {
  items: HospitalFollowUp[];
  formatThaiDate: (value: string) => string;
  onRecord: (item: HospitalFollowUp) => void;
};

/** เคสที่ส่งโรงพยาบาลแล้ว ติดตามจนกว่าผู้เชี่ยวชาญจะกดยุติ */
export function HospitalFollowUps({ items, formatThaiDate, onRecord }: HospitalProps) {
  return (
    <RosterTableCard>
      <RecordTable
        label="นักศึกษาที่ติดตามหลังส่งโรงพยาบาล" items={items} rowKey={({ referralId }) => referralId} emptyMessage="ไม่มีนักศึกษาที่ต้องติดตามหลังส่งโรงพยาบาล" actionsWidth="16%"
        columns={[
          { key: "student", label: "นักศึกษา", width: "26%", render: (item) => <RosterPersonCell name={item.studentName} meta={studentLine(item.studentCode, item.year)} /> },
          { key: "status", label: "ผลล่าสุด", width: "30%", render: (item) => (
            <>
              <span className={`${STATUS_BADGE_COMPACT} ${item.arrived ? UI_STATUS_DONE : UI_STATUS_PENDING}`}>{item.latest ?? "รอโทรถามผล"}</span>
              {item.dueAt ? <p className="mt-1"><FollowUpDueText dueAt={item.dueAt} /></p> : null}
              <p className="mt-1 text-xs text-slate-600">ส่งต่อ {formatThaiDate(item.hospitalReferredAt)}</p>
              {item.note ? <p className="mt-1 line-clamp-2 whitespace-pre-line text-xs text-slate-700">{item.note}</p> : null}
            </>
          ) },
          { key: "phone", label: "เบอร์ติดต่อ", width: "28%", render: (item) => <PhoneLinks phone={item.phone} guardianPhone={item.guardianPhone} /> },
        ]}
        actions={(item) => <button type="button" onClick={() => onRecord(item)} className={item.arrived && !describeFollowUpDue(item.dueAt)?.due ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT}>{hospitalActionLabel(item)}</button>}
      />
    </RosterTableCard>
  );
}

/** ลิงก์โทรของนักศึกษาและผู้ปกครอง */
function PhoneLinks({ phone, guardianPhone }: { phone: string | null; guardianPhone: string | null }) {
  const phones = [{ label: "นักศึกษา", value: phone }, { label: "ผู้ปกครอง", value: guardianPhone }].filter(({ value }) => phoneTelHref(value));
  if (!phones.length) return <>ยังไม่มีเบอร์ติดต่อ</>;
  return (
    <ul className="space-y-1">
      {phones.map(({ label, value }) => (
        <li key={label}>
          <a href={phoneTelHref(value) ?? undefined} className="inline-flex min-h-6 items-center gap-1.5 text-xs font-semibold text-[#0057A8] hover:underline">
            <Phone className="size-3.5 shrink-0" aria-hidden /> {label} {formatThaiPhoneDisplay(value)}
          </a>
        </li>
      ))}
    </ul>
  );
}

export type ClosedCase = { referralId: string; studentId: string; name: string; maskedStudentId: string; year: string; closedAt: string; reopened: boolean };

/** เคสของตนเองที่ปิดแล้ว ประวัติการดูแลเปิดดูได้อีกครั้งเมื่อเปิดเคสใหม่ */
export function ClosedCases({ items, formatThaiDate, onReopen }: {
  items: ClosedCase[];
  formatThaiDate: (value: string) => string;
  onReopen: (item: ClosedCase) => void;
}) {
  const pagination = useListPagination(items, "", { fixedRowsPerPage: 8 });
  return (
    <RosterTableCard>
      <RecordTable
        label="เคสที่คุณปิดแล้ว" items={pagination.pageItems} rowKey={({ referralId }) => referralId} emptyMessage="ยังไม่มีเคสที่คุณปิด"
        columns={[
          { key: "student", label: "นักศึกษา", width: "40%", render: (item) => <RosterPersonCell name={item.name} meta={studentLine(item.maskedStudentId, item.year)} /> },
          { key: "closed", label: "ปิดเมื่อ", width: "36%", render: (item) => formatThaiDate(item.closedAt) },
        ]}
        actions={(item) => item.reopened
          ? <span className="text-sm text-slate-600">มีเคสที่เปิดอยู่</span>
          : <button type="button" onClick={() => onReopen(item)} className={UI_ACTION_SECONDARY_COMPACT}>เปิดเคสใหม่</button>}
      />
      <PageFooter pagination={pagination} />
    </RosterTableCard>
  );
}

function PageFooter({ pagination }: { pagination: ReturnType<typeof useListPagination> }) {
  return pagination.totalPages > 1 ? (
    <ListPaginationFooter
      {...pagination}
      onPrev={() => pagination.setCurrentPage((page) => page - 1)}
      onNext={() => pagination.setCurrentPage((page) => page + 1)}
    />
  ) : null;
}

/** บันทึกว่านักศึกษาไปถึงโรงพยาบาลหรือไม่ หลังไปถึงแล้วใช้บันทึกการติดตามรายสัปดาห์ */
export function HospitalOutcomeDialog({ item, onClose, onSaved }: {
  item: HospitalFollowUp;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [outcome, setOutcome] = useState<HospitalOutcome | null>(null);
  const [note, setNote] = useState("");
  const [advisorMessage, setAdvisorMessage] = useState("");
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
        ...(outcome === "STOPPED" && advisorMessage.trim() ? { advisorMessage: advisorMessage.trim() } : {}),
      });
      onSaved();
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกผลไม่สำเร็จ กรุณาลองใหม่"));
      setSaving(false);
    }
  };

  return (
    <AppDialogShell labelledBy="mh-hospital-outcome-title" onEscape={saving ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId="mh-hospital-outcome-title" title={item.arrived ? "ติดตามหลังไปโรงพยาบาล" : "ผลจากโรงพยาบาล"} subtitle={item.studentName} onClose={onClose} busy={saving} />
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-bold text-slate-700">ผลล่าสุด</legend>
            {(item.arrived ? WEEKLY_OPTIONS : ARRIVAL_OPTIONS).map((option) => (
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
          {outcome === "STOPPED" ? <HandoverMessageField id="mh-hospital-advisor-message" names={item.handoverTo} value={advisorMessage} onChange={setAdvisorMessage} /> : null}
          {item.note ? (
            <div>
              <p className="text-sm font-bold text-slate-700">บันทึกก่อนหน้า</p>
              <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-line text-sm text-slate-700 [overflow-wrap:anywhere]">{item.note}</p>
            </div>
          ) : null}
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
  const pagination = useListPagination(items, "", { fixedRowsPerPage: 8 });
  return (
    <RosterTableCard>
      <RecordTable
        label="เคสของคนอื่นในทีม" items={pagination.pageItems} rowKey={({ referralId }) => referralId} emptyMessage="ไม่มีเคสของคนอื่นในทีม" actionsWidth="16%"
        columns={[
          { key: "student", label: "นักศึกษา", width: "28%", render: (item) => <RosterPersonCell name={item.studentName} meta={studentLine(item.studentCode, item.year)} /> },
          { key: "owner", label: "ผู้ดูแล", width: "28%", render: (item) => item.ownerAvailable ? item.ownerName || "ไม่ระบุ" : (
            <><span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_DANGER}`}>ไม่มีผู้ดูแล</span><p className="mt-1 text-xs text-slate-600">เดิม {item.ownerName || "ไม่ระบุ"}</p></>
          ) },
          { key: "status", label: "การติดตาม", width: "28%", render: (item) => (
            <div className="space-y-1">
              {item.stage === "HOSPITAL" ? <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_PENDING}`}>ติดตามโรงพยาบาล</span>
                : <CareStatusBadge status={item.careLevel ?? "UNSET"} />}
              <p className="text-xs">{item.followUpDueAt ? <FollowUpDueText dueAt={item.followUpDueAt} /> : <span className="text-slate-600">ล่าสุด {formatThaiDate(item.lastActivityAt)}</span>}</p>
            </div>
          ) },
        ]}
        actions={(item) => (
          <button type="button" disabled={busy} onClick={() => onTakeOver(item)} className={item.ownerAvailable ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT}>รับช่วงเคส</button>
        )}
      />
      <PageFooter pagination={pagination} />
    </RosterTableCard>
  );
}
