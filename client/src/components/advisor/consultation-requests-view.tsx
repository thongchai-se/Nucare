"use client";

import { ConsultationReferralAction } from "./consultation-referral-action";

import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { useMemo } from "react";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { FilterSummaryChip } from "@/components/ui/filter-summary-chip";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import {
  RosterMobileCard,
  RosterMobileList,
  RosterPersonCell,
  RosterRow,
  RosterTable,
  RosterTableCard,
  RosterTd,
  RosterWideFallback,
} from "@/components/ui/roster-table";
import { useListPagination } from "@/hooks/use-list-pagination";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { formatStudentIdDisplay } from "@/lib/student-id";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SCHEDULE_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_PAGE_DESCRIPTION, UI_PAGE_TITLE } from "@/lib/ui-classes";
import {
  CANCELLED_CASE_LABEL,
  CANCEL_REQUESTED_LABEL,
  consultationClosedBadgeClassName,
  consultationClosedStatusLabel,
  isCancelRequestNote,
} from "@/lib/consultation-close";
import { stripSeedMarkers } from "@/lib/history-display";
import { sortScheduledByAppointment } from "./consultation-negotiate";
import type {
  AdvisorConsultationRequestItem,
  ConsultationRequestStatus,
  ConsultationTab,
} from "./types";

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
  onDirectCancel: (requestId: string, noShow?: boolean) => void;
  onReferralCreated: () => void;
  /** ลิงก์ไปหน้านักศึกษา ไม่มีเมื่อไม่ใช่นักศึกษาในที่ปรึกษา */
  studentLink: (studentId: string) => (() => void) | undefined;
};


const TAB_META: Array<{ id: ConsultationTab; label: string; empty: string }> = [
  { id: "awaiting", label: "รอบันทึกผล", empty: "ไม่มีนัดที่รอบันทึกผล" },
  { id: "pending", label: "รอรับเรื่อง", empty: "ไม่มีคำขอที่รอรับเรื่อง" },
  { id: "accepted", label: "รอนัด", empty: "ไม่มีคำขอที่รอนัด" },
  { id: "scheduled", label: "นัดหมายแล้ว", empty: "ยังไม่มีนัดที่ยืนยันแล้ว" },
  { id: "closed", label: "ปิด/ยกเลิก", empty: "ยังไม่มีคำขอที่ปิดหรือยกเลิก" },
];

const tabByStatus: Record<ConsultationRequestStatus, ConsultationTab> = {
  AWAITING_OUTCOME: "awaiting",
  PENDING: "pending",
  ACCEPTED: "accepted",
  SCHEDULED: "scheduled",
  CANCEL_REQUESTED: "closed",
  CLOSED: "closed",
  CANCELLED: "closed",
};

