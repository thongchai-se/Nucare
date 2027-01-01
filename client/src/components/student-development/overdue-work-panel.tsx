"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CareStatusBadge } from "@/components/care-status-badge";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import type { CareLevel } from "@/lib/care-level";
import { othersOverdue } from "@/lib/development-today";
import { UI_ACTION_SECONDARY_COMPACT, UI_TEXT_LINK } from "@/lib/ui-classes";
import type { WelfareTask } from "./types";

const VISIBLE_ROWS = 4;

export type OverdueWork = {
  id: string;
  /** มีเฉพาะเคสของงานพัฒนานักศึกษา */
  caseId: string | null;
  label: string;
  studentName: string;
  studentCode: string | null;
  ownerName: string | null;
  careLevel: CareLevel | null;
  days: number;
};

/** คืนข้อความผู้ดูแลเฉพาะเมื่อมีผู้ดูแล เพื่อไม่ให้ซ้ำกับสถานะที่ระบุว่ายังไม่มีผู้รับเคส */
export function formatOverdueOwnerText(ownerName: string | null | undefined): string | null {
  const trimmed = ownerName?.trim();
  return trimmed ? `ผู้ดูแล: ${trimmed}` : null;
}

export function OverdueWorkRow({
  item,
  onOpenCase,
  onFindStudent,
}: {
  item: OverdueWork;
  onOpenCase: (caseId: string) => void;
  onFindStudent: (name: string) => void;
}) {
  const nameOrYou = useNameOrYou();
  const ownerText = formatOverdueOwnerText(nameOrYou(item.ownerName));

  return (
    <li className="flex items-start justify-between gap-3 px-5 py-3.5 sm:px-6">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">{item.studentName}</p>
        <p className="mt-0.5 text-xs text-slate-700">{item.label}</p>
        <p className="mt-0.5 text-xs text-slate-600 [overflow-wrap:anywhere]">
          <span className="font-semibold text-amber-800">ค้าง {item.days.toLocaleString("th-TH")} วัน</span>
          {ownerText ? ` · ${ownerText}` : ""}
        </p>
        {item.careLevel ? <div className="mt-1.5"><CareStatusBadge status={item.careLevel} /></div> : null}
      </div>
      <button
        type="button"
        aria-label={`${item.caseId ? "ดูเคส" : "ดูรายชื่อ"} ${item.studentName}`}
        className={`${UI_TEXT_LINK} min-h-6 shrink-0 whitespace-nowrap`}
        onClick={() => (item.caseId ? onOpenCase(item.caseId) : onFindStudent(item.studentName))}
      >
        {item.caseId ? "ดูเคส" : "ดูรายชื่อ"}
      </button>
    </li>
  );
}

/** เรื่องค้างเกินกำหนดที่คนอื่นเป็นผู้ทำ หายไปเองเมื่อมีความคืบหน้า ซ่อนทั้งส่วนเมื่อไม่มีรายการ */
export function OverdueWorkPanel({ cases, currentUserId, onOpenCase, onFindStudent }: {
  /** ใช้ตัดเคสที่อยู่ในรายการงานของตัวเองแล้ว */
  cases: WelfareTask[];
  currentUserId: string;
  onOpenCase: (caseId: string) => void;
  onFindStudent: (name: string) => void;
}) {
  const [loaded, setLoaded] = useState<OverdueWork[]>([]);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const items = useMemo(() => othersOverdue(loaded, cases, currentUserId), [loaded, cases, currentUserId]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError("");
    try {
      const { data } = await api.get<{ items: OverdueWork[] }>("/api/student-development/overdue-work", { signal });
      if (!signal?.aborted) setLoaded(data.items);
    } catch (loadError) {
      if (!signal?.aborted) setError(getApiErrorMessage(loadError, "โหลดเรื่องที่ค้างไม่สำเร็จ"));
    }
  }, []);

  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    return () => request.abort();
  }, [load]);

  if (!items.length && !error) return null;

  return (
    <DashboardPanel
      title={items.length ? `งานค้างของคนอื่น ${items.length.toLocaleString("th-TH")} เรื่อง` : "งานค้างของคนอื่น"}
      description={items.length ? "ผู้ดูแลเป็นคนทำต่อ ช่วยตามได้เมื่อค้างนาน" : undefined}
      flush
    >
      {error ? (
        <div className="px-5 py-4 sm:px-6">
          <InlineAlert>{error}</InlineAlert>
          <button type="button" onClick={() => void load()} className={`${UI_ACTION_SECONDARY_COMPACT} mt-3`}>ลองใหม่</button>
        </div>
      ) : null}
      <ul className="divide-y divide-slate-100">
        {(expanded ? items : items.slice(0, VISIBLE_ROWS)).map((item) => (
          <OverdueWorkRow
            key={item.id}
            item={item}
            onOpenCase={onOpenCase}
            onFindStudent={onFindStudent}
          />
        ))}
      </ul>
      {!expanded && items.length > VISIBLE_ROWS ? (
        <button type="button" onClick={() => setExpanded(true)} className={`${UI_TEXT_LINK} min-h-12 w-full border-t border-slate-100`}>
          ดูอีก {(items.length - VISIBLE_ROWS).toLocaleString("th-TH")} เรื่อง
        </button>
      ) : null}
    </DashboardPanel>
  );
}
