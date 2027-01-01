"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, CircleAlert, Info, X } from "lucide-react";
import { computeToastElapsedProgress, formatToastCountdownSeconds, type ExpandableToastTone } from "@/lib/expandable-toast";

export type DashboardToastTone = ExpandableToastTone;

export type DashboardToastItem = {
  id: string;
  title: string;
  description?: string;
  tone: DashboardToastTone;
  durationMs: number;
  createdAt: number;
};

export type ToastPlacement = "bottom-right" | "top-right" | "bottom-center";

type DashboardToastStackProps = {
  items: DashboardToastItem[];
  onDismiss: (id: string) => void;
  placement?: ToastPlacement;
};

/** สีเดียวกับป้ายสถานะของระบบ ไอคอนต่างกันทุกแบบเพื่อไม่ให้ต้องแยกด้วยสีอย่างเดียว */
const toneMeta: Record<DashboardToastTone, { Icon: typeof Check; color: string; label: string }> = {
  success: { Icon: Check, color: "bg-emerald-700", label: "สำเร็จ" },
  info: { Icon: Info, color: "bg-[#0057A8]", label: "แจ้งให้ทราบ" },
  warning: { Icon: AlertTriangle, color: "bg-amber-700", label: "โปรดตรวจสอบ" },
  error: { Icon: CircleAlert, color: "bg-red-600", label: "ไม่สำเร็จ" },
};

const placementClass: Record<ToastPlacement, string> = {
  "bottom-right": "bottom-4 right-4 sm:bottom-6 sm:right-6 items-end",
  "top-right": "top-4 right-4 sm:top-6 sm:right-6 items-end",
  "bottom-center": "bottom-4 left-1/2 -translate-x-1/2 sm:bottom-6 items-center",
};

type ToastCardProps = {
  title: string;
  description?: string;
  tone: DashboardToastTone;
  /** 0 = อยู่จนกว่าผู้ใช้จะปิด */
  durationMs: number;
  onDismiss?: () => void;
};

/** กล่องแจ้งผลหลังกดปุ่ม บอกผลที่เกิดขึ้นเป็นตัวหนา และสิ่งที่ต้องรู้หรือทำต่อไว้ใต้กัน */
export function NuCareToastCard({ title, description, tone, durationMs, onDismiss }: ToastCardProps) {
  const { Icon, color, label } = toneMeta[tone];
  const assertive = tone === "error" || tone === "warning";
  const [stopped, setStopped] = useState(durationMs <= 0);
  const [remainingMs, setRemainingMs] = useState(durationMs);
  const remainingRef = useRef(durationMs);
  /** ชี้เมาส์หรือโฟกัสอยู่ถือว่ากำลังอ่าน จึงยังไม่นับต่อ */
  const readingRef = useRef(false);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (stopped) return;
    const tickMs = 100;
    const timer = window.setInterval(() => {
      if (readingRef.current) return;
      remainingRef.current = Math.max(0, remainingRef.current - tickMs);
      setRemainingMs(remainingRef.current);
      if (remainingRef.current > 0) return;
      window.clearInterval(timer);
      onDismissRef.current?.();
    }, tickMs);
    return () => window.clearInterval(timer);
  }, [stopped]);

  return (
    <div
      className="overflow-hidden rounded-xl bg-white shadow-[0_10px_28px_-10px_rgba(15,23,42,0.22),0_2px_8px_-2px_rgba(15,23,42,0.1)]"
      onPointerEnter={() => { readingRef.current = true; }}
      onPointerLeave={() => { readingRef.current = false; }}
      onFocus={() => { readingRef.current = true; }}
      onBlur={() => { readingRef.current = false; }}
    >
      <div className={`flex items-start gap-3 px-4 pt-3 ${stopped ? "pb-3" : "pb-1"}`}>
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white ${color}`} aria-hidden="true">
          <Icon className="h-4 w-4" strokeWidth={2.5} />
        </span>
        {/* อ่านเฉพาะข้อความ ไม่อ่านเลขนับถอยหลังทุกวินาที */}
        <div role={assertive ? "alert" : "status"} className="min-w-0 flex-1 pt-0.5 [overflow-wrap:anywhere]">
          <p className="text-sm font-bold leading-6 text-slate-900"><span className="sr-only">{label}: </span>{title}</p>
          {description ? <p className="text-sm leading-6 text-slate-700">{description}</p> : null}
        </div>
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            className="-mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40"
            aria-label="ปิดข้อความ"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        ) : null}
      </div>

      {stopped ? null : (
        <>
          <p className="px-4 pb-2 pl-14 text-xs leading-5 text-slate-600">
            ปิดเองใน <span className="tabular-nums">{formatToastCountdownSeconds(remainingMs)}</span> วินาที ·{" "}
            <button
              type="button"
              onClick={() => setStopped(true)}
              className="min-h-6 font-semibold text-slate-800 underline decoration-slate-400 underline-offset-2 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40"
            >
              แสดงค้างไว้
            </button>
          </p>
          <div aria-hidden="true" className={`h-0.5 ${color}`} style={{ width: `${computeToastElapsedProgress(remainingMs, durationMs) * 100}%` }} />
        </>
      )}
    </div>
  );
}

/** สแต็ก toast — รองรับตำแหน่ง bottom-right / top-right / bottom-center */
export function DashboardToastStack({
  items,
  onDismiss,
  placement = "bottom-right",
}: DashboardToastStackProps) {
  if (items.length === 0) {
    return null;
  }

  const newestFirst = [...items].reverse();
  const stackDirection = placement === "top-right" ? "flex-col" : "flex-col-reverse";

  return (
    <div
      className={`toast-stack pointer-events-none fixed z-[240] flex w-[min(92vw,22rem)] ${stackDirection} gap-2.5 ${placementClass[placement]}`}
    >
      {newestFirst.map((item, visualIndex) => (
        <div
          key={item.id}
          className="pointer-events-auto w-full origin-bottom"
          style={{ animation: "toast-enter 480ms cubic-bezier(0.16, 1, 0.3, 1) both", animationDelay: `${visualIndex * 40}ms` }}
        >
          <NuCareToastCard
            title={item.title} description={item.description} tone={item.tone} durationMs={item.durationMs}
            onDismiss={() => onDismiss(item.id)}
          />
        </div>
      ))}
    </div>
  );
}

export type RoleToastTone = DashboardToastTone;
