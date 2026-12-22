"use client";

import { useCallback, useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { CareStatusBadge } from "@/components/care-status-badge";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { useListPagination } from "@/hooks/use-list-pagination";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import type { CareLevel } from "@/lib/care-level";
import { UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";

/** สั้นพอให้คิวผลคัดกรองยังเห็นได้โดยไม่ต้องเลื่อนไกล */
const PAGE_SIZE = 5;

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
  const ownerText = formatOverdueOwnerText(item.ownerName);

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3.5 sm:px-6">
      <div className="min-w-0 flex-[1_1_14rem]">
        <p className="text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">
          {item.studentName}
          {item.studentCode ? <span className="ml-2 text-xs font-normal text-slate-600">{item.studentCode}</span> : null}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-700">
          {item.careLevel ? <CareStatusBadge status={item.careLevel} /> : null}
          {item.label}
        </p>
      </div>
      <div className="text-sm sm:text-right">
        <p className="font-semibold tabular-nums text-amber-800">ค้าง {item.days.toLocaleString("th-TH")} วัน</p>
        {ownerText ? <p className="mt-1 text-slate-600 [overflow-wrap:anywhere]">{ownerText}</p> : null}
      </div>
      <button
        type="button"
        aria-label={`${item.caseId ? "ดูเคส" : "ดูรายชื่อ"} ${item.studentName}`}
        className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11 w-full whitespace-nowrap sm:w-24`}
        onClick={() => (item.caseId ? onOpenCase(item.caseId) : onFindStudent(item.studentName))}
      >
        {item.caseId ? "ดูเคส" : "ดูรายชื่อ"}
      </button>
    </li>
  );
}

/** เรื่องที่ค้างเกินกำหนดของทุกทีม หายไปเองเมื่อมีความคืบหน้า ซ่อนทั้งส่วนเมื่อไม่มีรายการ */
export function OverdueWorkPanel({ onOpenCase, onFindStudent }: {
  onOpenCase: (caseId: string) => void;
  onFindStudent: (name: string) => void;
}) {
  const [items, setItems] = useState<OverdueWork[]>([]);
  const [error, setError] = useState("");
  const pagination = useListPagination(items, "overdue-work", { fixedRowsPerPage: PAGE_SIZE });

  const load = useCallback(async (signal?: AbortSignal) => {
    setError("");
    try {
      const { data } = await api.get<{ items: OverdueWork[] }>("/api/student-development/overdue-work", { signal });
      if (!signal?.aborted) setItems(data.items);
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
      title={items.length ? `เรื่องค้างเกินกำหนด (${items.length})` : "เรื่องค้างเกินกำหนด"}
      description={items.length ? "ประสานผู้ดูแลให้ดำเนินการต่อ" : undefined}
      icon={Clock}
      flush
    >
      {error ? (
        <div className="px-5 py-4 sm:px-6">
          <InlineAlert>{error}</InlineAlert>
          <button type="button" onClick={() => void load()} className={`${UI_ACTION_SECONDARY_COMPACT} mt-3`}>ลองใหม่</button>
        </div>
      ) : null}
      <ul className="divide-y divide-slate-100">
        {pagination.pageItems.map((item) => (
          <OverdueWorkRow
            key={item.id}
            item={item}
            onOpenCase={onOpenCase}
            onFindStudent={onFindStudent}
          />
        ))}
      </ul>
      {pagination.total > PAGE_SIZE ? (
        <ListPaginationFooter
          total={pagination.total}
          rangeStart={pagination.rangeStart}
          rangeEnd={pagination.rangeEnd}
          currentPage={pagination.currentPage}
          canGoPrev={pagination.canGoPrev}
          canGoNext={pagination.canGoNext}
          onPrev={() => pagination.setCurrentPage((prev) => Math.max(1, prev - 1))}
          onNext={() => pagination.setCurrentPage((prev) => prev + 1)}
        />
      ) : null}
    </DashboardPanel>
  );
}
