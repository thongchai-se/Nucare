"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { stripSeedMarkers } from "@/lib/history-display";
import { UI_ACTION_SECONDARY_COMPACT, UI_CARD } from "@/lib/ui-classes";

export type Notice = { id: string; title: string; message: string; createdAt: string };

const formatWhen = (value: string) =>
  new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

/** เรื่องที่แจ้งเพื่อทราบ พับไว้เพื่อไม่ให้บังงานที่ต้องทำ และกดอ่านครั้งเดียวได้ทั้งหมด */
export function NoticeDigest({ items, onRead }: {
  items: readonly Notice[];
  /** บันทึกแล้ว ให้หน้าหลักนำรายการออก */
  onRead: (ids: string[]) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!items.length) return null;

  const readAll = async () => {
    if (busy) return;
    const alertIds = items.map((item) => item.id);
    setBusy(true);
    setError("");
    try {
      await api.patch("/api/alerts/acknowledge", { alertIds });
      onRead(alertIds);
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={UI_CARD}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 py-3 sm:px-6">
        <button
          type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}
          className="inline-flex min-h-9 items-center gap-2 text-left text-sm font-semibold text-slate-900"
        >
          <ChevronDown className={`size-4 shrink-0 text-slate-600 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
          แจ้งเพื่อทราบ {items.length.toLocaleString("th-TH")} เรื่อง
        </button>
        <button type="button" disabled={busy} onClick={() => void readAll()} className={UI_ACTION_SECONDARY_COMPACT}>อ่านแล้วทั้งหมด</button>
      </div>
      {error ? <p role="alert" className="px-5 pb-3 text-sm text-red-700 sm:px-6">{error}</p> : null}
      <div id={id} hidden={!open}>
        <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto border-t border-slate-100 px-5 sm:px-6">
          {items.map((item) => (
            <li key={item.id} className="py-3 text-sm [overflow-wrap:anywhere]">
              <p className="font-semibold text-slate-900">{stripSeedMarkers(item.title) || item.title}</p>
              <p className="mt-0.5 text-slate-700">{stripSeedMarkers(item.message) || item.message}</p>
              <p className="mt-0.5 text-xs text-slate-600">{formatWhen(item.createdAt)}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
