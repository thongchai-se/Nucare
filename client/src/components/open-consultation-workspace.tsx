"use client";

import { isAxiosError } from "axios";
import { CalendarDays, ChevronDown, Clock, LogOut, MessageSquare, Send, UserCheck } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { CaseIntakeDialog } from "@/components/case-intake-dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CrisisContacts } from "@/components/crisis-contacts";
import { RoleToast } from "@/components/role-toast";
import { ConsultationImageChoice } from "@/components/student/consultation-image-choice";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { useConsultationPolling } from "@/hooks/use-consultation-polling";
import { usePageExitGuard, type PageExitAction, type PageExitGuardRef } from "@/hooks/use-page-exit-guard";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { promptForHealthConsent } from "@/lib/student-privacy";
import {
  CONSULTATION_LONG_WAIT_MS,
  consultationMessageMaxLength,
  consultationMessageSchema,
  consultationModes,
  consultationModeSchema,
  formatChatServiceHours,
  getConsultationClosingSeconds,
  getConsultationPollInterval,
  isLongConsultationWait,
  mergeConsultationSnapshot,
  studentAppointmentPath,
  type ChatHoursSettings,
  type ConsultationAuthor,
  type ConsultationCursor,
  type ConsultationMode,
  type ConsultationSnapshot,
} from "@/lib/open-consultation";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { formatThaiDateTime } from "@/lib/student-dashboard";
import {
  UI_ACTION_PRIMARY_COMPACT,
  UI_ACTION_SECONDARY_COMPACT,
  UI_BUTTON_PRIMARY,
  UI_BUTTON_SECONDARY,
  UI_STATUS_DONE,
  UI_STATUS_NEUTRAL,
} from "@/lib/ui-classes";
import styles from "./open-consultation-workspace.module.css";

const clock = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });
const emptySnapshot: ConsultationSnapshot = { room: null, nextRoom: null, messages: [], hasEarlier: false };
const fallbackChatHours: ChatHoursSettings = {
  chatEnabled: true,
  chatDays: [1, 2, 3, 4, 5],
  chatStart: "08:30",
  chatEnd: "16:30",
};

type Operation =
  | { path: "start"; mode: ConsultationMode }
  | { path: "claim" | "end" | "hospital-referral" | "reveal"; roomId: string }
  | { path: "messages"; roomId: string; body: string; clientMessageId: string };

