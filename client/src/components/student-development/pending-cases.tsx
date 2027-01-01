"use client";

import { useMemo, useState } from "react";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { RecordTable } from "@/components/ui/record-table";
import { RosterPersonCell, RosterSearchInput, RosterTableCard } from "@/components/ui/roster-table";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { useListPagination } from "@/hooks/use-list-pagination";
import { sanitizeDisplayNote } from "@/lib/display-note";
import { formatQueueWait } from "@/lib/format-queue-wait";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { studentLine } from "@/lib/student-id";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";
import type { WelfareTask } from "./types";
import { filterWelfareTasks } from "./welfare-queue";

/** เคสที่รองานพัฒนานักศึกษารับ แสดงเรื่องที่ส่งมาให้เลือกรับได้ตรงคน กดแถวเพื่ออ่านเต็ม */
export function PendingCases({ tasks, busy, onAccept, onOpen }: {
  tasks: WelfareTask[];
  busy: boolean;
  onAccept: (caseId: string) => void;
  onOpen: (caseId: string) => void;
}) {
  const nameOrYou = useNameOrYou();
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => filterWelfareTasks(tasks, "PENDING", search), [tasks, search]);
  const pagination = useListPagination(filtered, search, { fixedRowsPerPage: 10 });

  return (
    <RosterTableCard toolbar={<RosterSearchInput value={search} onChange={setSearch} aria-label="ค้นหาเคสที่รอรับ" placeholder="ค้นหาชื่อ รหัส หรือเรื่อง เช่น ค่าเทอม" />}>
      <RecordTable
        label="เคสที่รอรับ" items={pagination.pageItems} rowKey={({ id }) => id}
        emptyMessage={search.trim() ? "ไม่พบเคสที่ตรงกับคำค้น" : "ไม่มีเคสที่รอรับ"}
        columns={[
          { key: "student", label: "นักศึกษา", width: "24%", render: (task) => (
            <>
              <RosterPersonCell name={task.studentName} meta={studentLine(task.studentCode)} onClick={() => onOpen(task.id)} />
              {task.isUrgent ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS} mt-1.5`}>ด่วน</span> : null}
            </>
          ) },
          { key: "note", label: "เรื่อง", width: "32%", render: (task) => <p className="line-clamp-2">{sanitizeDisplayNote(task.note) || "ไม่ระบุเรื่อง"}</p> },
          { key: "sender", label: "ส่งต่อโดย", width: "22%", render: (task) => <>{nameOrYou(task.owner)}<p className="mt-1 text-xs text-slate-600">{formatQueueWait(task.createdAt)}</p></> },
        ]}
        actionsWidth="22%"
        actions={(task) => task.holder && !task.holder.mine ? <span className="text-sm text-slate-600">{task.holder.name} ดูแลอยู่</span> : (
          <>
            <button type="button" onClick={() => onOpen(task.id)} aria-label={`อ่านเรื่องของ ${task.studentName}`} className={UI_ACTION_SECONDARY_COMPACT}>อ่าน</button>
            <button type="button" disabled={busy} aria-label={`รับเคส ${task.studentName}`} onClick={() => onAccept(task.id)} className={UI_ACTION_PRIMARY_COMPACT}>รับเคส</button>
          </>
        )}
      />
      {pagination.totalPages > 1 ? (
        <ListPaginationFooter
          total={pagination.total} rangeStart={pagination.rangeStart} rangeEnd={pagination.rangeEnd}
          currentPage={pagination.currentPage} canGoPrev={pagination.canGoPrev} canGoNext={pagination.canGoNext}
          onPrev={() => pagination.setCurrentPage(pagination.currentPage - 1)}
          onNext={() => pagination.setCurrentPage(pagination.currentPage + 1)}
        />
      ) : null}
    </RosterTableCard>
  );
}