export function ConsultationRequestsView({
  consultationRequests,
  loadingConsultationRequests,
  consultationStatusMap,
  activeTab,
  onTabChange,
  formatThaiDateTime,
  onAcceptRequest,
  onScheduleAppointment,
  onRecordConversation,
  onDirectCancel,
  onReferralCreated,
  studentLink,
}: ConsultationRequestsViewProps) {

  const countByTab = useMemo(() => {
    const counts: Record<ConsultationTab, number> = { awaiting: 0, pending: 0, accepted: 0, scheduled: 0, closed: 0 };
    for (const { status } of consultationRequests) counts[tabByStatus[status]]++;
    return counts;
  }, [consultationRequests]);

  const filtered = useMemo(() => {
    const rows = consultationRequests.filter((item) => tabByStatus[item.status] === activeTab);
    if (activeTab === "scheduled" || activeTab === "awaiting") return sortScheduledByAppointment(rows);
    // รอนานสุดก่อน ลำดับเดียวกับหน้างานวันนี้
    if (activeTab === "pending" || activeTab === "accepted") return rows.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    return rows;
  }, [activeTab, consultationRequests]);

  const pagination = useListPagination(filtered, activeTab);
  const pageItems = pagination.pageItems;

  const emptyLabel = TAB_META.find((tab) => tab.id === activeTab)?.empty ?? "ไม่มีรายการ";

  const showActionsColumn = activeTab !== "closed";
  const tabGridClass = "grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5";

  const scheduledColumns = showActionsColumn
    ? [
        { key: "student", label: "นักศึกษา", width: "23%" },
        { key: "when", label: "วันเวลานัด", width: "18%" },
        { key: "topic", label: "หัวข้อ / สถานที่", width: "19%", wideOnly: true },
        { key: "actions", label: "จัดการ", align: "center" as const, width: "40%" },
      ]
    : [
        { key: "student", label: "นักศึกษา", width: "32%" },
        { key: "when", label: "วันเวลานัด", width: "34%" },
        { key: "topic", label: "หัวข้อ / สถานที่", width: "34%" },
      ];

  const defaultColumns = showActionsColumn
    ? [
        { key: "student", label: "นักศึกษา", width: "23%" },
        { key: "topic", label: "หัวข้อ / ช่องทาง", width: "19%", wideOnly: true },
        { key: "status", label: "สถานะ / นัด", width: "18%" },
        { key: "actions", label: "จัดการ", align: "center" as const, width: "40%" },
      ]
    : [
        { key: "student", label: "นักศึกษา", width: "32%" },
        { key: "topic", label: "หัวข้อ / ช่องทาง", width: "34%" },
        { key: "status", label: "สถานะ / นัด", width: "34%" },
      ];

  return (
    <div className="space-y-6">
      <div className="ui-split-row flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className={UI_PAGE_TITLE}>คำขอปรึกษา</h1>
          <p className={UI_PAGE_DESCRIPTION}>
            นักศึกษาขอคุยกับคุณโดยตรง
          </p>
        </div>
        {loadingConsultationRequests && consultationRequests.length > 0 && <LoadingStatus />}
      </div>

      <div className={tabGridClass} role="tablist" aria-label="สถานะคำขอปรึกษา">
        {TAB_META.map((tab) => (
          <FilterSummaryChip
            key={tab.id}
            label={tab.label}
            value={countByTab[tab.id]}
            selected={activeTab === tab.id}
            onClick={() => {
              onTabChange(tab.id);
            }}
          />
        ))}
      </div>


      <RosterTableCard>
        {loadingConsultationRequests && consultationRequests.length === 0 ? (
          <InlineLoader variant="table" flush label="กำลังโหลดคำขอปรึกษา" />
        ) : (
          <>
            <RosterTable
              columns={activeTab === "scheduled" ? scheduledColumns : defaultColumns}
              emptyMessage={emptyLabel}
            >
              {pageItems.map((request) =>
                activeTab === "scheduled" ? (
                  <ScheduledTableRow
                    key={request.id}
                    request={request}
                    formatThaiDateTime={formatThaiDateTime}
                    onScheduleAppointment={onScheduleAppointment}
                    onRecordConversation={onRecordConversation}
                    onDirectCancel={onDirectCancel}
                    onReferralCreated={onReferralCreated}
                    studentLink={studentLink}
                    onAcceptRequest={onAcceptRequest}
                    showActions={showActionsColumn}
                  />
                ) : (
                  <ConsultationTableRow
                    key={request.id}
                    request={request}
                    consultationStatusMap={consultationStatusMap}
                    formatThaiDateTime={formatThaiDateTime}
                    onAcceptRequest={onAcceptRequest}
                    onScheduleAppointment={onScheduleAppointment}
                    onRecordConversation={onRecordConversation}
                    onDirectCancel={onDirectCancel}
                    onReferralCreated={onReferralCreated}
                    studentLink={studentLink}
                    showActions={showActionsColumn}
                  />
                )
              )}
            </RosterTable>

            <RosterMobileList emptyMessage={emptyLabel}>
              {pageItems.map((request) => (
                <ConsultationMobileCard
                  key={request.id}
                  request={request}
                  consultationStatusMap={consultationStatusMap}
                  formatThaiDateTime={formatThaiDateTime}
                  onAcceptRequest={onAcceptRequest}
                  onScheduleAppointment={onScheduleAppointment}
                  onRecordConversation={onRecordConversation}
                  onDirectCancel={onDirectCancel}
                  onReferralCreated={onReferralCreated}
                  studentLink={studentLink}
                  emphasizeSchedule={activeTab === "scheduled"}
                  showActions={showActionsColumn}
                />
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
          </>
        )}
      </RosterTableCard>
    </div>
  );
}

type RowActionsProps = {
  request: AdvisorConsultationRequestItem;
  consultationStatusMap: Record<ConsultationRequestStatus, { label: string; className: string }>;
  formatThaiDateTime: (value: string | null) => string;
  onAcceptRequest: (requestId: string) => void;
  onScheduleAppointment: (requestId: string) => void;
  onRecordConversation: (requestId: string) => void;
  onDirectCancel: (requestId: string, noShow?: boolean) => void;
  onReferralCreated: () => void;
  /** ลิงก์ไปหน้านักศึกษา ไม่มีเมื่อไม่ใช่นักศึกษาในที่ปรึกษา */
  studentLink: (studentId: string) => (() => void) | undefined;
  emphasizeSchedule?: boolean;
  showActions?: boolean;
};

function closedStatusMeta(
  request: AdvisorConsultationRequestItem,
  consultationStatusMap: Record<ConsultationRequestStatus, { label: string; className: string }>
) {
  if (request.status === "CANCELLED") {
    return {
      label: consultationClosedStatusLabel("CANCELLED", request.advisorNote) || CANCELLED_CASE_LABEL,
      className: consultationClosedBadgeClassName("CANCELLED"),
    };
  }
  if (request.status === "CANCEL_REQUESTED") {
    return {
      label: CANCEL_REQUESTED_LABEL,
      className: consultationClosedBadgeClassName("CANCEL_REQUESTED"),
    };
  }
  if (request.status === "CLOSED") {
    // คำขอรุ่นเดิมที่ปิดเพราะยกเลิกยังแสดงว่ายกเลิก
    return {
      label: isCancelRequestNote(request.advisorNote) ? CANCELLED_CASE_LABEL : consultationStatusMap.CLOSED.label,
      className: consultationClosedBadgeClassName("CLOSED", request.advisorNote),
    };
  }
  return consultationStatusMap[request.status];
}

/** ชื่อช่องทางที่นักศึกษาเลือก */
function channelLabel(request: AdvisorConsultationRequestItem): string {
  if (request.preferredChannel === "IN_PERSON") return "ออนไซต์";
  if (request.preferredChannel === "ONLINE") return "ออนไลน์";
  if (request.preferredChannel === "MESSAGE") return "ข้อความในระบบ (เดิม)";
  return request.preferredChannelLabel;
}

/** สถานที่นัด ถ้ายังไม่ระบุให้แสดงช่องทางแทน */
function schedulePlaceLabel(request: AdvisorConsultationRequestItem): string {
  return request.scheduleLocation || channelLabel(request);
}

function ConsultationActions({
  request,
  onAcceptRequest,
  onScheduleAppointment,
  onRecordConversation,
  onDirectCancel,
  onReferralCreated,
}: Omit<RowActionsProps, "consultationStatusMap" | "formatThaiDateTime" | "emphasizeSchedule" | "studentLink">) {
  const hasAppointment = request.status === "SCHEDULED" || request.status === "AWAITING_OUTCOME";
  const canRefer = request.teacherKind === "INSTRUCTOR" && (request.status === "ACCEPTED" || request.status === "SCHEDULED");
  const compactAction = "whitespace-nowrap px-2.5 py-1.5";

  return (
    <div className={`inline-flex max-w-full flex-wrap items-center justify-end gap-1.5 md:justify-center ${canRefer ? "2xl:flex-nowrap" : "xl:flex-nowrap"}`}>
      {canRefer ? (
        <ConsultationReferralAction requestId={request.id} studentName={request.studentName} onSent={onReferralCreated} />
      ) : null}
      {request.status === "PENDING" && request.preferredChannel === "MESSAGE" ? (
        <button
          type="button"
          onClick={() => onAcceptRequest(request.id)}
          className={`${UI_ACTION_PRIMARY_COMPACT} ${compactAction}`}
        >
          <ConfirmSubmitLabel>รับเรื่อง</ConfirmSubmitLabel>
        </button>
      ) : null}

      {request.status === "PENDING" || request.status === "ACCEPTED" ? (
        <button type="button" onClick={() => onScheduleAppointment(request.id)} className={`${UI_ACTION_SCHEDULE_COMPACT} ${compactAction}`}>
          นัดหมาย
        </button>
      ) : null}
      {hasAppointment && request.scheduledAt && Date.parse(request.scheduledAt) <= Date.now() ? (
        <button type="button" onClick={() => onDirectCancel(request.id, true)} className={`${UI_ACTION_SECONDARY_COMPACT} ${compactAction}`}>
          ไม่มาตามนัด
        </button>
      ) : null}

      {request.status === "SCHEDULED" && request.scheduledAt && Date.parse(request.scheduledAt) > Date.now() ? (
        <button
          type="button"
          onClick={() => onScheduleAppointment(request.id)}
          className={`${UI_ACTION_SCHEDULE_COMPACT} ${compactAction}`}
        >
          เลื่อนนัด
        </button>
      ) : null}

      {hasAppointment ||
      (request.status === "ACCEPTED" && request.preferredChannel === "MESSAGE") ? (
        <button
          type="button"
          onClick={() => onRecordConversation(request.id)}
          className={`${UI_ACTION_SECONDARY_COMPACT} ${compactAction}`}
        >
          บันทึกการพูดคุย
        </button>
      ) : null}

      {request.status === "PENDING" || request.status === "ACCEPTED" || hasAppointment ? (
        <button
          type="button"
          onClick={() => onDirectCancel(request.id)}
          className={`${UI_ACTION_SECONDARY_COMPACT} ${compactAction}`}
        >
          {hasAppointment ? "ยกเลิกนัด" : "ยกเลิกคำขอ"}
        </button>
      ) : null}

    </div>
  );
}

function ScheduledTableRow({
  request,
  formatThaiDateTime,
  onAcceptRequest,
  onScheduleAppointment,
  onRecordConversation,
  onDirectCancel,
  onReferralCreated,
  studentLink,
  showActions = true,
}: Omit<RowActionsProps, "consultationStatusMap" | "emphasizeSchedule">) {
  const code = formatStudentIdDisplay(request.studentCode);
  const isSoon =
    request.scheduledAt &&
    new Date(request.scheduledAt).getTime() - Date.now() <= 7 * 24 * 60 * 60 * 1000 &&
    new Date(request.scheduledAt).getTime() >= Date.now() - 60 * 60 * 1000;

  return (
    <RosterRow>
      <RosterTd>
        <RosterPersonCell
          name={request.studentName}
          onClick={studentLink(request.studentId)}
          meta={`${code}${request.year && request.year !== "-" ? ` · ปี ${request.year}` : ""}`}
          avatarText={code}
        />
        {showActions ? (
          <RosterWideFallback className="[overflow-wrap:anywhere]">
            {request.topic} · {schedulePlaceLabel(request)}
          </RosterWideFallback>
        ) : null}
      </RosterTd>
      <RosterTd>
        <p className={`text-[15px] font-bold tabular-nums leading-snug ${isSoon ? "text-[#C24712]" : "text-slate-900"}`}>
          {formatThaiDateTime(request.scheduledAt)}
        </p>
        {isSoon ? <p className="mt-1 text-xs font-semibold text-[#C24712]">นัดใกล้ถึง</p> : null}
      </RosterTd>
      <RosterTd wideOnly={showActions}>
        <p className="font-medium text-slate-800">{request.topic}</p>
        <p className="mt-1 text-xs text-slate-600 [overflow-wrap:anywhere]">
          {schedulePlaceLabel(request)}
        </p>
      </RosterTd>
      {showActions ? (
        <RosterTd align="center">
          <ConsultationActions
            request={request}
            onAcceptRequest={onAcceptRequest}
            onScheduleAppointment={onScheduleAppointment}
            onRecordConversation={onRecordConversation}
            onDirectCancel={onDirectCancel}
            onReferralCreated={onReferralCreated}
          />
        </RosterTd>
      ) : null}
    </RosterRow>
  );
}

function ConsultationTableRow({
  request,
  consultationStatusMap,
  formatThaiDateTime,
  onAcceptRequest,
  onScheduleAppointment,
  onRecordConversation,
  onDirectCancel,
  onReferralCreated,
  studentLink,
  showActions = true,
}: RowActionsProps) {
  const statusMeta = closedStatusMeta(request, consultationStatusMap);
  const code = formatStudentIdDisplay(request.studentCode);

  return (
    <RosterRow>
      <RosterTd>
        <RosterPersonCell
          name={request.studentName}
          onClick={studentLink(request.studentId)}
          meta={`${code}${request.year && request.year !== "-" ? ` · ปี ${request.year}` : ""}`}
          avatarText={code}
        />
        {showActions ? (
          <RosterWideFallback className="[overflow-wrap:anywhere]">
            {request.topic} · {channelLabel(request)}
          </RosterWideFallback>
        ) : null}
      </RosterTd>
      <RosterTd wideOnly={showActions}>
        <p className="font-medium text-slate-800">{request.topic}</p>
        <p className="mt-1 text-xs text-slate-600">
          {channelLabel(request)}
        </p>
        {request.note ? (
          <p className="mt-1 line-clamp-2 text-xs text-slate-600">
            {stripSeedMarkers(request.note) || request.note}
          </p>
        ) : null}
      </RosterTd>
      <RosterTd>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`${STATUS_BADGE_COMPACT} ${statusMeta.className}`}>{statusMeta.label}</span>
        </div>
        {request.scheduledAt ? (
          <p className="mt-2 text-xs font-semibold text-slate-700">
            {formatThaiDateTime(request.scheduledAt)}
            {request.scheduleLocation ? ` · ${request.scheduleLocation}` : ""}
          </p>
        ) : null}
        {(request.status === "CLOSED" ||
          request.status === "CANCELLED" ||
          request.status === "CANCEL_REQUESTED") &&
        request.advisorNote ? (
          <p className="mt-2 line-clamp-2 text-xs text-slate-600">{request.advisorNote}</p>
        ) : null}
      </RosterTd>
      {showActions ? (
        <RosterTd align="center">
          <ConsultationActions
            request={request}
            onAcceptRequest={onAcceptRequest}
            onScheduleAppointment={onScheduleAppointment}
            onRecordConversation={onRecordConversation}
            onDirectCancel={onDirectCancel}
            onReferralCreated={onReferralCreated}
          />
        </RosterTd>
      ) : null}
    </RosterRow>
  );
}

function ConsultationMobileCard({
  request,
  consultationStatusMap,
  formatThaiDateTime,
  onAcceptRequest,
  onScheduleAppointment,
  onRecordConversation,
  onDirectCancel,
  onReferralCreated,
  studentLink,
  emphasizeSchedule = false,
  showActions = true,
}: RowActionsProps) {
  const statusMeta = closedStatusMeta(request, consultationStatusMap);
  const code = formatStudentIdDisplay(request.studentCode);

  return (
    <RosterMobileCard>
      <div className="flex items-start justify-between gap-3">
        <RosterPersonCell
          name={request.studentName}
          onClick={studentLink(request.studentId)}
          meta={`${code} · ปี ${request.year || "-"} · ${request.topic}`}
          avatarText={code}
        />
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className={`${STATUS_BADGE_COMPACT} ${statusMeta.className}`}>{statusMeta.label}</span>
        </div>
      </div>
      {emphasizeSchedule && request.scheduledAt ? (
        <p className="mt-3 text-sm font-bold text-slate-900">นัด: {formatThaiDateTime(request.scheduledAt)}</p>
      ) : (
        <p className="mt-3 text-sm text-slate-600">
          รูปแบบ:{" "}
          {channelLabel(request)}
        </p>
      )}
      {request.scheduleLocation ? (
        <p className="mt-1 text-sm text-slate-600">{request.scheduleLocation}</p>
      ) : null}
      {!emphasizeSchedule && request.scheduledAt ? (
        <p className="mt-1 text-sm font-semibold text-slate-700">
          นัด: {formatThaiDateTime(request.scheduledAt)}
        </p>
      ) : null}
      {request.note ? (
        <p className="mt-2 line-clamp-2 text-sm text-slate-600">
          {stripSeedMarkers(request.note) || request.note}
        </p>
      ) : null}
      {(request.status === "CLOSED" ||
        request.status === "CANCELLED" ||
        request.status === "CANCEL_REQUESTED") &&
      request.advisorNote ? (
        <p className="mt-2 line-clamp-2 text-sm text-slate-600">{request.advisorNote}</p>
      ) : null}
      {showActions ? (
        <div className="mt-4">
          <ConsultationActions
            request={request}
            onAcceptRequest={onAcceptRequest}
            onScheduleAppointment={onScheduleAppointment}
            onRecordConversation={onRecordConversation}
            onDirectCancel={onDirectCancel}
            onReferralCreated={onReferralCreated}
          />
        </div>
      ) : null}
    </RosterMobileCard>
  );
}