export function OpenConsultationWorkspace({ audience, exitGuardRef, initialMode }: {
  audience: ConsultationAuthor;
  exitGuardRef: PageExitGuardRef;
  initialMode?: ConsultationMode;
}) {
  const student = audience === "STUDENT";
  const endpoint = student ? "/api/student/consultation-room" : "/api/mental-health/consultation-room";
  const [snapshot, setSnapshot] = useState<ConsultationSnapshot | null>(null);
  const [pendingMode, setPendingMode] = useState<ConsultationMode | null>(null);
  const [hospitalRoomId, setHospitalRoomId] = useState<string | null>(null);
  const [caseRoomId, setCaseRoomId] = useState<string | null>(null);
  const [revealRoomId, setRevealRoomId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [readingEarlier, setReadingEarlier] = useState(false);
  const [pendingExit, setPendingExit] = useState<{ roomId: string; joined: boolean; proceed?: PageExitAction } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [waitNowMs, setWaitNowMs] = useState(() => Date.now());
  const latest = useRef<ConsultationSnapshot | null>(null);
  const entryMode = useRef(student ? initialMode : undefined);
  const leftRoomId = useRef<string | null>(null);
  const closingDeadline = useRef(0);
  const currentRead = useRef<AbortController | null>(null);
  const currentWrite = useRef<AbortController | null>(null);
  const focusStep = useRef(false);
  const stepFocusTarget = useRef<HTMLElement | null>(null);

  const refresh = useCallback(async (earlier = false, signal?: AbortSignal) => {
    const previous = latest.current;
    const sequence = earlier ? previous?.messages[0]?.sequence
      : previous?.room?.joined ? previous.messages.at(-1)?.sequence ?? 0 : undefined;
    if (signal?.aborted || (earlier && (!previous?.room || sequence === undefined))) return false;
    const cursor: ConsultationCursor | undefined = previous?.room && sequence !== undefined
      ? { roomId: previous.room.id, ...(earlier ? { before: sequence } : { after: sequence }) }
      : undefined;
    currentRead.current?.abort();
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    currentRead.current = controller;
    try {
      const response = await api.get<ConsultationSnapshot>(endpoint, { params: cursor, signal: controller.signal });
      if (controller.signal.aborted) return false;
      const data = response.data.room?.id === leftRoomId.current
        ? {
            ...emptySnapshot,
            hours: response.data.hours,
            open: response.data.open,
            nextOpensAt: response.data.nextOpensAt,
          }
        : response.data;
      if (previous?.room && previous.room.id !== data.room?.id) {
        focusStep.current = true;
        setNotice(previous.room.closing?.hospitalReferred ? "ผู้เชี่ยวชาญบันทึกว่าส่งต่อโรงพยาบาลแล้ว" : previous.room.joined ? "จบการสนทนาแล้ว" : "คิวสิ้นสุดแล้ว");
      }
      const incomingClosing = data.room?.closing;
      if (incomingClosing && incomingClosing.endsAt !== previous?.room?.closing?.endsAt) {
        const now = performance.now();
        closingDeadline.current = now + incomingClosing.remainingMs;
        setSecondsLeft(getConsultationClosingSeconds(closingDeadline.current, now));
      }
      const next = mergeConsultationSnapshot(previous, data, cursor);
      // รับโหมดจากลิงก์ครั้งแรกหลังอ่านห้องสำเร็จเมื่ออยู่ในเวลาทำการ ห้องเดิมมีลำดับก่อนเสมอ
      if (entryMode.current && !next.room && next.open !== false) setPendingMode(entryMode.current);
      entryMode.current = undefined;
      latest.current = next;
      setSnapshot(next);
      setWaitNowMs(Date.now());
      setLoadError("");
      return true;
    } catch (error) {
      if (!controller.signal.aborted) setLoadError(getApiErrorMessage(error, "อัปเดตห้องสนทนาไม่สำเร็จ"));
      return false;
    } finally {
      signal?.removeEventListener("abort", abort);
      if (currentRead.current === controller) currentRead.current = null;
    }
  }, [endpoint]);

  const poll = useCallback((signal: AbortSignal) =>
    currentWrite.current || currentRead.current ? Promise.resolve(true) : refresh(false, signal), [refresh]);
  useConsultationPolling(poll, getConsultationPollInterval(audience, snapshot), !snapshot);
  useEffect(() => () => {
    currentRead.current?.abort();
    currentWrite.current?.abort();
  }, []);

  const perform = async (operation: Operation, reloadRoom = true): Promise<boolean> => {
    const { path, ...payload } = operation;
    if (currentWrite.current) return false;
    currentRead.current?.abort();
    const controller = new AbortController();
    currentWrite.current = controller;
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      await api.post(`${endpoint}/${path}`, payload, { signal: controller.signal });
      if (controller.signal.aborted) return false;
      if (path === "start" || path === "claim") focusStep.current = true;
      if (path === "reveal") {
        setNotice("เปิดเผยตัวตนกับผู้เชี่ยวชาญแล้ว");
      }
      if (path === "end" || path === "hospital-referral") {
        const joined = latest.current?.room?.joined;
        leftRoomId.current = latest.current?.room?.id ?? null;
        focusStep.current = true;
        const cleared: ConsultationSnapshot = {
          ...emptySnapshot,
          hours: latest.current?.hours,
          open: latest.current?.open,
          nextOpensAt: latest.current?.nextOpensAt,
        };
        latest.current = cleared;
        setSnapshot(cleared);
        setNotice(path === "hospital-referral" ? "บันทึกการส่งต่อโรงพยาบาลแล้ว" : joined ? "ออกจากห้องแล้ว" : "ยกเลิกคิวแล้ว");
      }
      if (reloadRoom) await refresh();
      return !controller.signal.aborted;
    } catch (error) {
      if (controller.signal.aborted) return false;
      // ยินยอมแล้วทำรายการเดิมต่อเอง ไม่ต้องกดซ้ำ
      if ((path === "start" || path === "reveal") && promptForHealthConsent(error, () => void perform(operation, reloadRoom))) return false;
      setActionError(getApiErrorMessage(error, "ดำเนินการไม่สำเร็จ กรุณาลองใหม่"));
      if (isAxiosError(error) && (error.response?.status === 404 || error.response?.status === 409)) await refresh();
      return false;
    } finally {
      if (currentWrite.current === controller) {
        currentWrite.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  };

  const room = snapshot?.room;
  const next = snapshot?.nextRoom;
  const roomId = room?.id;
  const closing = room?.closing;
  const closesAt = closing?.endsAt;
  const peer = room?.mode === "ANONYMOUS" ? consultationModes.ANONYMOUS.title : room?.peerName || (student ? "ผู้เชี่ยวชาญ" : "นักศึกษา");
  const roomHeadingId = useId();
  const chatHours = snapshot?.hours ?? fallbackChatHours;
  const chatClosed = student && snapshot?.open === false;
  const longWait = student && isLongConsultationWait(room, waitNowMs);

  useEffect(() => {
    if (!student || !room || room.joined) return;
    const createdMs = Date.parse(room.createdAt);
    if (Number.isNaN(createdMs)) return;
    const now = Date.now();
    const elapsed = now - createdMs;
    if (elapsed > CONSULTATION_LONG_WAIT_MS) {
      setWaitNowMs(now);
      return;
    }
    const timer = window.setTimeout(() => {
      setWaitNowMs(Date.now());
    }, CONSULTATION_LONG_WAIT_MS - elapsed + 50);
    return () => window.clearTimeout(timer);
  }, [room, student]);

  const requestExit = useCallback((proceed?: PageExitAction) => {
    const activeRoom = latest.current?.room;
    if (!activeRoom) {
      void proceed?.();
      return;
    }
    setPendingExit((current) => current ?? { roomId: activeRoom.id, joined: activeRoom.joined, proceed });
  }, []);

  const endRoomOnPageHide = useCallback(() => {
    const roomId = latest.current?.room?.id;
    if (!roomId) return;
    void fetch(api.getUri({ url: `${endpoint}/end` }), {
      method: "POST",
      credentials: "include",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId }),
    }).catch(() => {});
  }, [endpoint]);
  usePageExitGuard(Boolean(roomId), requestExit, exitGuardRef, endRoomOnPageHide);

  const confirmExit = async () => {
    if (!pendingExit || currentWrite.current) return;
    const { roomId, proceed } = pendingExit;
    const ended = latest.current?.room?.id !== roomId || await perform({ path: "end", roomId }, !proceed);
    setPendingExit(null);
    if (ended || latest.current?.room?.id !== roomId) void proceed?.();
  };

  useEffect(() => {
    if (!closesAt) return;
    let timer: number | undefined;
    const updateCountdown = () => {
      const now = performance.now();
      const seconds = getConsultationClosingSeconds(closingDeadline.current, now);
      setSecondsLeft(seconds);
      if (seconds > 0) {
        const untilNextSecond = closingDeadline.current - now - (seconds - 1) * 1000;
        timer = window.setTimeout(updateCountdown, Math.ceil(untilNextSecond));
        return;
      }
      if (!document.hidden && !currentWrite.current && !currentRead.current) void refresh();
    };
    updateCountdown();
    return () => window.clearTimeout(timer);
  }, [closesAt, refresh]);

  useLayoutEffect(() => {
    if (!focusStep.current || !stepFocusTarget.current || (student && !roomId && busy)) return;
    focusStep.current = false;
    stepFocusTarget.current.focus();
  }, [busy, roomId, student]);

  return (
    <div className={`min-w-0 space-y-4 ${!student && !room ? "rounded-2xl border border-slate-200 bg-white p-4 sm:p-6" : ""}`}>
      {!student ? (
        <div>
          <h1 ref={!room ? (element) => { stepFocusTarget.current = element; } : undefined} tabIndex={-1}
            className="font-display text-xl font-medium text-slate-950 sm:text-2xl">ห้องสนทนากับนักศึกษา</h1>
        </div>
      ) : null}
      {loadError ? <InlineAlert>{loadError} <button type="button" className="ml-2 underline" onClick={() => void refresh()}>ลองอีกครั้ง</button></InlineAlert> : null}
      {actionError ? <InlineAlert>{actionError}</InlineAlert> : null}
      <RoleToast open={Boolean(notice)} title={notice} tone="info" onClose={() => setNotice("")} />

      {!snapshot && !loadError ? <InlineLoader variant="chat" label="กำลังโหลดห้องสนทนา" /> : null}
      {snapshot && !room && student ? (
        <>
          <div role="status" className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`${STATUS_BADGE_COMPACT} ${chatClosed ? UI_STATUS_NEUTRAL : UI_STATUS_DONE}`}>
                {chatClosed ? "นอกเวลาทำการ" : "เปิดทำการ"}
              </span>
              <p className="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium text-slate-800">
                <Clock className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
                <span className="break-words">เวลาทำการแชท: {formatChatServiceHours(chatHours)}</span>
              </p>
            </div>
            {chatClosed ? (
              <div className="ui-split-row mt-3 flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm leading-6 text-slate-700">
                  {snapshot.nextOpensAt
                    ? `เปิดรับแชทอีกครั้ง ${formatThaiDateTime(snapshot.nextOpensAt, "Asia/Bangkok")}`
                    : "ขณะนี้ปิดรับการเปิดห้องแชทใหม่ชั่วคราว"}
                </p>
                <Link href={studentAppointmentPath} className={`${UI_BUTTON_PRIMARY} min-h-11 shrink-0`}>
                  <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
                  ขอนัดหมาย
                </Link>
              </div>
            ) : null}
          </div>

          <div role="group" aria-label="เลือกโหมดการสนทนา" className="grid min-w-0 grid-cols-2 gap-3 sm:gap-5">
            {consultationModeSchema.options.map((value) => {
              const option = consultationModes[value];
              return (
                <ConsultationImageChoice key={value} {...option} disabled={busy || chatClosed}
                  buttonRef={value === "ANONYMOUS" ? (element) => { stepFocusTarget.current = element; } : undefined}
                  onClick={(event) => {
                    if (chatClosed) return;
                    event.currentTarget.focus({ preventScroll: true });
                    setPendingMode(value);
                  }} />
              );
            })}
          </div>

          <CrisisContacts />

          {pendingMode && !chatClosed ? (
            <ConfirmDialog open loading={busy} tone="primary" title={consultationModes[pendingMode].title}
              description={consultationModes[pendingMode].description}
              confirmLabel={busy ? "กำลังเข้าห้อง…" : "ยืนยันเข้าห้อง"}
              onCancel={() => setPendingMode(null)}
              onConfirm={() => { void perform({ path: "start", mode: pendingMode }).then(() => setPendingMode(null)); }} />
          ) : null}
        </>
      ) : null}

      {snapshot && !room && !student ? (
        next ? (
          <div className="ui-split-row flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-950">มีนักศึกษารอสนทนา</h2>
              <p className="mt-1 text-sm text-slate-700">{consultationModes[next.mode].title}</p>
              <p className="mt-1 text-xs text-slate-600">เข้าคิว {formatThaiDateTime(next.createdAt)}</p>
            </div>
            <button type="button" className={`${UI_BUTTON_PRIMARY} min-h-11`} disabled={busy}
              onClick={() => void perform({ path: "claim", roomId: next.id })}>
              {busy ? "กำลังรับห้อง…" : "รับห้องสนทนา"}
            </button>
          </div>
        ) : <p role="status" className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">ยังไม่มีนักศึกษารอเข้าห้องสนทนา</p>
      ) : null}

      {snapshot && room ? (
        <section aria-labelledby={roomHeadingId} className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-slate-200 px-3 py-2 sm:gap-3 sm:px-6 sm:py-4">
            <div className="flex min-w-0 items-center gap-3">
              <span className="hidden size-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-[#0057a8] sm:grid" aria-hidden="true">
                <MessageSquare className="size-5" />
              </span>
              <h2 id={roomHeadingId} ref={(element) => { stepFocusTarget.current = element; }} tabIndex={-1} aria-live="polite"
                className="min-w-0 break-words text-base font-semibold leading-snug text-slate-950">
                {room.joined ? peer : "รอผู้เชี่ยวชาญรับห้อง"}
              </h2>
            </div>
            <button type="button" className={`${UI_BUTTON_SECONDARY} min-h-11 shrink-0 whitespace-nowrap max-sm:px-3`} disabled={busy || Boolean(closing)}
              onClick={() => requestExit()}>
              <LogOut className="size-4" aria-hidden="true" />
              {room.joined ? "ออกจากห้อง" : "ยกเลิกคิว"}
            </button>
          </div>

          {student && !room.joined ? (
            longWait ? (
              <div role="status" className="space-y-2.5 border-b border-slate-200 bg-amber-50/60 px-3 py-3 sm:px-6">
                <div className="ui-split-row flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm leading-6 text-slate-800">
                    ยังไม่มีผู้เชี่ยวชาญรับห้องสนทนา ระบบยังเก็บคิวของคุณไว้ คุณรอต่อได้หรือขอนัดหมายล่วงหน้า
                  </p>
                  <Link href={studentAppointmentPath} className={`${UI_ACTION_PRIMARY_COMPACT} min-h-10 shrink-0`}>
                    <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
                    ขอนัดหมาย
                  </Link>
                </div>
                <CrisisContacts compact />
              </div>
            ) : (
              <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 sm:px-6">
                <CrisisContacts compact />
              </div>
            )
          ) : null}

          {student && room.joined ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 sm:px-6">
              <CrisisContacts compact />
              {room.mode === "ANONYMOUS" ? (
                <button
                  type="button"
                  disabled={busy || Boolean(closing)}
                  onClick={() => setRevealRoomId(room.id)}
                  className={`${UI_ACTION_SECONDARY_COMPACT} min-h-10 shrink-0`}
                >
                  <UserCheck className="size-3.5 shrink-0" aria-hidden="true" />
                  เปิดเผยตัวตนกับผู้เชี่ยวชาญ
                </button>
              ) : null}
            </div>
          ) : null}

          {!student && room.joined && room.mode === "IDENTIFIED" ? (
            <div className="flex flex-wrap justify-end gap-2 border-b border-slate-200 px-3 py-2 sm:px-6">
              <button type="button" className={UI_BUTTON_SECONDARY} disabled={busy || Boolean(closing)}
                onClick={() => setCaseRoomId(room.id)}>เปิดเคสติดตามต่อ</button>
              <button type="button" className={UI_BUTTON_SECONDARY} disabled={busy || Boolean(closing)}
                onClick={() => setHospitalRoomId(room.id)}>ส่งต่อโรงพยาบาลและปิดห้อง</button>
            </div>
          ) : null}

          {!student && room.joined ? (
            /* แนวทางเบื้องต้นรอการอนุมัติจากคณะ (Guidance pending faculty approval — keep out of UI text) */
            <details className="group border-b border-slate-200 bg-slate-50/80 px-3 py-2 sm:px-6">
              <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1 text-sm font-semibold text-slate-800 hover:text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800 [&::-webkit-details-marker]:hidden">
                <span>แนวทางเมื่อนักศึกษาอาจอยู่ในอันตราย</span>
                <ChevronDown className="size-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <ul className="mt-2 list-disc space-y-1.5 pb-1 pl-5 text-sm leading-6 text-slate-700">
                <li>ถามตรงไปตรงมาเรื่องความปลอดภัยและสถานที่ที่นักศึกษาอยู่ตอนนี้</li>
                <li>อยู่พูดคุยต่อเนื่องในบทสนทนา ไม่ปล่อยให้นักศึกษาอยู่ลำพัง</li>
                <li>แจ้งสายด่วนสุขภาพจิต 1323 (24 ชั่วโมง) หรือฉุกเฉิน 1669</li>
                <li>ชวนให้นักศึกษาเลือก “เปิดเผยตัวตนกับผู้เชี่ยวชาญ” ในห้องแชทเพื่อให้ช่วยเหลือต่อได้</li>
                <li>แจ้งหัวหน้าทีมตามแนวทางของคณะ</li>
              </ul>
            </details>
          ) : null}

          <ConsultationThread key={room.id} snapshot={snapshot} audience={audience} peer={peer} busy={busy} waiting={!room.joined}
            closingSeconds={closing ? secondsLeft : null}
            loadingEarlier={readingEarlier}
            onEarlier={async () => {
              setReadingEarlier(true);
              await refresh(true);
              setReadingEarlier(false);
            }}
            onSend={(body, clientMessageId) => perform({ path: "messages", roomId: room.id, body, clientMessageId })}
          />
        </section>
      ) : null}
      <ConfirmDialog open={Boolean(pendingExit)} loading={busy} tone="danger" title="ออกจากห้องสนทนา?"
        description={pendingExit?.joined ? "ห้องจะปิดสำหรับอีกฝ่ายและระบบจะลบข้อความ" : "ระบบจะยกเลิกคิวสนทนาของคุณ"}
        cancelLabel={pendingExit?.joined ? "คุยต่อ" : "รอต่อ"} confirmLabel="ออกจากห้อง"
        onCancel={() => setPendingExit(null)} onConfirm={() => { void confirmExit(); }} />
      <ConfirmDialog open={Boolean(revealRoomId && room?.id === revealRoomId && room.mode === "ANONYMOUS")} loading={busy} tone="primary"
        title="เปิดเผยตัวตนกับผู้เชี่ยวชาญ?"
        description="ผู้เชี่ยวชาญในห้องนี้จะเห็นชื่อของคุณ และไม่สามารถเปลี่ยนกลับเป็นไม่ระบุตัวตนได้ในห้องนี้"
        cancelLabel="ยังไม่เปิดเผย"
        confirmLabel={busy ? "กำลังเปิดเผยตัวตน…" : "ยืนยันเปิดเผยตัวตน"}
        onCancel={() => setRevealRoomId(null)}
        onConfirm={() => {
          if (!revealRoomId) return;
          void perform({ path: "reveal", roomId: revealRoomId }).then(() => setRevealRoomId(null));
        }} />
      {caseRoomId && room?.id === caseRoomId ? (
        <CaseIntakeDialog source={{ kind: "room", roomId: caseRoomId }} studentName={room.peerName ?? undefined}
          onClose={() => setCaseRoomId(null)}
          onCreated={() => {
            setCaseRoomId(null);
            setNotice("เปิดเคสแล้ว ดูต่อได้ที่เคสที่ดูแล");
          }} />
      ) : null}
      <ConfirmDialog open={Boolean(hospitalRoomId && room?.id === hospitalRoomId)} loading={busy} tone="danger"
        title="ส่งต่อโรงพยาบาลและปิดห้อง"
        description="ระบบจะบันทึกผลการส่งต่อ ปิดห้อง และลบข้อความสนทนา"
        confirmLabel="บันทึกและปิดห้อง" focusCancel
        onCancel={() => setHospitalRoomId(null)}
        onConfirm={() => {
          if (!hospitalRoomId) return;
          void perform({ path: "hospital-referral", roomId: hospitalRoomId }).then(() => setHospitalRoomId(null));
        }} />
    </div>
  );
}

