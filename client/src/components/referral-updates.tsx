"use client";

import { useCallback, useEffect, useState } from "react";
import { Send } from "lucide-react";
import { CaseIntakeDialog } from "@/components/case-intake-dialog";
import { CrisisContactDialog } from "@/components/crisis-contact-dialog";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { crisisContactText, crisisCountText } from "@/lib/crisis-contact";
import { isConsultationNotice, isObservation, selectReferralUpdates, type ReferralUpdateAlert } from "@/lib/referral-updates";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_TEXT_LINK } from "@/lib/ui-classes";

const PREVIEW_COUNT = 5;

const formatWhen = (value: string) =>
  new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

/** เรื่องที่ผู้ใช้ต้องรู้หรือติดตามต่อ ซ่อนทั้งส่วนเมื่อไม่มีรายการใหม่ */
export function ReferralUpdates({ viewer = "advisor", onOpenReferrals, onCaseOpened, onAcknowledged }: {
  viewer?: "advisor" | "staff";
  onOpenReferrals?: () => void;
  onCaseOpened?: () => void;
  onAcknowledged?: () => void;
}) {
  const heading = viewer === "staff" ? "เรื่องใหม่ที่ส่งถึงทีม" : "แจ้งเตือนเรื่องส่งต่อ";
  const { pushToast } = useDashboardToast();
  const [contact, setContact] = useState<ReferralUpdateAlert | null>(null);
  const [intake, setIntake] = useState<ReferralUpdateAlert | null>(null);
  const [updates, setUpdates] = useState<ReferralUpdateAlert[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const { data } = await api.get<{ alerts: ReferralUpdateAlert[] }>("/api/alerts/me", { signal });
      if (!signal.aborted) setUpdates(selectReferralUpdates(data.alerts, viewer));
    } catch (loadError) {
      if (!signal.aborted) setError(getApiErrorMessage(loadError, "โหลดรายการไม่สำเร็จ"));
    }
  }, [viewer]);

  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    return () => request.abort();
  }, [load]);

  const finishContact = (title: string, tone: "success" | "error") => {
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
      onAcknowledged?.();
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setBusyId(null);
    }
  };

  if (!updates.length && !error) return null;

  return (
    <DashboardPanel
      title={updates.length ? `${heading} (${updates.length})` : heading}
      icon={Send}
      action={onOpenReferrals ? (
        <button type="button" onClick={onOpenReferrals} className={UI_TEXT_LINK}>ดูการส่งต่อ</button>
      ) : null}
    >
      {error ? <InlineAlert>{error}</InlineAlert> : null}
      <ul className="divide-y divide-slate-100">
        {updates.slice(0, PREVIEW_COUNT).map((item) => (
          <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3.5 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-[1_1_14rem]">
              <p className="text-sm font-semibold text-slate-900">{item.title}</p>
              <p className="mt-1 text-sm text-slate-700 [overflow-wrap:anywhere]">{item.message}</p>
              {item.crisisSignal ? (
                <p className="mt-1 text-sm text-slate-800">
                  {crisisCountText(item.crisisSignal, formatWhen)}
                  {item.crisisSignal.contact?.outcome === "UNREACHABLE" ? ` · ${crisisContactText(item.crisisSignal.contact, formatWhen)}` : ""}
                </p>
              ) : <p className="mt-1 text-xs text-slate-600">{formatWhen(item.createdAt)}</p>}
            </div>
            {item.crisisSignal ? (
              <button type="button" onClick={() => setContact(item)} className={UI_ACTION_PRIMARY_COMPACT}>บันทึกผลการติดต่อ</button>
            ) : <div className="flex flex-wrap gap-2">
              {item.studentId && viewer === "staff" && item.sourceType !== "CaseReferral" && !isConsultationNotice(item) ? (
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
                {viewer === "advisor" ? "อ่านแล้ว" : "รับทราบ"}
              </button>
            </div>}
          </li>
        ))}
      </ul>
      {contact?.studentId && contact.crisisSignal ? (
        <CrisisContactDialog
          studentId={contact.studentId}
          studentName={contact.title}
          detail={crisisCountText(contact.crisisSignal, formatWhen)}
          lastDetectedAt={contact.crisisSignal.lastDetectedAt}
          escalate={{ label: "เปิดเคส", hint: "ดูแลเองหรือส่งให้ทีมสุขภาพจิต", onSelect: () => { setIntake(contact); setContact(null); } }}
          onClose={() => setContact(null)}
          onSaved={(message) => finishContact(message, "success")}
          onStale={(message) => finishContact(message, "error")}
        />
      ) : null}
      {intake?.studentId ? (
        <CaseIntakeDialog
          source={{ kind: "staff", studentId: intake.studentId }}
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
    </DashboardPanel>
  );
}
