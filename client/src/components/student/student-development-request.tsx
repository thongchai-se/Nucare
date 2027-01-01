"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { HandHeart, Loader2 } from "lucide-react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { promptForHealthConsent } from "@/lib/student-privacy";
import { defaultPreferredChannels, resolvePreferredChannelLabel } from "@/lib/student-dashboard";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_CARD, UI_STATUS_ACTIVE, UI_STATUS_NEUTRAL } from "@/lib/ui-classes";

type DevelopmentRequest = {
  id: string; status: "PENDING" | "ACCEPTED"; preferredChannel: string | null; staffName: string | null; canCancel: boolean;
};
const NOTE_LIMIT = 1200;

/** ขอนัดงานพัฒนานักศึกษาโดยตรง และดูสถานะคำขอที่ยังไม่จบ หน้ารวมแสดงเฉพาะเมื่อมีคำขอ */
export function StudentDevelopmentRequest({ statusOnly = false, onDone }: {
  statusOnly?: boolean; onDone: (title: string, description?: string) => void;
}) {
  const [request, setRequest] = useState<DevelopmentRequest | null>();
  const [open, setOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [channel, setChannel] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);

  const load = useCallback((signal?: AbortSignal) =>
    api.get<{ request: DevelopmentRequest | null }>("/api/student/development-request", { signal })
      .then(({ data }) => { setRequest(data.request); setError(""); })
      .catch((loadError: unknown) => {
        if (!signal?.aborted) setError(getApiErrorMessage(loadError, "โหลดคำขอถึงงานพัฒนานักศึกษาไม่สำเร็จ"));
      }), []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const submit = async () => {
    if (busy || !channel) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post<{ request: DevelopmentRequest | null }>("/api/student/development-requests", {
        preferredChannel: channel, note: note.trim() || undefined,
      });
      setRequest(data.request);
      setOpen(false);
      setNote("");
      setChannel("");
      onDone("ส่งคำขอแล้ว", "งานพัฒนานักศึกษาจะติดต่อคุณ");
    } catch (submitError) {
      if (promptForHealthConsent(submitError, () => void submit())) return;
      setError(getApiErrorMessage(submitError, "ส่งคำขอไม่สำเร็จ กรุณาลองอีกครั้ง"));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (busy || !request) return;
    setBusy(true);
    try {
      await api.post(`/api/student/development-requests/${encodeURIComponent(request.id)}/cancel`);
      setRequest(null);
      onDone("ยกเลิกคำขอแล้ว");
    } catch (cancelError) {
      await load();
      setError(getApiErrorMessage(cancelError, "ยกเลิกคำขอไม่สำเร็จ"));
    } finally {
      setBusy(false);
      setCancelling(false);
    }
  };

  if (statusOnly && !request) return null;
  const accepted = request?.status === "ACCEPTED";

  return (
    <section aria-label="งานพัฒนานักศึกษา" className={`${UI_CARD} p-4 sm:p-5`}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-blue-100 text-blue-800 max-sm:hidden" aria-hidden="true">
          <HandHeart className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-lg font-medium leading-snug text-slate-950">งานพัฒนานักศึกษา</h3>
            {request ? <span className={`${STATUS_BADGE_COMPACT} ${accepted ? UI_STATUS_ACTIVE : UI_STATUS_NEUTRAL}`}>{accepted ? "รับเรื่องแล้ว" : "รอรับเรื่อง"}</span> : null}
          </div>
          <p className="mt-1 text-sm leading-6 text-slate-700">
            {request
              ? accepted ? `${request.staffName ?? "เจ้าหน้าที่"} จะติดต่อคุณทางโทรศัพท์หรืออีเมล`
                : request.preferredChannel ? `รูปแบบที่ขอ · ${resolvePreferredChannelLabel(request.preferredChannel)}` : "ส่งคำขอแล้ว"
              : "ทุนการศึกษา ค่าใช้จ่าย สวัสดิการ และเรื่องอื่นที่อยากให้ช่วย"}
          </p>
        </div>
        {request ? request.canCancel ? (
          <button type="button" className={`${UI_BUTTON_SECONDARY} min-h-11 shrink-0`} onClick={() => setCancelling(true)}>ยกเลิกคำขอ</button>
        ) : null : (
          <button ref={trigger} type="button" aria-haspopup="dialog" disabled={request === undefined} className={`${UI_BUTTON_SECONDARY} min-h-11 shrink-0`} onClick={() => { setError(""); setOpen(true); }}>
            ขอนัด
          </button>
        )}
      </div>
      {error && !open ? (
        <InlineAlert className="mt-3">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>ลองใหม่</button></InlineAlert>
      ) : null}

      {open ? (
        <AppDialogShell labelledBy="development-request-title" panelClassName="max-w-xl" fallbackFocusRef={trigger} onEscape={busy ? undefined : () => setOpen(false)}>
          <AppDialogHeader titleId="development-request-title" title="ขอนัดงานพัฒนานักศึกษา" onClose={() => { if (!busy) setOpen(false); }} />
          {/* fieldset เลื่อนเองไม่ได้ในกรอบ flex จึงให้ div เป็นกรอบเลื่อน */}
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-5 sm:px-6">
          <fieldset disabled={busy} className="min-w-0 space-y-5">
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-slate-900">รูปแบบนัดหมาย</legend>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(defaultPreferredChannels).map(([value, label]) => (
                  <label key={value} className="block cursor-pointer">
                    <input type="radio" name="development-channel" value={value} checked={channel === value} onChange={() => setChannel(value)} className="peer sr-only" />
                    <span className="flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-2 py-2 text-sm font-semibold text-slate-800 peer-checked:border-[#0057A8] peer-checked:bg-[#0057A8] peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-[#0057A8] peer-focus-visible:ring-offset-2">{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block">
              <span className="mb-2 block text-sm font-semibold text-slate-900">เรื่องที่อยากให้ช่วย <span className="font-normal text-slate-600">(ไม่บังคับ)</span></span>
              <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={NOTE_LIMIT} rows={4} placeholder="เช่น เรื่องทุน และวันเวลาที่สะดวก"
                className="w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-900 placeholder:text-slate-500" />
            </label>
            <p className="text-sm leading-6 text-slate-700">อาจารย์ที่ปรึกษาจะทราบว่าคุณขอนัด แต่ไม่เห็นข้อความนี้</p>
            {error ? <InlineAlert>{error}</InlineAlert> : null}
          </fieldset>
          </div>
          <div className="flex shrink-0 flex-col-reverse justify-center gap-3 border-t border-slate-200 p-5 sm:flex-row">
            <button type="button" disabled={busy} className={`${UI_BUTTON_SECONDARY} min-h-11`} onClick={() => setOpen(false)}>ยกเลิก</button>
            <button type="button" disabled={busy || !channel} className={`${UI_BUTTON_PRIMARY} min-h-11`} onClick={() => void submit()}>
              {busy ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : null}ส่งคำขอ
            </button>
          </div>
        </AppDialogShell>
      ) : null}
      <ConfirmDialog open={cancelling} title="ยกเลิกคำขอถึงงานพัฒนานักศึกษาหรือไม่?" confirmLabel="ยกเลิกคำขอ" loading={busy}
        onCancel={() => setCancelling(false)} onConfirm={() => void cancel()} />
    </section>
  );
}
