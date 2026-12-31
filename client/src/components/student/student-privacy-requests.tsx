"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { RoleToast } from "@/components/role-toast";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import {
  MY_PRIVACY_REQUESTS_URL, PRIVACY_STATUS_STYLES, privacyReasonSchema, privacyStatusLabel,
  type MyPrivacyRequests, type PrivacyRequestKind, type PrivacyRequestSummary,
} from "@/lib/privacy-requests";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { formatThaiDate } from "@/lib/student-dashboard";
import { UI_DIALOG_CANCEL, UI_DIALOG_DANGER, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

const kinds: { kind: PrivacyRequestKind; title: string; action: string; label: string; note: string }[] = [
  {
    kind: "correction", title: "แก้ไขข้อมูล", action: "ขอแก้ไขข้อมูล", label: "ข้อมูลที่ไม่ถูกต้อง และข้อมูลที่ถูกต้อง",
    note: "ใช้กับข้อมูลที่แก้เองไม่ได้ เช่น ชื่อ รหัส หรือชั้นปี",
  },
  {
    kind: "erasure", title: "ลบข้อมูล", action: "ขอลบข้อมูล", label: "เหตุผลที่ขอลบข้อมูล",
    note: "เมื่อผู้ดูแลอนุมัติ บัญชีและข้อมูลทั้งหมดจะถูกลบถาวร และเข้าสู่ระบบด้วยบัญชีนี้ไม่ได้อีก",
  },
];

/** สิทธิขอแก้ไขและลบข้อมูลของตัวเอง แสดงผลคำขอล่าสุดของแต่ละเรื่อง */
export function StudentPrivacyRequests() {
  const titleId = useId();
  const fieldId = useId();
  const [requests, setRequests] = useState<MyPrivacyRequests | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState<(typeof kinds)[number] | null>(null);
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void api.get<MyPrivacyRequests>(MY_PRIVACY_REQUESTS_URL, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setRequests(data); })
      .catch((loadError) => {
        if (!controller.signal.aborted) setError(getApiErrorMessage(loadError, "โหลดคำขอของคุณไม่สำเร็จ"));
      });
    return () => controller.abort();
  }, [attempt]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!open || busy) return;
    const input = privacyReasonSchema.safeParse(reason);
    if (!input.success) {
      setFormError("กรุณากรอกรายละเอียด ไม่เกิน 500 ตัวอักษร");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      const { data } = await api.post<{ request: PrivacyRequestSummary }>(MY_PRIVACY_REQUESTS_URL, { kind: open.kind, reason: input.data });
      setRequests((current) => ({ correction: null, erasure: null, ...current, [open.kind]: data.request }));
      setNotice("ส่งคำขอแล้ว");
      setOpen(null);
    } catch (saveError) {
      setFormError(getApiErrorMessage(saveError, "ส่งคำขอไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div className="space-y-3 border-t border-slate-200 pt-4">
        <InlineAlert>{error}</InlineAlert>
        <div className="flex sm:w-32"><button type="button" className={UI_DIALOG_CANCEL} onClick={() => { setError(""); setAttempt((value) => value + 1); }}>ลองใหม่</button></div>
      </div>
    );
  }

  return (
    <>
      {kinds.map((item) => {
        const latest = requests?.[item.kind];
        return (
          <div key={item.kind} className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-[1fr_auto] sm:items-center">
            <div className="min-w-0">
              <h3 className="font-semibold text-slate-950">{item.title}</h3>
              {latest ? (
                <div className="mt-1 space-y-1 text-sm text-slate-700">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className={`${STATUS_BADGE_COMPACT} ${PRIVACY_STATUS_STYLES[latest.status]}`}>{privacyStatusLabel(item.kind, latest.status)}</span>
                    ส่งเมื่อ {formatThaiDate(latest.createdAt)}
                  </p>
                  {latest.reviewReason ? <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">เหตุผล: {latest.reviewReason}</p> : null}
                </div>
              ) : <p className="mt-1 text-sm text-slate-700">{item.note}</p>}
            </div>
            <button type="button" className={`${UI_DIALOG_CANCEL} sm:min-w-40`} disabled={!requests || latest?.status === "PENDING"}
              onClick={() => { setReason(""); setFormError(""); setOpen(item); }}>{item.action}</button>
          </div>
        );
      })}
      {open ? (
        <AppDialogShell labelledBy={titleId} panelClassName="max-w-lg" onEscape={busy ? undefined : () => setOpen(null)}>
          <AppDialogHeader titleId={titleId} title={open.action} onClose={() => setOpen(null)} busy={busy} />
          <form noValidate className="space-y-4 overflow-y-auto px-5 py-5 sm:px-6" onSubmit={submit}>
            <p className="text-sm leading-6 text-slate-700">{open.note}</p>
            <div className="space-y-1.5">
              <label htmlFor={fieldId} className="block text-sm font-semibold text-slate-900">{open.label}</label>
              <textarea id={fieldId} required maxLength={500} rows={4} value={reason} disabled={busy} data-dialog-initial-focus=""
                className="w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900 focus:border-[#0057A8] focus:outline-none focus:ring-2 focus:ring-[#0057A8]/30"
                aria-invalid={!!formError} aria-describedby={formError ? `${fieldId}-error` : undefined}
                onChange={(event) => { setReason(event.target.value); setFormError(""); }} />
            </div>
            {formError ? <div id={`${fieldId}-error`}><InlineAlert>{formError}</InlineAlert></div> : null}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-center">
              <button type="button" className={`${UI_DIALOG_CANCEL} sm:max-w-40`} disabled={busy} onClick={() => setOpen(null)}>ยกเลิก</button>
              <button type="submit" className={`${open.kind === "erasure" ? UI_DIALOG_DANGER : UI_DIALOG_PRIMARY} sm:max-w-40`} disabled={busy}>{busy ? "กำลังส่ง…" : "ส่งคำขอ"}</button>
            </div>
          </form>
        </AppDialogShell>
      ) : null}
      <RoleToast open={!!notice} title={notice} onClose={() => setNotice("")} />
    </>
  );
}
