"use client";

import { useMemo, useState } from "react";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { RecordTable } from "@/components/ui/record-table";
import { RosterPersonCell, RosterSearchInput, RosterSelectFilter, RosterTableCard, RosterToolbarEnd } from "@/components/ui/roster-table";
import { useListPagination } from "@/hooks/use-list-pagination";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { stripSeedMarkers } from "@/lib/history-display";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { studentLine } from "@/lib/student-id";
import { UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";
import type { ObservationRoadmapStep } from "./observation-roadmap";
import { SentMatterDialog } from "./sent-matter-dialog";

export type ObservationSeverity = "LOW" | "MEDIUM" | "HIGH";
export type ObservationStatus = "PENDING" | "ACKNOWLEDGED" | "COMPLETED";

export type ObservationStudentOption = {
  id: string;
  name: string;
  studentId: string | null;
  studyYear?: number | null;
  section?: string | null;
};

export type ObservationRecord = {
  id: string;
  category: string;
  details: string;
  severity: ObservationSeverity;
  observedAt: string;
  createdAt: string;
  status: ObservationStatus;
  advisorRecipients: string[];
  roadmap?: ObservationRoadmapStep[];
  student: ObservationStudentOption;
};

type ObservationReportViewProps = {
  records: ObservationRecord[];
  search: string;
  onSearchChange: (value: string) => void;
  statusBadgeMap: Record<ObservationStatus, string>;
  statusLabelMap: Record<ObservationStatus, string>;
  formatThaiDateTime: (value: string) => string;
};

const STAGES = ["แจ้ง", "รับเรื่อง", "ติดตาม", "จบ"] as const;
const STAGE_INDEX: Record<ObservationStatus, number> = { PENDING: 1, ACKNOWLEDGED: 2, COMPLETED: STAGES.length };
const STATUSES: readonly ObservationStatus[] = ["PENDING", "ACKNOWLEDGED", "COMPLETED"];

const roadmapOf = ({ id, createdAt, roadmap }: ObservationRecord): ObservationRoadmapStep[] =>
  roadmap?.length ? roadmap : [{ key: `reported-${id}`, label: "แจ้งข้อสังเกต", at: createdAt, kind: "reported" }];

/** ข้อสังเกตที่แจ้งที่ปรึกษาของนักศึกษา ผู้แจ้งดูได้ว่าใครรับเรื่องและผลเป็นอย่างไร */
export function ObservationReportView({ records, search, onSearchChange, statusBadgeMap, statusLabelMap, formatThaiDateTime }: ObservationReportViewProps) {
  const nameOrYou = useNameOrYou();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [status, setStatus] = useState<"ALL" | ObservationStatus>("ALL");
  const query = search.trim().toLowerCase();
  const filtered = useMemo(() => records.filter((record) => (status === "ALL" || record.status === status)
    && (!query || [record.student.name, record.student.studentId, record.category, record.details].join(" ").toLowerCase().includes(query))), [query, records, status]);
  const pagination = useListPagination(filtered, `${search}:${status}`);
  const selected = selectedId ? records.find(({ id }) => id === selectedId) : undefined;
  const recipientsOf = ({ advisorRecipients }: ObservationRecord) => advisorRecipients.map((name) => nameOrYou(name)).join(", ");
  const detailsOf = ({ details }: ObservationRecord) => stripSeedMarkers(details) || details;

  return (
    <>
      <RosterTableCard
        toolbar={
          <>
            <RosterSearchInput value={search} onChange={onSearchChange} placeholder="ค้นหาชื่อ รหัส หรือเรื่องที่แจ้ง..." aria-label="ค้นหาข้อสังเกต" />
            <RosterToolbarEnd>
              <RosterSelectFilter value={status} onChange={(value) => setStatus(value as "ALL" | ObservationStatus)} aria-label="กรองสถานะข้อสังเกต">
                <option value="ALL">ทุกสถานะ</option>
                {STATUSES.map((value) => <option key={value} value={value}>{statusLabelMap[value]}</option>)}
              </RosterSelectFilter>
            </RosterToolbarEnd>
          </>
        }
      >
        <RecordTable
          label="เรื่องที่แจ้งที่ปรึกษาท่านอื่น" items={pagination.pageItems} rowKey={({ id }) => id} actionsWidth="14%"
          emptyMessage={query ? "ไม่พบเรื่องที่ตรงกับคำค้น" : "ยังไม่เคยแจ้งเรื่องถึงที่ปรึกษาท่านอื่น"}
          columns={[
            { key: "student", label: "นักศึกษา", width: "24%", render: ({ id, student }) => (
              <RosterPersonCell name={student.name} meta={studentLine(student.studentId, student.studyYear)} onClick={() => setSelectedId(id)} />
            ) },
            { key: "details", label: "เรื่องที่แจ้ง", width: "34%", render: (record) => (
              <><p className="line-clamp-2 text-slate-900">{detailsOf(record)}</p><p className="mt-1 text-xs text-slate-600">{record.category} · {formatThaiDateTime(record.createdAt)}</p></>
            ) },
            { key: "now", label: "ตอนนี้", width: "28%", render: (record) => (
              <>
                <span className="flex flex-wrap gap-1.5">
                  <span className={`${STATUS_BADGE_COMPACT} ${statusBadgeMap[record.status]}`}>{statusLabelMap[record.status]}</span>
                  {record.severity === "HIGH" && record.status !== "COMPLETED" ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span> : null}
                </span>
                <p className="mt-1 text-xs text-slate-600">{roadmapOf(record).some(({ kind }) => kind === "referred") ? "ส่งต่อให้ทีมอื่นแล้ว" : recipientsOf(record) ? `แจ้งถึง ${recipientsOf(record)}` : "ยังไม่มีผู้รับแจ้ง"}</p>
              </>
            ) },
          ]}
          actions={({ id, student }) => (
            <button type="button" onClick={() => setSelectedId(id)} aria-label={`ดูความคืบหน้าของ ${student.name}`} className={UI_ACTION_SECONDARY_COMPACT}>เปิดดู</button>
          )}
        />
        {pagination.total > 0 ? (
          <ListPaginationFooter
            total={pagination.total} rangeStart={pagination.rangeStart} rangeEnd={pagination.rangeEnd} currentPage={pagination.currentPage}
            canGoPrev={pagination.canGoPrev} canGoNext={pagination.canGoNext}
            onPrev={() => pagination.setCurrentPage((page) => Math.max(1, page - 1))} onNext={() => pagination.setCurrentPage((page) => page + 1)}
          />
        ) : null}
      </RosterTableCard>

      {selected ? (
        <SentMatterDialog
          studentName={selected.student.name} subtitle={`${studentLine(selected.student.studentId, selected.student.studyYear)} · ${selected.category}`}
          stages={STAGES} stage={STAGE_INDEX[selected.status]} now={statusLabelMap[selected.status]}
          hint={recipientsOf(selected) ? `แจ้งถึง ${recipientsOf(selected)}` : "ยังไม่มีผู้รับแจ้ง"}
          badges={selected.severity === "HIGH" ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span> : null}
          reasonLabel="สิ่งที่คุณแจ้ง" reason={detailsOf(selected)} steps={roadmapOf(selected)} formatThaiDateTime={formatThaiDateTime} onClose={() => setSelectedId(null)}
        />
      ) : null}
    </>
  );
}
