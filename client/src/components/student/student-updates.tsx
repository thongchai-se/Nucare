"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { formatThaiDateTime } from "@/lib/student-dashboard";
import { getStudentUpdateHref, getUnreadBadgeLabel, type StudentUpdate } from "@/lib/student-updates";
import { UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";
import { setVisibleInterval } from "@/lib/visible-interval";

const POLL_INTERVAL_MS = 60_000;
const endpoint = "/api/alerts/student-updates";

type Updates = { updates: StudentUpdate[]; unreadCount: number };
type UpdatesContext = Updates & {
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
};

const StudentUpdatesContext = createContext<UpdatesContext | null>(null);

/** โหลดความคืบหน้าที่ยังไม่อ่านครั้งเดียวต่อหน้า ใช้ร่วมกันทั้งเมนูและหน้าแรก */
export function StudentUpdatesProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [state, setState] = useState<Updates>({ updates: [], unreadCount: 0 });
  const latestRequest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latestRequest.current;
    const { data } = await api.get<Updates>(endpoint);
    if (request === latestRequest.current) setState(data);
  }, []);

  useEffect(() => {
    // โหลดไม่สำเร็จให้คงข้อมูลเดิมไว้ แล้วลองใหม่ในรอบถัดไป
    const tick = () => void refresh().catch(() => undefined);
    tick();
    const stop = setVisibleInterval(tick, POLL_INTERVAL_MS);
    return () => {
      stop();
      latestRequest.current += 1;
    };
  }, [pathname, refresh]);

  const value = useMemo<UpdatesContext>(() => ({
    ...state,
    markRead: async (id) => {
      await api.patch(`/api/alerts/${id}/acknowledge`);
      await refresh();
    },
    markAllRead: async () => {
      if (!state.updates[0]) return;
      await api.patch(`${endpoint}/acknowledge`, { seenUntil: state.updates[0].createdAt });
      await refresh();
    },
  }), [refresh, state]);

  return <StudentUpdatesContext.Provider value={value}>{children}</StudentUpdatesContext.Provider>;
}

export function StudentNavBadge({ className = "" }: { className?: string }) {
  const label = getUnreadBadgeLabel(useContext(StudentUpdatesContext)?.unreadCount ?? 0);
  if (!label) return null;
  return (
    <span className={`inline-grid h-5 min-w-5 place-items-center rounded-full bg-red-700 px-1 text-[10px] font-bold leading-none text-white tabular-nums ${className}`}>
      <span aria-hidden="true">{label}</span>
      <span className="sr-only">ยังไม่อ่าน {label} รายการ</span>
    </span>
  );
}

export function StudentUpdatesSection({ className }: { className: string }) {
  const context = useContext(StudentUpdatesContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!context || context.updates.length === 0) return null;
  const { updates, unreadCount, markRead, markAllRead } = context;

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(getApiErrorMessage(cause, "บันทึกว่าอ่านแล้วไม่สำเร็จ"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="home-updates" className={className}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id="home-updates" className="flex min-w-0 items-center gap-2.5 font-display text-lg font-medium text-slate-950">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-800">
            <Bell className="size-4" aria-hidden="true" />
          </span>
          การแจ้งเตือน
        </h2>
        <button type="button" disabled={busy} onClick={() => void run(markAllRead)} className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11`}>
          อ่านแล้วทั้งหมด
        </button>
      </div>
      {error ? <InlineAlert className="mt-3">{error}</InlineAlert> : null}
      <ul className="mt-2 divide-y divide-slate-100">
        {updates.map((update) => {
          const href = getStudentUpdateHref(update.sourceType);
          return (
            <li key={update.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3">
              <div className="min-w-0 flex-1 basis-52">
                <p className="text-sm font-semibold text-slate-950 [overflow-wrap:anywhere]">{update.title}</p>
                <p className="mt-0.5 line-clamp-2 text-sm leading-6 text-slate-600 [overflow-wrap:anywhere]">{update.message}</p>
                <time dateTime={update.createdAt} className="text-xs text-slate-600">{formatThaiDateTime(update.createdAt, "Asia/Bangkok")}</time>
              </div>
              <div className="flex shrink-0 gap-2">
                {href ? (
                  <Link href={href} aria-label={`ดูรายละเอียด ${update.title}`} onClick={() => void markRead(update.id).catch(() => undefined)}
                    className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11`}>
                    ดูรายละเอียด
                  </Link>
                ) : null}
                <button type="button" disabled={busy} aria-label={`อ่านแล้ว ${update.title}`} onClick={() => void run(() => markRead(update.id))}
                  className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11`}>
                  อ่านแล้ว
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {unreadCount > updates.length ? (
        <p className="text-sm text-slate-600">ยังมีอีก {unreadCount - updates.length} รายการ</p>
      ) : null}
    </section>
  );
}
