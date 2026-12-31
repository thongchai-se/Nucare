"use client";

import { useMemo, useState } from "react";
import { Inbox } from "lucide-react";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { RosterSearchInput } from "@/components/ui/roster-table";
import { useListPagination } from "@/hooks/use-list-pagination";
import { sanitizeDisplayNote } from "@/lib/display-note";
import { formatQueueWait } from "@/lib/format-queue-wait";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { formatStudentIdDisplay } from "@/lib/student-id";
import { UI_ACTION_PRIMARY_COMPACT, UI_STATUS_ACTIVE } from "@/lib/ui-classes";
import type { WelfareTask } from "./types";
import { filterWelfareTasks } from "./welfare-queue";

/** เคสที่รองานพัฒนานักศึกษารับ แสดงเรื่องที่ส่งมาให้เลือกรับได้ตรงคน กดแถวเพื่ออ่านเต็ม */
export function PendingCases({ tasks, busy, onAccept, onOpen }: {
  tasks: WelfareTask[];
  busy: boolean;
  onAccept: (caseId: string) => void;
  onOpen: (caseId: string) => void;
}) {
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => filterWelfareTasks(tasks, "PENDING", search), [tasks, search]);
  const pagination = useListPagination(filtered, search, { fixedRowsPerPage: 10 });

  return (
    <DashboardPanel flush>
      <div className="border-b border-slate-100 p-4 sm:px-6">
        <RosterSearchInput value={search} onChange={setSearch} aria-label="ค้นหาเคสที่รอรับ" placeholder="ค้นหาชื่อ รหัส หรือเรื่อง เช่น ค่าเทอม" />
      </div>
      {filtered.length === 0 ? (
        <EmptyState icon={Inbox} title={search.trim() ? "ไม่พบเคสที่ตรงกับคำค้น" : "ไม่มีเคสที่รอรับ"}
          description="เคสที่อาจารย์หรือนักศึกษาส่งมาจะแสดงที่นี่" />
      ) : (
        <ul className="divide-y divide-slate-100">
          {pagination.pageItems.map((task) => {
            const note = sanitizeDisplayNote(task.note);
            return (
            <li key={task.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:px-6">
              <button type="button" onClick={() => onOpen(task.id)}
                className="min-h-11 min-w-0 flex-1 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-semibold text-slate-900 [overflow-wrap:anywhere]">{task.studentName}</span>
                  {task.isUrgent ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span> : null}
                  {task.holder?.mine ? <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_ACTIVE}`}>คุณดูแลอยู่</span> : null}
                </span>
                {note ? <span className="mt-0.5 line-clamp-2 text-sm text-slate-800 [overflow-wrap:anywhere]">{note}</span> : null}
                <span className="mt-0.5 block text-xs text-slate-600 [overflow-wrap:anywhere]">
                  {formatStudentIdDisplay(task.studentCode)} · {formatQueueWait(task.createdAt)} · ส่งต่อโดย {task.owner}
                </span>
              </button>
              {task.holder && !task.holder.mine ? (
                <p className="text-sm text-slate-600 [overflow-wrap:anywhere] sm:w-32 sm:text-center">{task.holder.name} ดูแลอยู่</p>
              ) : (
                <button type="button" disabled={busy} aria-label={`รับเคส ${task.studentName}`} onClick={() => onAccept(task.id)}
                  className={`${UI_ACTION_PRIMARY_COMPACT} min-h-11 justify-center sm:w-32`}>
                  รับเคส
                </button>
              )}
            </li>
            );
          })}
        </ul>
      )}
      {pagination.totalPages > 1 ? (
        <ListPaginationFooter
          total={pagination.total} rangeStart={pagination.rangeStart} rangeEnd={pagination.rangeEnd}
          currentPage={pagination.currentPage} canGoPrev={pagination.canGoPrev} canGoNext={pagination.canGoNext}
          onPrev={() => pagination.setCurrentPage(pagination.currentPage - 1)}
          onNext={() => pagination.setCurrentPage(pagination.currentPage + 1)}
        />
      ) : null}
    </DashboardPanel>
  );
}
