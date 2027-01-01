"use client";

import { useMemo, useState } from "react";
import { CalendarX2, ClipboardList, Inbox, Send } from "lucide-react";
import { FILTER_CHIP_GROUP, FilterSummaryChip } from "@/components/ui/filter-summary-chip";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { RecordTable, type RecordColumn } from "@/components/ui/record-table";
import { RosterPersonCell, RosterTableCard } from "@/components/ui/roster-table";
import { ROW_MENU_ITEM, RowMenu } from "@/components/ui/row-menu";
import { WorkspaceHeading } from "@/components/ui/workspace-heading";
import { useListPagination } from "@/hooks/use-list-pagination";
import { waitingLabel } from "@/lib/advisor-today";
import {
  CANCELLED_CASE_LABEL, CANCEL_REQUESTED_LABEL, consultationClosedBadgeClassName, consultationClosedStatusLabel, isCancelRequestNote,
} from "@/lib/consultation-close";
import { stripSeedMarkers } from "@/lib/history-display";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { ADVISOR_APPOINTMENT_TOPIC } from "@/lib/student-dashboard";
import { studentLine } from "@/lib/student-id";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";
import { sortScheduledByAppointment } from "./consultation-negotiate";
import { ConsultationReferralDialog } from "./consultation-referral-dialog";
import type { AdvisorConsultationRequestItem, ConsultationRequestStatus, ConsultationTab } from "./types";

type ConsultationRequestsViewProps = {
  consultationRequests: AdvisorConsultationRequestItem[];
  loadingConsultationRequests: boolean;
  consultationStatusMap: Record<ConsultationRequestStatus, { label: string; className: string }>;
  activeTab: ConsultationTab;
  onTabChange: (tab: ConsultationTab) => void;
  formatThaiDateTime: (value: string | null) => string;
  onAcceptRequest: (requestId: string) => void;
  onScheduleAppointment: (requestId: string) => void;
  onRecordConversation: (requestId: string) => void;
  onDirectCancel: (requestId: string) => void;
  onReferralCreated: () => void;
  /** ลิงก์ไปหน้านักศึกษา ไม่มีเมื่อไม่ใช่นักศึกษาในที่ปรึกษา */
  studentLink: (studentId: string) => (() => void) | undefined;
};

const TAB_META: Array<{ id: ConsultationTab; label: string; empty: string }> = [
  { id: "awaiting", label: "รอบันทึกผล", empty: "ไม่มีนัดที่รอบันทึกผล" },
  { id: "pending", label: "รอนัดเวลา", empty: "ไม่มีคำขอที่รอนัดเวลา" },
  { id: "scheduled", label: "นัดแล้ว", empty: "ยังไม่มีนัดที่ยังไม่ถึงเวลา" },
  { id: "closed", label: "จบแล้ว", empty: "ยังไม่มีคำขอที่จบแล้ว" },
];

const tabByStatus: Record<ConsultationRequestStatus, ConsultationTab> = {
  AWAITING_OUTCOME: "awaiting",
  PENDING: "pending",
  ACCEPTED: "pending",
  SCHEDULED: "scheduled",
  CANCEL_REQUESTED: "closed",
  CLOSED: "closed",
  CANCELLED: "closed",
};

/** คำขอแบบข้อความรุ่นเดิม คุยจบได้โดยไม่ต้องนัด */
const isMessageRequest = ({ preferredChannel }: AdvisorConsultationRequestItem) => preferredChannel === "MESSAGE";
const isPast = ({ scheduledAt }: AdvisorConsultationRequestItem, now: Date) => Boolean(scheduledAt && Date.parse(scheduledAt) <= now.getTime());

/** ชื่อช่องทางที่นักศึกษาเลือก */
function channelLabel(request: AdvisorConsultationRequestItem): string {
  if (request.preferredChannel === "IN_PERSON") return "พบตัว";
  if (request.preferredChannel === "ONLINE") return "ออนไลน์";
  if (isMessageRequest(request)) return "ข้อความในระบบ (เดิม)";
  return request.preferredChannelLabel;
}

