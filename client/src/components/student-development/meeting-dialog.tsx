"use client";

import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import {
  formatMeetingShort, MEETING_CHANNEL_OPTIONS, toBangkokDateTime, toMeetingPayload,
  type MeetingFormValues, type StaffMeeting,
} from "@/lib/meeting";
import { UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

const PATH = "/api/student-development/meetings";
const LAST_PLACE_KEY = "nucare.meetingPlace";
const FIELD = "w-full rounded-xl border border-slate-300 bg-white p-3 text-base outline-none focus:ring-2 focus:ring-blue-500 sm:text-sm";
const LABEL = "mb-1 block text-xs font-semibold text-slate-700";

/** นัดที่ยังมาไม่ถึง แยกตามนักศึกษา โหลดไม่ได้ให้หน้าใช้งานต่อได้และบันทึกนัดได้ตามปกติ */
export function useStudentMeetings(enabled: boolean) {
  const [meetings, setMeetings] = useState<StaffMeeting[]>([]);
  const reload = useCallback(async () => {
    if (!enabled) return;
    try {
      const { data } = await api.get<{ meetings: StaffMeeting[] }>(PATH);
      setMeetings(data.meetings);
    } catch {
      setMeetings([]);
    }
  }, [enabled]);

  useEffect(() => { void reload(); }, [reload]);

  const byStudent = useMemo(() => new Map(meetings.map((meeting) => [meeting.studentId, meeting])), [meetings]);
  return { byStudent, reload };
}

export const meetingSummary = (meeting: StaffMeeting): string =>
  `นัดพบ ${formatMeetingShort(meeting.meetAt)} · ${meeting.place}`;

/** หน้าต่างนัดพบ สร้าง เลื่อน และยกเลิกนัดอยู่ที่เดียว */
export function MeetingDialog({ studentId, studentName, meeting, onClose, onChanged }: {
  studentId: string;
  studentName: string;
  meeting: StaffMeeting | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const nameOrYou = useNameOrYou();
  const id = useId();
  const { pushToast } = useDashboardToast();
  const [values, setValues] = useState<MeetingFormValues>(() => ({
    ...(meeting ? toBangkokDateTime(meeting.meetAt) : { date: "", time: "" }),
    place: meeting?.place ?? (typeof window === "undefined" ? "" : window.localStorage.getItem(LAST_PLACE_KEY) ?? ""),
    channel: meeting?.channel ?? "BOTH",
  }));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const locked = Boolean(meeting && !meeting.canManage);
  const set = (patch: Partial<MeetingFormValues>) => {
    setValues((current) => ({ ...current, ...patch }));
    setError("");
  };

  const send = async (request: () => Promise<{ data: { message: string; emailFailed: boolean } }>, fallback: string) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await request();
      pushToast({ title: data.message, tone: data.emailFailed ? "warning" : "success" });
      onChanged();
      onClose();
    } catch (cause) {
      setError(getApiErrorMessage(cause, fallback));
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = toMeetingPayload(values);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    window.localStorage.setItem(LAST_PLACE_KEY, result.payload.place);
    void send(() => api.post(PATH, { studentId, ...result.payload }), "ส่งนัดไม่สำเร็จ กรุณาลองใหม่");
  };

  return (
    <>
      <AppDialogShell labelledBy={`${id}-title`} onEscape={busy ? undefined : onClose} panelClassName="max-w-md">
        <AppDialogHeader titleId={`${id}-title`} title="นัดพบ" subtitle={studentName} onClose={onClose} busy={busy} />
        {locked ? (
          <div className="p-5 sm:p-6">
            <InlineAlert tone="info">
              {nameOrYou(meeting!.createdByName) ?? "เพื่อนร่วมทีม"} นัดไว้แล้ว: {formatMeetingShort(meeting!.meetAt)} · {meeting!.place}
            </InlineAlert>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
              <div className="grid gap-4 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] sm:gap-3">
                <label className="block">
                  <span className={LABEL}>วันที่</span>
                  <input type="date" value={values.date} min={toBangkokDateTime(new Date()).date}
                    onChange={(event) => set({ date: event.target.value })} className={FIELD} />
                </label>
                <label className="block">
                  <span className={LABEL}>เวลา</span>
                  <input type="time" value={values.time} onChange={(event) => set({ time: event.target.value })} className={FIELD} />
                </label>
              </div>
              <label className="block">
                <span className={LABEL}>สถานที่</span>
                <input type="text" value={values.place} maxLength={200} placeholder="เช่น ห้องงานพัฒนานักศึกษา ชั้น 1"
                  onChange={(event) => set({ place: event.target.value })} className={FIELD} />
              </label>
              <fieldset>
                <legend className={LABEL}>แจ้งนักศึกษาทาง</legend>
                <div className="grid grid-cols-3 gap-2">
                  {MEETING_CHANNEL_OPTIONS.map((option) => (
                    <label key={option.value}
                      className={`flex min-h-11 cursor-pointer items-center justify-center rounded-xl border px-2 text-sm font-semibold focus-within:ring-2 focus-within:ring-[#0057A8]/40 ${
                        values.channel === option.value ? "border-[#0057A8] bg-blue-50 text-[#0057A8]" : "border-slate-300 text-slate-800"
                      }`}>
                      <input type="radio" name={`${id}-channel`} value={option.value} checked={values.channel === option.value}
                        onChange={() => set({ channel: option.value })} className="sr-only" />
                      {option.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              {error ? <InlineAlert>{error}</InlineAlert> : null}
            </div>
            <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
              {meeting ? (
                <button type="button" disabled={busy} onClick={() => setConfirmCancel(true)} className={UI_DIALOG_CANCEL}>
                  ยกเลิกนัด
                </button>
              ) : (
                <button type="button" disabled={busy} onClick={onClose} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
              )}
              <button type="submit" disabled={busy} className={UI_DIALOG_PRIMARY}>
                <ConfirmSubmitLabel busy={busy}>{meeting ? "เลื่อนนัด" : "ส่งนัด"}</ConfirmSubmitLabel>
              </button>
            </div>
          </form>
        )}
      </AppDialogShell>
      <ConfirmDialog
        open={confirmCancel}
        title="ยกเลิกนัดนี้"
        description={`${studentName} จะได้รับแจ้งว่านัดถูกยกเลิก`}
        cancelLabel="ไม่ยกเลิก"
        confirmLabel="ยกเลิกนัด"
        loading={busy}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => {
          setConfirmCancel(false);
          void send(() => api.post(`${PATH}/${encodeURIComponent(meeting!.id)}/cancel`), "ยกเลิกนัดไม่สำเร็จ กรุณาลองใหม่");
        }}
      />
    </>
  );
}
