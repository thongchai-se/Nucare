"use client";

import { useCallback, useEffect, useState } from "react";
import { Send } from "lucide-react";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { selectReferralUpdates, type ReferralUpdateAlert } from "@/lib/referral-updates";
import { UI_ACTION_SECONDARY_COMPACT, UI_TEXT_LINK } from "@/lib/ui-classes";

const PREVIEW_COUNT = 5;

const formatWhen = (value: string) =>
  new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

/** ความคืบหน้าของเคสที่ผู้ใช้เป็นคนส่งต่อ ซ่อนทั้งส่วนเมื่อไม่มีรายการใหม่ */
export function ReferralUpdates({ onOpenReferrals }: { onOpenReferrals?: () => void }) {
  const [updates, setUpdates] = useState<ReferralUpdateAlert[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const { data } = await api.get<{ alerts: ReferralUpdateAlert[] }>("/api/alerts/me", { signal });
      if (!signal.aborted) setUpdates(selectReferralUpdates(data.alerts));
    } catch (loadError) {
      if (!signal.aborted) setError(getApiErrorMessage(loadError, "โหลดความคืบหน้าของเคสส่งต่อไม่สำเร็จ"));
    }
  }, []);

  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    return () => request.abort();
  }, [load]);

  const acknowledge = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    setError("");
    try {
      await api.patch(`/api/alerts/${id}/acknowledge`);
      setUpdates((current) => current.filter((item) => item.id !== id));
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "รับทราบไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setBusyId(null);
    }
  };

  if (!updates.length && !error) return null;

  return (
    <DashboardPanel
      title={updates.length ? `ความคืบหน้าเคสส่งต่อ (${updates.length})` : "ความคืบหน้าเคสส่งต่อ"}
      icon={Send}
      action={onOpenReferrals ? (
        <button type="button" onClick={onOpenReferrals} className={UI_TEXT_LINK}>ดูเคสส่งต่อ</button>
      ) : null}
    >
      {error ? <InlineAlert>{error}</InlineAlert> : null}
      <ul className="divide-y divide-slate-100">
        {updates.slice(0, PREVIEW_COUNT).map((item) => (
          <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3.5 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-[1_1_14rem]">
              <p className="text-sm font-semibold text-slate-900">{item.title}</p>
              <p className="mt-1 text-sm text-slate-700 [overflow-wrap:anywhere]">{item.message}</p>
              <p className="mt-1 text-xs text-slate-600">{formatWhen(item.createdAt)}</p>
            </div>
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => void acknowledge(item.id)}
              className={UI_ACTION_SECONDARY_COMPACT}
            >
              รับทราบ
            </button>
          </li>
        ))}
      </ul>
    </DashboardPanel>
  );
}
