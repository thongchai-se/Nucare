"use client";

import { Megaphone, Send } from "lucide-react";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import {
  RosterMobileCard,
  RosterMobileList,
  RosterPersonCell,
  RosterRow,
  RosterSearchInput,
  RosterSelectFilter,
  RosterTable,
  RosterTableCard,
  RosterTd,
  RosterToolbarEnd,
} from "@/components/ui/roster-table";
import { useListPagination } from "@/hooks/use-list-pagination";
import { formatRoundName } from "@/lib/student-development-reminder";
import { UI_ACTION_PRIMARY_COMPACT, UI_BUTTON_PRIMARY, UI_PAGE_DESCRIPTION, UI_PAGE_TITLE } from "@/lib/ui-classes";
import { PendingRounds } from "./pending-rounds";
import type { OpenRound, PendingStudent } from "./types";

type TrackingViewProps = {
  searchKeyword: string;
  yearFilter: "ALL" | string;
  yearOptions: string[];
  filteredPendingStudents: PendingStudent[];
  openRounds: OpenRound[];
  /** null = ค้างแบบใดแบบหนึ่ง */
  roundFilter: string | null;
  onRoundFilterChange: (roundId: string | null) => void;
  onSearchKeywordChange: (value: string) => void;
  onYearFilterChange: (value: "ALL" | string) => void;
  onOpenReminder: (student: PendingStudent | null, roundId?: string | null) => void;
};

export function TrackingView({
  searchKeyword,
  yearFilter,
  yearOptions,
  filteredPendingStudents,
  openRounds,
  roundFilter,
  onRoundFilterChange,
  onSearchKeywordChange,
  onYearFilterChange,
  onOpenReminder,
}: TrackingViewProps) {
  const pagination = useListPagination(filteredPendingStudents, `${searchKeyword}:${yearFilter}:${roundFilter}`);
  const pageItems = pagination.pageItems;

  return (
    <div className="space-y-6">
      <div className="ui-split-row flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className={UI_PAGE_TITLE}>ติดตามการทำแบบประเมิน</h1>
          <p className={UI_PAGE_DESCRIPTION}>
            จัดการรายชื่อนักศึกษาที่ค้างประเมินและส่งแจ้งเตือนแบบเฉพาะรายหรือทั้งกลุ่ม
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenReminder(null, roundFilter)}
          disabled={filteredPendingStudents.length === 0}
          className={`${UI_BUTTON_PRIMARY} whitespace-nowrap`}
        >
          <Megaphone className="h-4 w-4" />
          ส่งแจ้งเตือนทั้งหมด
        </button>
      </div>

      <RosterTableCard
        toolbar={
          <>
            <RosterSearchInput value={searchKeyword} onChange={onSearchKeywordChange} />
            <RosterToolbarEnd>
              {openRounds.length > 1 ? (
                <RosterSelectFilter
                  value={roundFilter ?? "ALL"}
                  onChange={(value) => onRoundFilterChange(value === "ALL" ? null : value)}
                  aria-label="กรองตามแบบที่ค้าง"
                >
                  <option value="ALL">ทุกแบบประเมิน</option>
                  {openRounds.map((round) => (
                    <option key={round.id} value={round.id}>
                      {formatRoundName(round)} ({round.pending})
                    </option>
                  ))}
                </RosterSelectFilter>
              ) : null}
              <RosterSelectFilter
                value={yearFilter}
                onChange={onYearFilterChange}
                aria-label="กรองชั้นปี"
              >
                <option value="ALL">ทุกชั้นปี</option>
                {yearOptions.map((year) => (
                  <option key={year} value={year}>
                    ชั้นปี {year}
                  </option>
                ))}
              </RosterSelectFilter>
            </RosterToolbarEnd>
          </>
        }
      >
        <RosterTable
          columns={[
            { key: "student", label: "นักศึกษา", width: "28%" },
            { key: "rounds", label: "แบบที่ยังไม่ทำ", width: "30%" },
            { key: "reminder", label: "แจ้งเตือน", width: "24%" },
            { key: "actions", label: "จัดการ", align: "center", width: "18%" },
          ]}
          emptyMessage="ไม่พบรายชื่อที่ตรงกับคำค้น"
        >
          {pageItems.map((student) => (
            <RosterRow key={student.id}>
              <RosterTd>
                <RosterPersonCell
                  name={student.name}
                  meta={`${student.studentCode || student.id}${student.year && student.year !== "-" ? ` · ปี ${student.year}` : ""}`}
                  avatarText={student.studentCode || student.id}
                />
              </RosterTd>
              <RosterTd>
                <PendingRounds student={student} openRounds={openRounds} />
              </RosterTd>
              <RosterTd>
                <p className="text-sm text-slate-600 [overflow-wrap:anywhere]">{student.lastActive}</p>
              </RosterTd>
              <RosterTd align="center">
                <button
                  type="button"
                  onClick={() => onOpenReminder(student)}
                  className={UI_ACTION_PRIMARY_COMPACT}
                >
                  <Send className="h-3.5 w-3.5" />
                  ส่งข้อความ
                </button>
              </RosterTd>
            </RosterRow>
          ))}
        </RosterTable>

        <RosterMobileList emptyMessage="ไม่พบรายชื่อที่ตรงกับคำค้น">
          {pageItems.map((student) => (
            <RosterMobileCard key={student.id}>
              <p className="text-sm font-bold text-slate-900">{student.name}</p>
              <p className="mt-1 text-xs text-slate-600">
                {student.studentCode || student.id} • ชั้นปี {student.year}
              </p>
              <div className="mt-3">
                <p className="text-xs font-semibold text-slate-600">แบบที่ยังไม่ทำ</p>
                <div className="mt-1"><PendingRounds student={student} openRounds={openRounds} /></div>
              </div>
              <p className="mt-3 text-sm text-slate-600">{student.lastActive}</p>
              <button
                type="button"
                onClick={() => onOpenReminder(student)}
                className={`${UI_ACTION_PRIMARY_COMPACT} mt-4 w-full py-2.5 text-sm`}
              >
                <Send className="h-4 w-4" />
                ส่งข้อความติดตาม
              </button>
            </RosterMobileCard>
          ))}
        </RosterMobileList>

        {pagination.total > 0 ? (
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
      </RosterTableCard>
    </div>
  );
}
