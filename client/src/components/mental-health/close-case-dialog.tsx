"use client";

import { useState, type FormEvent } from "react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { UI_DIALOG_CANCEL, UI_DIALOG_DANGER } from "@/lib/ui-classes";
import type { CareLevel } from "@/lib/care-level";

const URGENT_LEVELS: Partial<Record<CareLevel, string>> = { RED: "แดง", ORANGE: "ส้ม" };

/** ปิดเคสที่ดูแลพร้อมเหตุผล เตือนเมื่อเคสยังอยู่ในระดับที่ต้องติดตามใกล้ชิด */
export function CloseCaseDialog({ studentName, advisorName, careLevel, busy, onClose, onConfirm }: {
  studentName?: string;
  /** มีเมื่ออาจารย์เป็นผู้ส่งเคส จึงฝากสิ่งที่ควรทำต่อได้ */
  advisorName?: string | null;
  careLevel?: CareLevel | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (reason: string, advisorMessage: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [advisorMessage, setAdvisorMessage] = useState("");
  const [error, setError] = useState("");
  const level = careLevel ? URGENT_LEVELS[careLevel] : undefined;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!reason.trim()) {
      setError("กรุณาระบุเหตุผลที่ปิดเคส");
      return;
    }
    onConfirm(reason.trim(), advisorMessage.trim());
  };

  return (
    <AppDialogShell labelledBy="mh-close-title" onEscape={busy ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId="mh-close-title" title="ปิดเคส" subtitle={studentName} onClose={onClose} busy={busy} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          {level ? (
            <InlineAlert tone="warning">เคสนี้ยังเป็นสี{level} ซึ่งต้องติดตามใกล้ชิด ปิดเมื่อดูแลครบแล้วเท่านั้น</InlineAlert>
          ) : null}
          <div className="space-y-1">
            <label htmlFor="mh-close-reason" className="text-sm font-bold text-slate-700">เหตุผลที่ปิดเคส</label>
            <textarea
              id="mh-close-reason"
              rows={4}
              maxLength={2000}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setError("");
              }}
              aria-invalid={Boolean(error) || undefined}
              aria-describedby="mh-close-hint"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-base outline-none focus:ring-2 focus:ring-blue-500 sm:text-sm"
            />
            <p id="mh-close-hint" className="text-sm text-slate-600">
              เห็นเฉพาะทีมสุขภาพจิต
            </p>
          </div>
          {advisorName ? (
            <div className="space-y-1">
              <label htmlFor="mh-close-advisor-message" className="text-sm font-bold text-slate-700">
                ฝากถึงอาจารย์ผู้ส่งต่อ (ไม่บังคับ)
              </label>
              <textarea
                id="mh-close-advisor-message"
                rows={3}
                maxLength={1000}
                value={advisorMessage}
                onChange={(event) => setAdvisorMessage(event.target.value)}
                aria-describedby="mh-close-advisor-hint"
                placeholder="เช่น ดูแลการเรียนตามปกติ หากขาดเรียนต่อเนื่องให้ส่งต่อใหม่"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-base outline-none focus:ring-2 focus:ring-blue-500 sm:text-sm"
              />
              <p id="mh-close-advisor-hint" className="text-sm text-slate-600">
                {advisorName} จะเห็นข้อความนี้ ไม่ควรใส่รายละเอียดการรักษา
              </p>
            </div>
          ) : null}
          <p className="text-sm text-slate-700">
            นัดที่ยังไม่ถึงจะถูกยกเลิก และเคสที่ปิดแล้วเปิดกลับไม่ได้ ถ้าต้องดูแลต่อให้เปิดเคสใหม่
          </p>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
          <button type="button" onClick={onClose} disabled={busy} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
          <button type="submit" disabled={busy} className={UI_DIALOG_DANGER}>
            <ConfirmSubmitLabel busy={busy}>ปิดเคส</ConfirmSubmitLabel>
          </button>
        </div>
      </form>
    </AppDialogShell>
  );
}