function ConsultationThread({ snapshot, audience, peer, busy, waiting, closingSeconds, loadingEarlier, onEarlier, onSend }: {
  snapshot: ConsultationSnapshot;
  audience: ConsultationAuthor;
  peer: string;
  busy: boolean;
  waiting: boolean;
  closingSeconds: number | null;
  loadingEarlier: boolean;
  onEarlier: () => Promise<void>;
  onSend: (body: string, clientMessageId: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState("");
  const closing = closingSeconds !== null;
  const fieldId = useId();
  const requestId = useRef("");
  const thread = useRef<HTMLDivElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const atBottom = useRef(true);
  const previousView = useRef<{ first?: number; last?: number; height: number } | null>(null);
  const { messages, hasEarlier } = snapshot;
  const first = messages[0]?.sequence;
  const last = messages.at(-1);

  useEffect(() => {
    if (waiting) return;
    // คีย์บอร์ดบนมือถือเปลี่ยนพื้นที่ที่มองเห็น แม้ความสูงของหน้าไม่เปลี่ยน
    const viewport = window.visualViewport;
    const target = viewport ?? window;
    const fitViewport = () => {
      const height = viewport && viewport.scale <= 1.01 ? viewport.height : window.innerHeight;
      thread.current?.style.setProperty("--consultation-visible-height", `${height}px`);
    };
    const list = transcript.current;
    const observer = list ? new ResizeObserver(() => {
      if (atBottom.current) list.scrollTop = list.scrollHeight;
    }) : null;
    fitViewport();
    target.addEventListener("resize", fitViewport);
    if (list) observer?.observe(list);
    return () => {
      target.removeEventListener("resize", fitViewport);
      observer?.disconnect();
    };
  }, [waiting]);

  useLayoutEffect(() => {
    const list = transcript.current;
    const previous = previousView.current;
    if (!list) return;
    if (previous?.first && first && first < previous.first) {
      list.scrollTop += list.scrollHeight - previous.height;
    } else if (!previous || (last?.sequence !== previous.last && (atBottom.current || last?.author === audience))) {
      list.scrollTop = list.scrollHeight;
    }
    previousView.current = { first, last: last?.sequence, height: list.scrollHeight };
  }, [audience, first, last]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const message = consultationMessageSchema.safeParse(draft);
    if (waiting || closing || busy || !message.success) return;
    const sentId = requestId.current ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    if (await onSend(message.data, sentId) && requestId.current === sentId) {
      setDraft("");
      requestId.current = "";
    }
  };

  return (
    <div ref={thread} className={`${styles.thread} min-w-0 ${waiting ? styles.waitingThread : ""}`}>
      <div className={`${styles.timeline} relative`}>
        <div ref={transcript} role="log" aria-label="ข้อความสนทนา" tabIndex={closing ? -1 : 0}
          onScroll={(event) => {
            const list = event.currentTarget;
            atBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
          }}
          className={`${styles.log} space-y-3 overflow-y-auto overscroll-contain bg-slate-50 px-3 py-3 sm:px-6 sm:py-5`}>
          {hasEarlier ? (
            <button type="button" disabled={loadingEarlier || busy || closing} onClick={() => void onEarlier()}
              className={`${UI_BUTTON_SECONDARY} mx-auto flex min-h-11`}>
              โหลดข้อความก่อนหน้า
            </button>
          ) : null}
          {loadingEarlier && <InlineLoader variant="text" label="กำลังโหลดข้อความก่อนหน้า" />}
          {messages.length === 0 ? (
            <div className="grid h-full place-content-center gap-2 px-2 text-center">
              <MessageSquare className="mx-auto size-6 text-slate-500" aria-hidden />
              <p id={waiting ? `${fieldId}-waiting` : undefined} className="text-sm leading-6 text-slate-600">
                {waiting ? "ส่งข้อความได้เมื่อผู้เชี่ยวชาญเข้าห้อง" : "ยังไม่มีข้อความ"}
              </p>
            </div>
          ) : null}
          {messages.map((message) => {
            const mine = message.author === audience;
            return (
              <div key={message.sequence} className={`flex flex-col gap-1 ${mine ? "items-end" : "items-start"}`}>
                <p className="break-words text-xs text-slate-600">{mine ? "คุณ" : peer} <time dateTime={message.createdAt} className="ml-1">{clock.format(new Date(message.createdAt))}</time></p>
                  <p className={`max-w-[min(88%,42rem)] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-6 [overflow-wrap:anywhere] ${
                  mine ? "bg-[#0057a8] text-white" : "border border-slate-200 bg-white text-slate-950"
                }`}>{message.body}</p>
              </div>
            );
          })}
        </div>
        {closing ? (
          <div className="absolute inset-0 grid place-items-center bg-slate-50/90 p-4">
            <InlineAlert tone="info" role="status" className="w-fit max-w-full bg-white">
              <p className="break-words">{snapshot.room?.closing?.hospitalReferred ? "ผู้เชี่ยวชาญบันทึกว่าส่งต่อโรงพยาบาลแล้ว" : `${peer} ออกจากห้องแล้ว`}</p>
              <p role="timer" aria-live="off" className="mt-1 font-semibold text-slate-900 tabular-nums">
                {closingSeconds > 0 ? `กำลังจบการสนทนาในอีก ${closingSeconds} วินาที` : "กำลังจบการสนทนา…"}
              </p>
            </InlineAlert>
          </div>
        ) : null}
      </div>
      <form onSubmit={(event) => void submit(event)} className={`${styles.composer} flex shrink-0 items-end gap-2 border-t border-slate-200 bg-white px-3 py-2 sm:gap-3 sm:px-6 sm:py-4`}>
        <div className="min-w-0 flex-1">
          <label htmlFor={fieldId} className="sr-only">ข้อความ</label>
          <textarea ref={input} id={fieldId} value={draft} disabled={waiting || closing} rows={1} maxLength={consultationMessageMaxLength}
            placeholder="พิมพ์ข้อความ"
            aria-describedby={waiting ? `${fieldId}-waiting` : undefined}
            onChange={(event) => { setDraft(event.target.value); requestId.current = ""; }}
            className={`${styles.input} block min-h-11 max-h-48 w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-2 text-base leading-6 text-slate-950 placeholder:text-slate-500 disabled:bg-slate-50 lg:min-h-16`} />
        </div>
        <button type="submit" className={`${UI_BUTTON_PRIMARY} min-h-11 min-w-11 shrink-0 max-lg:px-3`} disabled={waiting || closing || !draft.trim() || busy}
          onMouseDown={(event) => { if (document.activeElement === input.current) event.preventDefault(); }}>
          <Send className="size-5 lg:size-4" aria-hidden />
          <span className="sr-only lg:not-sr-only">{busy ? "กำลังส่ง…" : "ส่งข้อความ"}</span>
        </button>
      </form>
    </div>
  );
}
