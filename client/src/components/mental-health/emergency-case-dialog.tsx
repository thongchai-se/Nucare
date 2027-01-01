"use client";

import { useId, useState, type ReactNode } from "react";
import { Mail, Phone } from "lucide-react";
import { EMERGENCY_MEDICAL_HOTLINE } from "@/components/crisis-contacts";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { stripSeedMarkers } from "@/lib/history-display";
import { formatThaiPhoneDisplay, phoneTelHref } from "@/lib/phone-display";
import { studentLine } from "@/lib/student-id";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";
import type { MentalHealthEmergencyCase } from "./types";

function Step({ order, title, children }: { order: number; title: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 py-3.5 sm:items-center">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#0057A8] text-sm font-bold text-white" aria-hidden>{order}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 flex-[1_1_10rem] text-sm font-semibold leading-7 text-slate-900">{title}</p>
        {children}
      </div>
    </li>
  );
}

function CallButton({ phone, who, primary = false }: { phone?: string | null; who: string; primary?: boolean }) {
  const href = phoneTelHref(phone);
  if (!href) return <p className="text-sm text-slate-600">ไม่มีเบอร์ในระบบ</p>;
  return (
    <a href={href} aria-label={`โทรหา${who} ${formatThaiPhoneDisplay(phone)}`} className={`${primary ? UI_ACTION_PRIMARY_COMPACT : UI_ACTION_SECONDARY_COMPACT} min-h-11 tabular-nums`}>
      <Phone className="size-4 shrink-0" aria-hidden /> {formatThaiPhoneDisplay(phone)}
    </a>
  );
}

/** เรื่องด่วนที่คุณรับแล้ว บอกว่าต้องโทรหาใครก่อน ทำอะไรต่อ และปิดเรื่องได้ในที่เดียว */
export function EmergencyCaseDialog({ item, openedAt, initialConfirm = false, hasCase, busy, error, onClose, onResolve, onOpenCase }: {
  item: MentalHealthEmergencyCase;
  /** เวลาที่ขอความช่วยเหลือ จัดรูปแล้ว */
  openedAt: string;
  /** เปิดมาเพื่อปิดเรื่อง จึงถามยืนยันทันที */
  initialConfirm?: boolean;
  /** นักศึกษาคนนี้อยู่ในเคสที่คุณดูแลแล้ว */
  hasCase: boolean;
  busy: boolean;
  error: string;
  onClose: () => void;
  onResolve: () => void;
  onOpenCase: () => void;
}) {
  const id = useId();
  const [confirming, setConfirming] = useState(initialConfirm);
  const { student, contact } = item;
  return (
    <AppDialogShell labelledBy={`${id}-title`} onEscape={busy ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader
        titleId={`${id}-title`} title={student.name} onClose={onClose} busy={busy}
        subtitle={[studentLine(student.studentId, student.year), `ขอความช่วยเหลือ ${openedAt}`].filter(Boolean).join(" · ")}
      />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
        {item.summary ? (
          <div className="rounded-xl bg-slate-50 px-4 py-3">
            <p className="text-xs font-semibold text-slate-600">ข้อความขอความช่วยเหลือ</p>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-900 [overflow-wrap:anywhere]">{stripSeedMarkers(item.summary) || item.summary}</p>
          </div>
        ) : null}
        <section aria-labelledby={`${id}-steps`}>
          <h3 id={`${id}-steps`} className="text-sm font-bold text-slate-900">คุณรับเรื่องนี้แล้ว ทำตามนี้</h3>
          <ol className="divide-y divide-slate-100">
            <Step order={1} title={phoneTelHref(contact?.phone) ? "โทรหานักศึกษาทันที" : "ไม่มีเบอร์นักศึกษา ให้ติดต่อทางอีเมล"}>
              {contact?.email && !phoneTelHref(contact.phone) ? (
                <a href={`mailto:${contact.email}`} className={`${UI_ACTION_PRIMARY_COMPACT} min-h-11 max-w-full`}>
                  <Mail className="size-4 shrink-0" aria-hidden /><span className="min-w-0 break-all">{contact.email}</span>
                </a>
              ) : <CallButton phone={contact?.phone} who="นักศึกษา" primary />}
            </Step>
            <Step order={2} title="ไม่รับสาย ให้โทรหาผู้ปกครอง">
              <CallButton phone={contact?.guardianPhone} who="ผู้ปกครอง" />
            </Step>
            <Step order={3} title="อันตรายต่อชีวิต ให้โทรรถพยาบาล">
              <CallButton phone={EMERGENCY_MEDICAL_HOTLINE} who="รถพยาบาล" />
            </Step>
            <Step order={4} title={hasCase ? "ดูแลต่อในเคสของนักศึกษา" : "ต้องดูแลต่อ ให้เปิดเคสเพื่อนัดและติดตาม"}>
              <button type="button" disabled={busy} onClick={onOpenCase} className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11`}>{hasCase ? "ไปที่เคส" : "เปิดเคส"}</button>
            </Step>
          </ol>
        </section>
        {error ? <InlineAlert>{error}</InlineAlert> : null}
      </div>
      <div className="space-y-3 border-t border-slate-100 bg-slate-50 p-5">
        {confirming ? <p className="text-center text-sm text-slate-800">ช่วยเหลือเรียบร้อยแล้วใช่ไหม ระบบจะแจ้งนักศึกษา และเปิดเรื่องนี้กลับไม่ได้</p> : null}
        <div className="flex flex-col-reverse justify-center gap-3 sm:flex-row">
          <button type="button" disabled={busy} onClick={confirming ? () => setConfirming(false) : onClose} className={UI_DIALOG_CANCEL}>{confirming ? "ยังไม่เรียบร้อย" : "ยังช่วยอยู่"}</button>
          <button type="button" disabled={busy} onClick={confirming ? onResolve : () => setConfirming(true)} className={UI_DIALOG_PRIMARY}>
            <ConfirmSubmitLabel busy={busy}>{confirming ? "ยืนยันปิดเรื่อง" : "ช่วยเหลือแล้ว ปิดเรื่อง"}</ConfirmSubmitLabel>
          </button>
        </div>
      </div>
    </AppDialogShell>
  );
}