function closedStatusMeta({ status, advisorNote }: AdvisorConsultationRequestItem, statusMap: ConsultationRequestsViewProps["consultationStatusMap"]) {
  if (status === "CANCELLED") {
    return { label: consultationClosedStatusLabel("CANCELLED", advisorNote) || CANCELLED_CASE_LABEL, className: consultationClosedBadgeClassName("CANCELLED") };
  }
  if (status === "CANCEL_REQUESTED") return { label: CANCEL_REQUESTED_LABEL, className: consultationClosedBadgeClassName("CANCEL_REQUESTED") };
  // คำขอรุ่นเดิมที่ปิดเพราะยกเลิกยังแสดงว่ายกเลิก
  return { label: isCancelRequestNote(advisorNote) ? CANCELLED_CASE_LABEL : statusMap.CLOSED.label, className: consultationClosedBadgeClassName("CLOSED", advisorNote) };
}

/** คำขอและนัดของนักศึกษา แต่ละแถวมีปุ่มหลักปุ่มเดียวตามขั้นที่อยู่ คำสั่งที่ใช้ไม่บ่อยอยู่ในเมนู */
export function ConsultationRequestsView({
  consultationRequests, loadingConsultationRequests, consultationStatusMap, activeTab, onTabChange, formatThaiDateTime,
  onAcceptRequest, onScheduleAppointment, onRecordConversation, onDirectCancel, onReferralCreated, studentLink,
}: ConsultationRequestsViewProps) {
  const [referring, setReferring] = useState<AdvisorConsultationRequestItem | null>(null);
  const now = new Date();

  const countByTab = useMemo(() => {
    const counts: Record<ConsultationTab, number> = { awaiting: 0, pending: 0, scheduled: 0, closed: 0 };
    for (const { status } of consultationRequests) counts[tabByStatus[status]]++;
    return counts;
  }, [consultationRequests]);

  const filtered = useMemo(() => {
    const rows = consultationRequests.filter((item) => tabByStatus[item.status] === activeTab);
    if (activeTab === "scheduled" || activeTab === "awaiting") return sortScheduledByAppointment(rows);
    // รอนานสุดก่อน ลำดับเดียวกับหน้างานวันนี้
    if (activeTab === "pending") return rows.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    return rows;
  }, [activeTab, consultationRequests]);
  const pagination = useListPagination(filtered, activeTab);

  const renderWhen = (request: AdvisorConsultationRequestItem) => {
    const place = [channelLabel(request), request.scheduleLocation].filter(Boolean).join(" · ");
    if (activeTab === "pending") {
      return <><p className="text-slate-900">อยากคุยแบบ{channelLabel(request)}</p><p className="mt-1 text-xs text-slate-600">ส่งคำขอ {waitingLabel(request.createdAt, now)}</p></>;
    }
    if (activeTab === "closed") {
      const { label, className } = closedStatusMeta(request, consultationStatusMap);
      return (
        <>
          <span className={`${STATUS_BADGE_COMPACT} ${className}`}>{label}</span>
          {request.scheduledAt ? <p className="mt-1 text-xs text-slate-600">นัด {formatThaiDateTime(request.scheduledAt)}</p> : null}
          {request.advisorNote && request.advisorNote !== label ? <p className="mt-1 line-clamp-2 text-xs text-slate-600">{request.advisorNote}</p> : null}
        </>
      );
    }
    return <><p className="font-semibold tabular-nums text-slate-900">{formatThaiDateTime(request.scheduledAt)}</p><p className="mt-1 text-xs text-slate-600">{place}</p></>;
  };

  const columns: RecordColumn<AdvisorConsultationRequestItem>[] = [
    { key: "student", label: "นักศึกษา", width: "26%", render: (request) => (
      <RosterPersonCell name={request.studentName} meta={studentLine(request.studentCode, request.year)} onClick={studentLink(request.studentId)} />
    ) },
    { key: "topic", label: "เรื่องที่คุย", width: activeTab === "closed" ? "40%" : "28%", render: ({ topic, note }) => (
      <>
        <p className="text-slate-900">{topic === ADVISOR_APPOINTMENT_TOPIC ? "คุณนัดพบนักศึกษา" : stripSeedMarkers(topic) || topic}</p>
        {note ? <p className="mt-1 line-clamp-2 text-xs text-slate-600">{stripSeedMarkers(note) || note}</p> : null}
      </>
    ) },
    { key: "when", label: activeTab === "pending" ? "นักศึกษาสะดวก" : activeTab === "closed" ? "ผล" : "วันเวลานัด", width: activeTab === "closed" ? "34%" : "24%", render: renderWhen },
  ];

  const renderActions = (request: AdvisorConsultationRequestItem) => {
    const { id, status } = request;
    const waiting = status === "PENDING" || status === "ACCEPTED";
    const messageTalk = status === "ACCEPTED" && isMessageRequest(request);
    const upcoming = status === "SCHEDULED" && !isPast(request, now);
    const canRefer = request.teacherKind === "INSTRUCTOR" && (status === "ACCEPTED" || status === "SCHEDULED");
    return (
      <>
        <RowMenu label={`คำสั่งอื่นของ ${request.studentName}`}>
          {upcoming ? <button type="button" className={ROW_MENU_ITEM} onClick={() => onRecordConversation(id)}><ClipboardList className="size-4" aria-hidden />คุยแล้ว บันทึกผล</button> : null}
          {status === "PENDING" && isMessageRequest(request) ? <button type="button" className={ROW_MENU_ITEM} onClick={() => onAcceptRequest(id)}><Inbox className="size-4" aria-hidden />รับเรื่อง</button> : null}
          {messageTalk ? <button type="button" className={ROW_MENU_ITEM} onClick={() => onScheduleAppointment(id)}><ClipboardList className="size-4" aria-hidden />นัดเวลา</button> : null}
          {canRefer ? <button type="button" className={ROW_MENU_ITEM} onClick={() => setReferring(request)}><Send className="size-4" aria-hidden />ส่งต่อ</button> : null}
          <button type="button" className={`${ROW_MENU_ITEM} !text-red-700 hover:bg-red-50`} onClick={() => onDirectCancel(id)}>
            <CalendarX2 className="size-4" aria-hidden />{waiting ? "ยกเลิกคำขอ" : "ยกเลิกนัด"}
          </button>
        </RowMenu>
        {upcoming ? <button type="button" onClick={() => onScheduleAppointment(id)} className={UI_ACTION_SECONDARY_COMPACT}>เลื่อนนัด</button>
          : waiting && !messageTalk ? <button type="button" onClick={() => onScheduleAppointment(id)} className={UI_ACTION_PRIMARY_COMPACT}>นัดเวลา</button>
          : <button type="button" onClick={() => onRecordConversation(id)} className={UI_ACTION_PRIMARY_COMPACT}>บันทึกผล</button>}
      </>
    );
  };

  return (
    <div className="space-y-6">
      <WorkspaceHeading title="คำขอปรึกษา" description="นัดเวลาให้นักศึกษา แล้วบันทึกผลหลังถึงเวลานัด" />
      {loadingConsultationRequests && consultationRequests.length > 0 ? <LoadingStatus /> : null}

      <div className={FILTER_CHIP_GROUP} role="tablist" aria-label="สถานะคำขอปรึกษา">
        {TAB_META.map((tab) => (
          <FilterSummaryChip key={tab.id} label={tab.label} value={countByTab[tab.id]} selected={activeTab === tab.id} onClick={() => onTabChange(tab.id)} />
        ))}
      </div>

      <RosterTableCard>
        {loadingConsultationRequests && consultationRequests.length === 0 ? (
          <InlineLoader variant="table" flush label="กำลังโหลดคำขอปรึกษา" />
        ) : (
          <>
            <RecordTable
              label="คำขอปรึกษา" items={pagination.pageItems} rowKey={({ id }) => id} columns={columns} actionsWidth="22%"
              actions={activeTab === "closed" ? undefined : renderActions}
              emptyMessage={TAB_META.find(({ id }) => id === activeTab)?.empty ?? "ไม่มีรายการ"}
            />
            {pagination.total > 0 ? (
              <ListPaginationFooter
                total={pagination.total} rangeStart={pagination.rangeStart} rangeEnd={pagination.rangeEnd} currentPage={pagination.currentPage}
                canGoPrev={pagination.canGoPrev} canGoNext={pagination.canGoNext}
                onPrev={() => pagination.setCurrentPage((page) => Math.max(1, page - 1))} onNext={() => pagination.setCurrentPage((page) => page + 1)}
              />
            ) : null}
          </>
        )}
      </RosterTableCard>

      {referring ? (
        <ConsultationReferralDialog
          requestId={referring.id} studentName={referring.studentName} studentCode={referring.studentCode}
          onClose={() => setReferring(null)} onSent={() => { setReferring(null); onReferralCreated(); }}
        />
      ) : null}
    </div>
  );
}
