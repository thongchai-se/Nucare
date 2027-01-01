"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import {
  CONSULTATION_SIDES, consultationMessage, MESSAGE_LIMIT, SIDE_NAME, TEACHER_KIND_LABEL,
  type ConsultationSide, type StaffConsultation, type StaffConsultationThread,
} from "@/lib/staff-consultation";
import { formatThaiDateTime } from "@/lib/student-dashboard";
import { UI_ACTION_SECONDARY_COMPACT, UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

/** อ่านและตอบเรื่องเดียว ทั้งสองฝ่ายจบเรื่องได้และยังกลับมาอ่านได้ */
export function ConsultationThreadDialog({ side, item, onClose, onChanged, onEnded }: {
  side: ConsultationSide; item: StaffConsultation; onClose: () => void; onChanged: () => void; onEnded: () => void;
}) {
  const nameOrYou = useNameOrYou();
  const id = useId();
  const endRef = useRef<HTMLDivElement>(null);
  const [thread, setThread] = useState<StaffConsultationThread | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<"send" | "close" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const path = `${CONSULTATION_SIDES[side].path}/${encodeURIComponent(item.id)}`;

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const { data } = await api.get<{ consultation: StaffConsultationThread }>(path, { signal });
      if (signal?.aborted) return;
      setThread(data.consultation);
      setError("");
    } catch (cause) {
      if (!signal?.aborted) setError(getApiErrorMessage(cause, "โหลดข้อความไม่สำเร็จ กรุณาลองใหม่"));
    }
  }, [path]);

  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    return () => request.abort();
  }, [load]);

  const messageCount = thread?.messages.length ?? 0;
  useEffect(() => {
    if (messageCount) endRef.current?.scrollIntoView({ block: "end" });
  }, [messageCount]);

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const text = consultationMessage.safeParse(message);
    if (!text.success) return setError("กรุณาเขียนข้อความ");
    setBusy("send");
    setError("");
    try {
      await api.post(`${path}/messages`, { message: text.data });
      setMessage("");
      onChanged();
      await load();
    } catch (cause) {
      setError(getApiErrorMessage(cause, "ส่งข้อความไม่สำเร็จ ข้อความยังอยู่ครบ กรุณาลองใหม่"));
    } finally {
      setBusy(null);
    }
  };

  const end = async () => {
    setBusy("close");
    setError("");
    try {
      await api.post(`${path}/close`);
      onEnded();
    } catch (cause) {
      setError(getApiErrorMessage(cause, "จบเรื่องไม่สำเร็จ กรุณาลองใหม่"));
      setConfirming(false);
      setBusy(null);
    }
  };

  const subtitle = [item.student.studentCode, side === "STUDENT_DEVELOPMENT" ? `${TEACHER_KIND_LABEL[item.teacherKind]} ${nameOrYou(item.teacher.name)}` : null]
    .filter(Boolean).join(" · ");
  return (
    <AppDialogShell labelledBy={`${id}-title`} panelClassName="max-w-2xl" onEscape={busy ? undefined : onClose}>
      <AppDialogHeader titleId={`${id}-title`} title={item.student.name} subtitle={subtitle || undefined} onClose={onClose} busy={Boolean(busy)} />
      <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6" aria-live="polite">
        {thread ? (
          <ol className="space-y-4">
            {thread.messages.map((entry) => {
              const own = entry.side === side;
              return (
                <li key={entry.id} className={`flex flex-col ${own ? "items-end" : "items-start"}`}>
                  <p className="mb-1 text-xs text-slate-600">
                    {nameOrYou(entry.authorName) ?? SIDE_NAME[entry.side]} · {formatThaiDateTime(entry.createdAt)}
                  </p>
                  <p className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-6 [overflow-wrap:anywhere] ${own ? "bg-[#0057A8] text-white" : "bg-slate-100 text-slate-900"}`}>
                    {entry.body}
                  </p>
                </li>
              );
            })}
          </ol>
        ) : error ? (
          <button type="button" onClick={() => void load()} className={UI_ACTION_SECONDARY_COMPACT}>ลองใหม่</button>
        ) : <InlineLoader rows={3} label="กำลังโหลดข้อความ" />}
        <div ref={endRef} />
      </div>
      {error ? <div className="px-5 pb-3 sm:px-6"><InlineAlert>{error}</InlineAlert></div> : null}
      {confirming ? (
        <div className="space-y-3 border-t border-slate-200 bg-slate-50 p-5 text-center">
          <p className="text-sm text-slate-800">จบเรื่องนี้หรือไม่ ทั้งสองฝ่ายจะตอบต่อไม่ได้ แต่ยังกลับมาอ่านได้</p>
          <div className="flex flex-col-reverse justify-center gap-2 sm:flex-row">
            <button type="button" onClick={() => setConfirming(false)} disabled={Boolean(busy)} className={UI_DIALOG_CANCEL}>กลับ</button>
            <button type="button" onClick={() => void end()} disabled={Boolean(busy)} className={UI_DIALOG_PRIMARY}>{busy ? "กำลังบันทึก" : "จบเรื่อง"}</button>
          </div>
        </div>
      ) : thread && thread.status !== "CLOSED" ? (
        <form onSubmit={send} noValidate className="space-y-3 border-t border-slate-200 bg-slate-50 p-5">
          <label htmlFor={`${id}-reply`} className="sr-only">ตอบกลับ</label>
          <textarea
            id={`${id}-reply`} rows={3} maxLength={MESSAGE_LIMIT} value={message} placeholder={`เขียนถึง${CONSULTATION_SIDES[side].peer}`}
            onChange={(event) => setMessage(event.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white p-3 text-base text-slate-900 outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-[#0057A8] sm:text-sm"
          />
          <div className="flex flex-col-reverse justify-center gap-2 sm:flex-row">
            <button type="button" onClick={() => setConfirming(true)} disabled={Boolean(busy)} className={UI_DIALOG_CANCEL}>จบเรื่อง</button>
            <button type="submit" disabled={Boolean(busy)} className={UI_DIALOG_PRIMARY}>{busy === "send" ? "กำลังส่ง" : "ส่งข้อความ"}</button>
          </div>
        </form>
      ) : null}
    </AppDialogShell>
  );
}
