"use client";

import { useCallback, useEffect, useState } from "react";
import { Send } from "lucide-react";
import { CaseIntakeDialog } from "@/components/case-intake-dialog";
import { CrisisContactDialog } from "@/components/crisis-contact-dialog";
import { NoticeDigest } from "@/components/notice-digest";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import type { IntakeOrigin } from "@/lib/case-intake";
import { crisisContactText, crisisCountText } from "@/lib/crisis-contact";
import { isNotice, isObservation, selectReferralUpdates, type ReferralUpdateAlert } from "@/lib/referral-updates";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";

const formatWhen = (value: string) =>
  new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

/** ที่มาของเคสตามชนิดของเรื่องที่แจ้งเข้ามา ไม่รู้ชนิดให้ผู้เปิดเคสเลือกเอง */
const intakeOrigin = (item: ReferralUpdateAlert): IntakeOrigin | undefined => {
  if (isObservation(item)) return "OBSERVATION";
  if (item.sourceType === "StudentWellnessTrend") return "AI_CHAT";
  return item.sourceType === "ConsultationFollowUp" ? "CONSULTATION" : undefined;
};

/** เรื่องที่ต้องติดต่อหรือเปิดเคสแสดงครบทุกเรื่อง เรื่องที่แจ้งเพื่อทราบพับไว้ ซ่อนทั้งส่วนเมื่อไม่มีรายการใหม่ */
export function ReferralUpdates({ onCaseOpened }: { onCaseOpened?: () => void }) {
  const nameOrYou = useNameOrYou();
  const { pushToast } = useDashboardToast();
  const [contact, setContact] = useState<ReferralUpdateAlert | null>(null);
  const [intake, setIntake] = useState<ReferralUpdateAlert | null>(null);
  const [updates, setUpdates] = useState<ReferralUpdateAlert[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const { data } = await api.get<{ alerts: ReferralUpdateAlert[] }>("/api/alerts/me", { signal });
      if (!signal.aborted) setUpdates(selectReferralUpdates(data.alerts));
    } catch (loadError) {
      if (!signal.aborted) setError(getApiErrorMessage(loadError, "โหลดรายการไม่สำเร็จ"));
    }
  }, []);

  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    return () => request.abort();
  }, [load]);

  const finishContact = (title: string, tone: "success" | "warning") => {
    setContact(null);
    pushToast({ title, tone });
    void load(new AbortController().signal);
  };

  const acknowledge = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    setError("");
    try {
      await api.patch(`/api/alerts/${id}/acknowledge`);
      setUpdates((current) => current.filter((item) => item.id !== id));
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setBusyId(null);
    }
  };

  const notices = updates.filter(isNotice);
  const tasks = updates.filter((item) => !isNotice(item));

  return (
    <>
    {tasks.length || error ? <DashboardPanel
      title={`เรื่องใหม่ที่ส่งถึงทีม${tasks.length ? ` ${tasks.length.toLocaleString("th-TH")} เรื่อง` : ""}`}
      icon={Send}
    >
      {error ? <InlineAlert>{error}</InlineAlert> : null}
      <ul className="divide-y divide-slate-100">
        {tasks.map((item) => (
          <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3.5 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-[1_1_14rem]">
              <p className="text-sm font-semibold text-slate-900">{item.title}</p>
              <p className="mt-1 text-sm text-slate-700 [overflow-wrap:anywhere]">{item.message}</p>
              {item.crisisSignal ? (
                <p className="mt-1 text-sm text-slate-800">
                  {crisisCountText(item.crisisSignal, formatWhen)}
                  {item.crisisSignal.contact?.outcome === "UNREACHABLE" ? ` · ${crisisContactText(item.crisisSignal.contact, formatWhen, nameOrYou)}` : ""}
                </p>
              ) : <p className="mt-1 text-xs text-slate-600">{formatWhen(item.createdAt)}</p>}
            </div>
            {item.crisisSignal ? (
              <button type="button" onClick={() => setContact(item)} className={UI_ACTION_PRIMARY_COMPACT}>บันทึกผลการติดต่อ</button>
            ) : <div className="flex flex-wrap gap-2">
              {item.studentId && item.sourceType !== "CaseReferral" ? (
                <button type="button" disabled={busyId !== null} onClick={() => setIntake(item)} className={UI_ACTION_PRIMARY_COMPACT}>
                  เปิดเคส
                </button>
              ) : null}
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void acknowledge(item.id)}
                className={UI_ACTION_SECONDARY_COMPACT}
              >
                รับทราบ
              </button>
            </div>}
          </li>
        ))}
      </ul>
    </DashboardPanel> : null}
    <NoticeDigest items={notices} onRead={(ids) => setUpdates((current) => current.filter(({ id }) => !ids.includes(id)))} />
      {contact?.studentId && contact.crisisSignal ? (
        <CrisisContactDialog
          studentId={contact.studentId}
          studentName={contact.title}
          detail={crisisCountText(contact.crisisSignal, formatWhen)}
          lastDetectedAt={contact.crisisSignal.lastDetectedAt}
          escalate={{ label: "เปิดเคส", hint: "ดูแลเองหรือส่งให้ทีมสุขภาพจิต", onSelect: () => { setIntake(contact); setContact(null); } }}
          onClose={() => setContact(null)}
          onSaved={(message) => finishContact(message, "success")}
          onStale={(message) => finishContact(message, "warning")}
        />
      ) : null}
      {intake?.studentId ? (
        <CaseIntakeDialog
          source={{ kind: "staff", studentId: intake.studentId, origin: intakeOrigin(intake) }}
          studentName={intake.title}
          onClose={() => setIntake(null)}
          onCreated={() => {
            const opened = intake;
            setIntake(null);
            // ข้อสังเกตและเรื่องเร่งด่วนจากแชทถูกปิดพร้อมการเปิดเคสแล้ว เรื่องอื่นต้องรับทราบเอง
            if (isObservation(opened)) setUpdates((current) => current.filter((item) => !isObservation(item) || item.studentId !== opened.studentId));
            else if (opened.crisisSignal) setUpdates((current) => current.filter(({ id }) => id !== opened.id));
            else void acknowledge(opened.id);
            onCaseOpened?.();
          }}
        />
      ) : null}
    </>
  );
}
