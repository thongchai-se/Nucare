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
} from "@/components/ui/roster-table";
import { useListPagination } from "@/hooks/use-list-pagination";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { formatStudentIdDisplay } from "@/lib/student-id";
import {
  UI_ACTION_PRIMARY_COMPACT,
  UI_ACTION_SCHEDULE_COMPACT,
  UI_ACTION_SECONDARY_COMPACT,
} from "@/lib/ui-classes";
import {
  CANCELLED_CASE_LABEL,
  CANCEL_REQUESTED_LABEL,
  CLOSED_CASE_LABEL,
  consultationClosedBadgeClassName,
  consultationClosedStatusLabel,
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
  onCloseRequest: (requestId: string) => void;
  onConfirmCancel: (requestId: string) => void;
  onDirectCancel: (requestId: string, noShow?: boolean) => void;
  onReferralCreated: () => void;
};


const TAB_META: Array<{ id: ConsultationTab; label: string; empty: string }> = [
  { id: "pending", label: "รอรับคำขอ", empty: "ไม่มีคำขอที่รอรับ" },
  { id: "accepted", label: "รอนัด", empty: "ไม่มีคำขอที่รอนัด" },
  { id: "scheduled", label: "นัดหมายแล้ว", empty: "ยังไม่มีนัดที่ยืนยันแล้ว" },
  { id: "closed", label: "ปิด/ยกเลิก", empty: "ยังไม่มีคำขอที่ปิดหรือยกเลิก" },
];

/** คำขอยกเลิกของนิสิตอยู่คิวเดิม — รับแล้วไปแท็บรอเจรจา ไม่เช่นนั้นอยู่รอรับ */
function isCancelRequestedInTab(
  request: AdvisorConsultationRequestItem,
  tab: ConsultationTab
): boolean {
  if (request.status !== "CANCEL_REQUESTED") {
    return false;
  }
  if (tab === "accepted") {
    return Boolean(request.acceptedAt);
  }
  if (tab === "pending") {
    return !request.acceptedAt;
  }
  return false;
}

function matchesConsultationTab(
  request: AdvisorConsultationRequestItem,
  tab: ConsultationTab
): boolean {
  if (tab === "closed") {
    return request.status === "CLOSED" || request.status === "CANCELLED";
  }
  if (isCancelRequestedInTab(request, tab)) {
    return true;
  }
  if (tab === "pending") return request.status === "PENDING";
  if (tab === "accepted") return request.status === "ACCEPTED";
  return request.status === "SCHEDULED";
}

/** ดันรายการที่นิสิตขอยกเลิกขึ้นก่อนในคิว */
function sortCancelRequestedFirst(
  rows: AdvisorConsultationRequestItem[]
): AdvisorConsultationRequestItem[] {
  return [...rows].sort((left, right) => {
    const leftCancel = left.status === "CANCEL_REQUESTED" ? 0 : 1;
    const rightCancel = right.status === "CANCEL_REQUESTED" ? 0 : 1;
    if (leftCancel !== rightCancel) return leftCancel - rightCancel;
    return new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime();
  });
}

