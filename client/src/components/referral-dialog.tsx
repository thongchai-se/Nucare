"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { REFERRAL_TARGET_LABEL } from "@/lib/referral-labels";
import { UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

type ReferralTarget = keyof typeof REFERRAL_TARGET_LABEL;
export type ReferralInput = { target: ReferralTarget; reason: string; isUrgent: boolean };

/** ช่วยเลือกปลายทาง และบอกว่าใครจะอ่านข้อความ */
const TARGET_GUIDE: Record<ReferralTarget, { when: string; reader: string }> = {
  COUNSELING_CENTER: { when: "เครียดมาก ซึมเศร้า เสี่ยงทำร้ายตนเอง หรือควรพบผู้เชี่ยวชาญ", reader: "ผู้เชี่ยวชาญอ่านข้อความนี้ก่อนนัดนักศึกษา" },
  STUDENT_DEVELOPMENT: { when: "ทุน ที่พัก ความเป็นอยู่ การปรับตัว หรือต้องประสานหน่วยงานอื่น", reader: "งานพัฒนานักศึกษาอ่านข้อความนี้ก่อนรับเรื่อง" },
};

/** ฟอร์มส่งต่อของทุกบทบาท ถามว่าส่งให้ใครก่อน แล้วจึงถามเหตุผลและความเร่งด่วน */
export function ReferralDialog({ studentName, studentCode, targets, openTargets, defaultUrgent = false, notice, children, onSubmit, onClose }: {
  studentName: string;
  studentCode: string;
  /** ปลายทางที่บทบาทนี้ส่งได้ */
  targets: readonly ReferralTarget[];
  /** ปลายทางที่ยังไม่มีเรื่องของนักศึกษาคนนี้ค้างอยู่ */
  openTargets: readonly ReferralTarget[];
  defaultUrgent?: boolean;
  /** บอกสิ่งที่เพิ่งทำเสร็จก่อนเปิดฟอร์มนี้ */
  notice?: string;
  /** คำถามเพิ่มเติมท้ายฟอร์ม */
  children?: ReactNode;
  /** คืนข้อความเมื่อส่งไม่สำเร็จ ผู้เรียกปิดฟอร์มเองเมื่อสำเร็จ */
  onSubmit: (input: ReferralInput) => Promise<string | void>;
  onClose: () => void;
}) {
  const id = useId();
  const choices = targets.filter((option) => openTargets.includes(option));
  // เหลือปลายทางเดียวจึงเลือกให้ ถ้ามีสองที่ต้องให้ผู้ส่งตัดสินใจเอง
  const [target, setTarget] = useState<ReferralTarget | null>(choices.length === 1 ? choices[0] : null);
  const [reason, setReason] = useState("");
  const [isUrgent, setIsUrgent] = useState(defaultUrgent);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending) return;
    if (!target) return setError("กรุณาเลือกว่าจะส่งให้ใคร");
    if (!reason.trim()) return setError("กรุณาเขียนเหตุผลที่ส่งต่อ");
    setSending(true);
    setError("");
    const failure = await onSubmit({ target, reason: reason.trim(), isUrgent });
    if (failure) {
      setError(failure);
      setSending(false);
    }
  };

  return (
    <AppDialogShell labelledBy={`${id}-title`} onEscape={sending ? undefined : onClose} panelClassName="max-w-xl">
      <AppDialogHeader titleId={`${id}-title`} title="ส่งต่อนักศึกษา" subtitle={`${studentName} · ${studentCode || "ไม่ระบุรหัส"}`} onClose={onClose} busy={sending} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          {notice ? <InlineAlert tone="success">{notice}</InlineAlert> : null}
          <fieldset disabled={sending}>
            <legend className="mb-2 text-sm font-bold text-slate-700">ส่งให้ใคร</legend>
            <div className="space-y-2">
              {targets.map((option) => {
                const blocked = !openTargets.includes(option);
                return (
                  <label key={option} className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 px-4 py-3 hover:bg-slate-50 has-[:checked]:border-[#0057A8] has-[:checked]:bg-blue-50 has-[:disabled]:cursor-not-allowed has-[:disabled]:bg-slate-50">
                    <input
                      type="radio" name={`${id}-target`} checked={target === option} disabled={blocked}
                      onChange={() => { setTarget(option); setError(""); }} className="mt-1 size-4 shrink-0 accent-[#0057A8]"
                    />
                    <span>
                      <span className="block text-sm font-bold text-slate-900">{REFERRAL_TARGET_LABEL[option]}</span>
                      <span className="mt-0.5 block text-sm text-slate-600">{blocked ? "ส่งไว้แล้วและยังไม่ปิดเรื่อง ไม่ต้องส่งซ้ำ" : TARGET_GUIDE[option].when}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div>
            <label htmlFor={`${id}-reason`} className="text-sm font-bold text-slate-700">เหตุผลที่ส่งต่อ</label>
            <textarea
              id={`${id}-reason`} rows={4} maxLength={4000} value={reason} disabled={sending} onChange={(event) => { setReason(event.target.value); setError(""); }}
              placeholder="สังเกตหรือคุยแล้วพบอะไร และอยากให้ช่วยเรื่องใด" aria-describedby={`${id}-reader`}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-base outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 sm:text-sm"
            />
            <p id={`${id}-reader`} className="mt-1 text-sm text-slate-600">{target ? TARGET_GUIDE[target].reader : "ทีมที่รับเรื่องอ่านข้อความนี้ก่อน"} ไม่ต้องใส่คะแนนประเมิน เพราะเห็นอยู่แล้ว</p>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
            <AnimatedCheckbox checked={isUrgent} disabled={sending} onChange={(event) => setIsUrgent(event.target.checked)} />
            เรื่องด่วน ต้องการให้ติดต่อเร็ว
          </label>
          {children}
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
          <button type="button" onClick={onClose} disabled={sending} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
          <button type="submit" disabled={sending || !choices.length} className={UI_DIALOG_PRIMARY}><ConfirmSubmitLabel busy={sending}>ส่งต่อ</ConfirmSubmitLabel></button>
        </div>
      </form>
    </AppDialogShell>
  );
}
