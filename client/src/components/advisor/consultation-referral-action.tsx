"use client";

import { useId, useState, type FormEvent } from "react";
import { z } from "zod";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { UI_ACTION_SECONDARY_COMPACT, UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY } from "@/lib/ui-classes";

const schema = z.strictObject({
  target: z.enum(["COUNSELING_CENTER", "STUDENT_DEVELOPMENT"]),
  reason: z.string().trim().min(1).max(4000),
  isUrgent: z.boolean(),
});

export function ConsultationReferralAction({ requestId, studentName, onSent }: {
  requestId: string;
  studentName: string;
  onSent: () => void;
}) {
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const data = schema.safeParse({ target: form.get("target"), reason: form.get("reason"), isUrgent: form.has("urgent") });
    if (!data.success) {
      setError("กรุณาเลือกปลายทางและระบุข้อมูลส่งต่อ");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.post(`/api/advisor/consultation-requests/${encodeURIComponent(requestId)}/referrals`, data.data);
      setOpen(false);
      onSent();
    } catch (err) {
      setError(getApiErrorMessage(err, "ส่งต่อไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className={`${UI_ACTION_SECONDARY_COMPACT} whitespace-nowrap px-2.5 py-1.5`}
        onClick={() => { setError(""); setOpen(true); }}>
        ส่งต่อ
      </button>
      {open ? (
        <AppDialogShell labelledBy={titleId} panelClassName="max-w-lg" onEscape={busy ? undefined : () => setOpen(false)}>
          <AppDialogHeader titleId={titleId} title="ส่งต่อนักศึกษา" busy={busy} onClose={() => setOpen(false)} />
          <form className="space-y-4 overflow-y-auto p-5" onSubmit={submit}>
            <p className="break-words text-sm font-semibold text-slate-900">{studentName}</p>
            <label className="block space-y-1 text-sm font-semibold text-slate-700">
              <span>หน่วยงานที่รับเรื่อง</span>
              <select name="target" className="block min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3">
                <option value="COUNSELING_CENTER">ผู้เชี่ยวชาญด้านสุขภาพจิต</option>
                <option value="STUDENT_DEVELOPMENT">งานพัฒนานักศึกษา</option>
              </select>
            </label>
            <label className="block space-y-1 text-sm font-semibold text-slate-700">
              <span>ข้อมูลส่งต่อ</span>
              <textarea name="reason" required maxLength={4000} rows={4} className="block w-full rounded-xl border border-slate-300 p-3" />
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700"><AnimatedCheckbox name="urgent" /> เรื่องเร่งด่วน</label>
            <p className="text-sm text-slate-600">ส่งต่อแล้วคำขอปรึกษานี้จะปิดเอง ยกเว้นมีนัดที่ยังไม่ถึงเวลา</p>
            {error ? <InlineAlert>{error}</InlineAlert> : null}
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className={UI_BUTTON_SECONDARY} disabled={busy} onClick={() => setOpen(false)}>ยกเลิก</button>
              <button type="submit" className={UI_BUTTON_PRIMARY} disabled={busy}>{busy ? "กำลังส่งต่อ…" : "ยืนยันการส่งต่อ"}</button>
            </div>
          </form>
        </AppDialogShell>
      ) : null}
    </>
  );
}