export function ConsultationRequestsView({
  consultationRequests,
  loadingConsultationRequests,
  consultationStatusMap,
  activeTab,
  onTabChange,
  formatThaiDateTime,
  onAcceptRequest,
  onScheduleAppointment,
  onCloseRequest,
  onConfirmCancel,
  onDirectCancel,
  onReferralCreated,
}: ConsultationRequestsViewProps) {

  const counts = useMemo(() => {
    let pending = 0;
    let accepted = 0;
    let scheduled = 0;
    let closed = 0;
    for (const item of consultationRequests) {
      if (item.status === "PENDING" || isCancelRequestedInTab(item, "pending")) pending += 1;
      else if (item.status === "ACCEPTED" || isCancelRequestedInTab(item, "accepted")) {
        accepted += 1;
      } else if (item.status === "SCHEDULED") scheduled += 1;
      else if (item.status === "CLOSED" || item.status === "CANCELLED") closed += 1;
    }
    return {
      pending,
      accepted,
      scheduled,
      closed,
    };
  }, [consultationRequests]);

  const countByTab: Record<ConsultationTab, number> = {
    pending: counts.pending,
    accepted: counts.accepted,
    scheduled: counts.scheduled,
    closed: counts.closed,
  };

  const filtered = useMemo(() => {
    const rows = consultationRequests.filter((item) => matchesConsultationTab(item, activeTab));
    if (activeTab === "scheduled") {
      return sortScheduledByAppointment(rows);
    }
    if (activeTab === "pending") {
      return sortCancelRequestedFirst(rows);
    }
    return rows;
  }, [activeTab, consultationRequests]);

  const pagination = useListPagination(filtered, activeTab);
  const pageItems = pagination.pageItems;

  const emptyLabel = TAB_META.find((tab) => tab.id === activeTab)?.empty ?? "ไม่มีรายการ";

  const showActionsColumn = activeTab !== "closed";
  const tabGridClass = "grid grid-cols-2 gap-3 sm:grid-cols-4";

  const scheduledColumns = showActionsColumn
    ? [
        { key: "student", label: "นักศึกษา", width: "22%" },
        { key: "when", label: "วันเวลานัด", width: "22%" },
        { key: "topic", label: "หัวข้อ / สถานที่", width: "22%" },
        { key: "actions", label: "จัดการ", align: "center" as const, width: "34%" },
      ]
    : [
        { key: "student", label: "นักศึกษา", width: "32%" },
        { key: "when", label: "วันเวลานัด", width: "34%" },
        { key: "topic", label: "หัวข้อ / สถานที่", width: "34%" },
      ];

  const defaultColumns = showActionsColumn
    ? [
        { key: "student", label: "นักศึกษา", width: "24%" },
        { key: "topic", label: "หัวข้อ / ช่องทาง", width: "22%" },
        { key: "status", label: "สถานะ / นัด", width: "22%" },
        { key: "actions", label: "จัดการ", align: "center" as const, width: "32%" },
      ]
    : [
        { key: "student", label: "นักศึกษา", width: "32%" },
        { key: "topic", label: "หัวข้อ / ช่องทาง", width: "34%" },
        { key: "status", label: "สถานะ / นัด", width: "34%" },
      ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">คำขอปรึกษา</h2>
          <p className="mt-1 text-sm text-slate-600">
            นิสิตขอคุยกับคุณโดยตรง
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
          <InlineLoader variant="table" label="กำลังโหลดคำขอปรึกษา" />
        ) : (
          <>
            <RosterTable
              columns={activeTab === "scheduled" ? scheduledColumns : defaultColumns}
              emptyMessage={emptyLabel}
              minWidthClass={activeTab === "scheduled" ? "min-w-[980px]" : "min-w-[920px]"}
            >
              {pageItems.map((request) =>
                activeTab === "scheduled" ? (
                  <ScheduledTableRow
                    key={request.id}
                    request={request}
                    formatThaiDateTime={formatThaiDateTime}
                    onScheduleAppointment={onScheduleAppointment}
                    onCloseRequest={onCloseRequest}
                    onConfirmCancel={onConfirmCancel}
                    onDirectCancel={onDirectCancel}
                    onReferralCreated={onReferralCreated}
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
                    onCloseRequest={onCloseRequest}
                    onConfirmCancel={onConfirmCancel}
                    onDirectCancel={onDirectCancel}
                    onReferralCreated={onReferralCreated}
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
                  onCloseRequest={onCloseRequest}
                  onConfirmCancel={onConfirmCancel}
                  onDirectCancel={onDirectCancel}
                  onReferralCreated={onReferralCreated}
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
  onCloseRequest: (requestId: string) => void;
  onConfirmCancel: (requestId: string) => void;
  onDirectCancel: (requestId: string, noShow?: boolean) => void;
  onReferralCreated: () => void;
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
    return {
      label: consultationClosedStatusLabel("CLOSED", request.advisorNote) || CLOSED_CASE_LABEL,
      className: consultationClosedBadgeClassName("CLOSED", request.advisorNote),
    };
  }
  return consultationStatusMap[request.status];
}

function ConsultationActions({
  request,
  onAcceptRequest,
  onScheduleAppointment,
  onCloseRequest,
  onConfirmCancel,
  onDirectCancel,
  onReferralCreated,
}: Omit<RowActionsProps, "consultationStatusMap" | "formatThaiDateTime" | "emphasizeSchedule">) {
  const compactAction = "whitespace-nowrap px-2.5 py-1.5";

  return (
    <div className="inline-flex max-w-full flex-nowrap items-center justify-end gap-1.5">
      {request.teacherKind === "INSTRUCTOR" && (request.status === "ACCEPTED" || request.status === "SCHEDULED") ? (
        <ConsultationReferralAction requestId={request.id} studentName={request.studentName} onSent={onReferralCreated} />
      ) : null}
      {request.status === "PENDING" && request.preferredChannel === "MESSAGE" ? (
        <button
          type="button"
          onClick={() => onAcceptRequest(request.id)}
          className={`${UI_ACTION_PRIMARY_COMPACT} ${compactAction}`}
        >
          <ConfirmSubmitLabel>รับคำขอ</ConfirmSubmitLabel>
        </button>
      ) : null}

      {request.status === "PENDING" || request.status === "ACCEPTED" ? (
        <button type="button" onClick={() => onScheduleAppointment(request.id)} className={`${UI_ACTION_SCHEDULE_COMPACT} ${compactAction}`}>
          นัดหมาย
        </button>
      ) : null}
      {request.status === "SCHEDULED" && request.scheduledAt && Date.parse(request.scheduledAt) <= Date.now() ? (
        <button type="button" onClick={() => onDirectCancel(request.id, true)} className={`${UI_ACTION_SECONDARY_COMPACT} ${compactAction}`}>
          ไม่มาตามนัด
        </button>
      ) : null}

      {request.status === "SCHEDULED" ||
      (request.status === "ACCEPTED" && request.preferredChannel === "MESSAGE") ? (
        <button
          type="button"
          onClick={() => onCloseRequest(request.id)}
          className={`${UI_ACTION_SECONDARY_COMPACT} ${compactAction}`}
        >
          ปิดเคส
        </button>
      ) : null}

      {request.status === "PENDING" || request.status === "ACCEPTED" || request.status === "SCHEDULED" ? (
        <button
          type="button"
          onClick={() => onDirectCancel(request.id)}
          className={`${UI_ACTION_SECONDARY_COMPACT} ${compactAction}`}
        >
          {request.status === "SCHEDULED" ? "ยกเลิกนัด" : "ยกเลิกคำขอ"}
        </button>
      ) : null}

      {request.status === "CANCEL_REQUESTED" ? (
        <button
          type="button"
          onClick={() => onConfirmCancel(request.id)}
          className={`${UI_ACTION_PRIMARY_COMPACT} ${compactAction}`}
        >
          <ConfirmSubmitLabel>ยกเลิก</ConfirmSubmitLabel>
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
  onCloseRequest,
  onConfirmCancel,
  onDirectCancel,
  onReferralCreated,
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
          meta={`${code} · ปี ${request.year || "-"}`}
          avatarText={code}
        />
      </RosterTd>
      <RosterTd>
        <p className={`text-[15px] font-bold tabular-nums leading-snug ${isSoon ? "text-[#C24712]" : "text-slate-900"}`}>
          {formatThaiDateTime(request.scheduledAt)}
        </p>
        {isSoon ? <p className="mt-1 text-xs font-semibold text-[#C24712]">นัดใกล้ถึง</p> : null}
      </RosterTd>
      <RosterTd>
        <p className="font-medium text-slate-800">{request.topic}</p>
        <p className="mt-1 text-xs text-slate-500">
          {request.scheduleLocation ||
            (request.preferredChannel === "IN_PERSON"
              ? "ออนไซต์"
              : request.preferredChannel === "ONLINE"
                ? "ออนไลน์"
                : request.preferredChannel === "MESSAGE"
                  ? "ข้อความในระบบ (เดิม)"
                  : request.preferredChannelLabel)}
        </p>
      </RosterTd>
      {showActions ? (
        <RosterTd align="center">
          <ConsultationActions
            request={request}
            onAcceptRequest={onAcceptRequest}
            onScheduleAppointment={onScheduleAppointment}
            onCloseRequest={onCloseRequest}
            onConfirmCancel={onConfirmCancel}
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
  onCloseRequest,
  onConfirmCancel,
  onDirectCancel,
  onReferralCreated,
  showActions = true,
}: RowActionsProps) {
  const statusMeta = closedStatusMeta(request, consultationStatusMap);
  const code = formatStudentIdDisplay(request.studentCode);

  return (
    <RosterRow>
      <RosterTd>
        <RosterPersonCell
          name={request.studentName}
          meta={`${code} · ปี ${request.year || "-"}`}
          avatarText={code}
        />
      </RosterTd>
      <RosterTd>
        <p className="font-medium text-slate-800">{request.topic}</p>
        <p className="mt-1 text-xs text-slate-500">
          {request.preferredChannel === "IN_PERSON"
            ? "ออนไซต์"
            : request.preferredChannel === "ONLINE"
              ? "ออนไลน์"
              : request.preferredChannel === "MESSAGE"
                ? "ข้อความในระบบ (เดิม)"
                : request.preferredChannelLabel}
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
          <p className="mt-2 line-clamp-2 text-xs text-slate-500">{request.advisorNote}</p>
        ) : null}
      </RosterTd>
      {showActions ? (
        <RosterTd align="center">
          <ConsultationActions
            request={request}
            onAcceptRequest={onAcceptRequest}
            onScheduleAppointment={onScheduleAppointment}
            onCloseRequest={onCloseRequest}
            onConfirmCancel={onConfirmCancel}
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
  onCloseRequest,
  onConfirmCancel,
  onDirectCancel,
  onReferralCreated,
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
        <p className="mt-3 text-sm text-slate-500">
          รูปแบบ:{" "}
          {request.preferredChannel === "IN_PERSON"
            ? "ออนไซต์"
            : request.preferredChannel === "ONLINE"
              ? "ออนไลน์"
              : request.preferredChannel === "MESSAGE"
                ? "ข้อความในระบบ (เดิม)"
                : request.preferredChannelLabel}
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
        <p className="mt-2 line-clamp-2 text-sm text-slate-500">{request.advisorNote}</p>
      ) : null}
      {showActions ? (
        <div className="mt-4">
          <ConsultationActions
            request={request}
            onAcceptRequest={onAcceptRequest}
            onScheduleAppointment={onScheduleAppointment}
            onCloseRequest={onCloseRequest}
            onConfirmCancel={onConfirmCancel}
            onDirectCancel={onDirectCancel}
            onReferralCreated={onReferralCreated}
          />
        </div>
      ) : null}
    </RosterMobileCard>
  );
}
