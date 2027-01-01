"use client";

import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { CircleHelp } from "lucide-react";
import { useId } from "react";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { TableDownloadActions } from "@/components/ui/table-download-actions";
import { useTableDownload } from "@/hooks/use-table-download";
import {
  RosterMobileCard,
  RosterMobileList,
  RosterRow,
  RosterSearchInput,
  RosterSelectFilter,
  TableEmptyRow,
} from "@/components/ui/roster-table";
import {
  AUDIT_DISPLAY_STATUS_FILTER_OPTIONS,
  type AuditDisplayStatus,
} from "@/lib/audit-status";
import type { Role } from "@/types/auth";
import type { AdminAuditLog } from "./types";
import { UI_PAGE_DESCRIPTION, UI_PAGE_TITLE } from "@/lib/ui-classes";

type AuditLogViewProps = {
  filteredAuditLogs: AdminAuditLog[];
  paginatedAuditLogs: AdminAuditLog[];
  searchQuery: string;
  auditStatusFilter: "ALL" | AuditDisplayStatus;
  auditFromDate: string;
  auditToDate: string;
  auditLoading?: boolean;
  showAuditPreview: boolean;
  auditError: string;
  auditStartItemIndex: number;
  auditEndItemIndex: number;
  auditCurrentPage: number;
  canGoPrevAudit: boolean;
  canGoNextAudit: boolean;
  roleLabelMap: Record<Role, string>;
  onSearchQueryChange: (value: string) => void;
  onAuditStatusFilterChange: (value: "ALL" | AuditDisplayStatus) => void;
  onAuditFromDateChange: (value: string) => void;
  onAuditToDateChange: (value: string) => void;
  onReloadAudit: () => void;
  onExport: (logs: AdminAuditLog[]) => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  getAuditStatus: (log: AdminAuditLog) => AuditDisplayStatus;
  getAuditStatusLabel: (status: AuditDisplayStatus) => string;
  getAuditStatusClassName: (status: AuditDisplayStatus) => string;
  getAuditActionLabel: (log: AdminAuditLog) => string;
  getAuditActorName: (log: AdminAuditLog) => string;
  getAuditTargetLabel: (log: AdminAuditLog) => string;
  getAuditTargetReference: (log: AdminAuditLog) => string;
  getAuditLogRef: (log: AdminAuditLog) => string;
  getAuditIpLabel: (log: AdminAuditLog) => string;
  getResolvedAuditActionDetail: (log: AdminAuditLog) => string;
  formatThaiDate: (value: string) => string;
  formatThaiTime: (value: string) => string;
};

export function AuditLogView(props: AuditLogViewProps) {
  const rangeHintId = useId();
  const {
    filteredAuditLogs,
    paginatedAuditLogs,
    searchQuery,
    auditStatusFilter,
    auditFromDate,
    auditToDate,
    auditLoading = false,
    showAuditPreview,
    auditError,
    auditStartItemIndex,
    auditEndItemIndex,
    auditCurrentPage,
    canGoPrevAudit,
    canGoNextAudit,
    roleLabelMap,
    onSearchQueryChange,
    onAuditStatusFilterChange,
    onAuditFromDateChange,
    onAuditToDateChange,
    onReloadAudit,
    onExport,
    onPrevPage,
    onNextPage,
    getAuditStatus,
    getAuditStatusLabel,
    getAuditStatusClassName,
    getAuditActionLabel,
    getAuditActorName,
    getAuditTargetLabel,
    getAuditTargetReference,
    getAuditLogRef,
    getAuditIpLabel,
    getResolvedAuditActionDetail,
    formatThaiDate,
    formatThaiTime,
  } = props;

  const download = useTableDownload(filteredAuditLogs, (log) => log.id, onExport);

  return (
    <div className="space-y-6">
      <div className="ui-split-row flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className={UI_PAGE_TITLE}>บันทึกระบบ</h1>
          <p className={UI_PAGE_DESCRIPTION}>
            ประวัติการใช้งานและการเข้าถึงข้อมูลเพื่อตรวจสอบย้อนหลัง
          </p>
        </div>
        <TableDownloadActions download={download} subject="บันทึกระบบ" disabled={auditLoading || Boolean(auditError)} />
      </div>

      <div className="overflow-clip rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50 p-4">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
            <div className="flex min-w-0 flex-1 basis-[20rem] flex-wrap items-end gap-2">
              <div className="min-w-[min(100%,10rem)] flex-1">
                <RosterSearchInput
                  value={searchQuery}
                  onChange={onSearchQueryChange}
                  placeholder="ค้นหาผู้ใช้ กิจกรรม หรือ IP"
                  aria-label="ค้นหาบันทึกระบบ"
                />
              </div>
              <RosterSelectFilter
                value={auditStatusFilter}
                onChange={(value) => onAuditStatusFilterChange(value as "ALL" | AuditDisplayStatus)}
                aria-label="กรองสถานะบันทึก"
              >
                <option value="ALL">ทุกสถานะ</option>
                {AUDIT_DISPLAY_STATUS_FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </RosterSelectFilter>
            </div>
            <div className="grid w-full grid-cols-2 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:w-auto md:grid-cols-[9rem_9rem_auto]">
              <label className="min-w-0 text-xs font-semibold text-slate-600">
                จากวันที่
                <input
                  type="date"
                  value={auditFromDate}
                  onChange={(event) => onAuditFromDateChange(event.target.value)}
                  className="mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </label>
              <label className="min-w-0 text-xs font-semibold text-slate-600">
                ถึงวันที่
                <input
                  type="date"
                  value={auditToDate}
                  onChange={(event) => onAuditToDateChange(event.target.value)}
                  className="mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </label>
              <button
                type="button"
                onClick={onReloadAudit}
                disabled={auditLoading}
                aria-describedby={rangeHintId}
                className="col-span-2 inline-flex min-h-11 min-w-[8.5rem] items-center justify-center whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:opacity-60 sm:col-auto"
              >
                {auditLoading ? "กำลังโหลด..." : "โหลดตามช่วงวัน"}
              </button>
            </div>
          </div>
          <p id={rangeHintId} className="flex items-start gap-1.5 text-xs leading-5 text-slate-600">
            <CircleHelp className="mt-0.5 size-4 shrink-0 text-slate-600" aria-hidden="true" />
            ดึงได้สูงสุด 500 รายการล่าสุดในช่วงที่เลือก
          </p>
        </div>
        {auditLoading && !showAuditPreview && <LoadingStatus label="กำลังอัปเดตบันทึกระบบ" />}
        {showAuditPreview ? <InlineLoader variant="table" flush label="กำลังโหลดบันทึกระบบ" /> : auditError ? (
          <InlineAlert className="m-4">{auditError}</InlineAlert>
        ) : (
          <>
        <RosterMobileList emptyMessage="ไม่พบบันทึกที่ตรงกับเงื่อนไข">
          {paginatedAuditLogs.map((log) => {
            const status = getAuditStatus(log);
            const selected = download.selectedIds.has(log.id);
            return (
              <RosterMobileCard key={log.id} selected={selected}>
                <div className="flex items-center gap-2">
                  <AnimatedCheckbox
                    aria-label={`เลือกบันทึก ${getAuditLogRef(log)}`}
                    checked={selected}
                    onChange={(event) => download.toggleRow(log.id, event.target.checked)}
                  />
                  <p className="min-w-0 flex-1 break-words font-semibold text-slate-900">{getAuditActionLabel(log)}</p>
                  <span className={`${STATUS_BADGE_COMPACT} ${getAuditStatusClassName(status)}`}>
                    {getAuditStatusLabel(status)}
                  </span>
                </div>
                <p className="break-words text-sm text-slate-600">{getResolvedAuditActionDetail(log)}</p>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 break-words text-xs text-slate-600">
                  <dt>เลขอ้างอิง</dt><dd className="font-mono">{getAuditLogRef(log)}</dd>
                  <dt>วัน/เวลา</dt><dd>{formatThaiDate(log.createdAt)} {formatThaiTime(log.createdAt)}</dd>
                  <dt>ผู้ใช้งาน</dt><dd>{getAuditActorName(log)} · {log.actor?.role ? roleLabelMap[log.actor.role] : "ระบบ"}</dd>
                  <dt>เป้าหมาย</dt><dd>{getAuditTargetLabel(log)} {log.entityId ? getAuditTargetReference(log) : null}</dd>
                  <dt>IP Address</dt><dd>{getAuditIpLabel(log)}</dd>
                </dl>
              </RosterMobileCard>
            );
          })}
        </RosterMobileList>
        <div role="region" aria-label="ตารางบันทึกระบบ" tabIndex={0} className="hidden overflow-x-auto focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-blue-700 md:block">
          <table className="w-full min-w-[640px] table-fixed text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th scope="col" className="w-14"><span className="sr-only">เลือกรายการ</span></th>
                <th scope="col" className="hidden 2xl:table-cell w-[10.5rem] whitespace-nowrap px-4 py-4 font-medium text-slate-600">เลขอ้างอิง</th>
                <th scope="col" className="w-28 whitespace-nowrap px-4 py-4 font-medium text-slate-600">วัน/เวลา</th>
                <th scope="col" className="w-[24%] 2xl:w-[17%] whitespace-nowrap px-4 py-4 font-medium text-slate-600">ผู้ใช้งาน</th>
                <th scope="col" className="whitespace-nowrap px-4 py-4 font-medium text-slate-600">กิจกรรม</th>
                <th scope="col" className="hidden 2xl:table-cell w-[15%] whitespace-nowrap px-4 py-4 font-medium text-slate-600">เป้าหมาย</th>
                <th scope="col" className="hidden 2xl:table-cell w-32 whitespace-nowrap px-4 py-4 font-medium text-slate-600">IP Address</th>
                <th scope="col" className="w-24 whitespace-nowrap px-4 py-4 font-medium text-slate-600">สถานะ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedAuditLogs.map((log) => {
                const status = getAuditStatus(log);
                const selected = download.selectedIds.has(log.id);
                return (
                  <RosterRow key={log.id} selected={selected}>
                    <td className="py-4 pl-4 align-top">
                      <AnimatedCheckbox
                        aria-label={`เลือกบันทึก ${getAuditLogRef(log)}`}
                        checked={selected}
                        onChange={(event) => download.toggleRow(log.id, event.target.checked)}
                      />
                    </td>
                    <td className="hidden p-4 align-top 2xl:table-cell">
                      <p className="whitespace-nowrap text-xs font-semibold tracking-wide text-slate-700">
                        {getAuditLogRef(log)}
                      </p>
                    </td>
                    <td className="p-4 align-top text-slate-700">
                      <p className="font-medium">{formatThaiDate(log.createdAt)}</p>
                      <p className="mt-1 text-xs text-slate-600">{formatThaiTime(log.createdAt)}</p>
                    </td>
                    <td className="p-4 align-top text-slate-800">
                      <p className="font-medium break-words">{getAuditActorName(log)}</p>
                      <p className="mt-1 text-xs text-slate-600">
                        {log.actor?.role ? roleLabelMap[log.actor.role] : "ระบบ"}
                      </p>
                    </td>
                    <td className="p-4 align-top text-slate-700">
                      <p className="font-medium text-slate-900">{getAuditActionLabel(log)}</p>
                      <p className="mt-1 text-xs leading-5 text-slate-600">
                        {getResolvedAuditActionDetail(log)}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-slate-600 [overflow-wrap:anywhere] 2xl:hidden">
                        {getAuditTargetLabel(log)} · IP {getAuditIpLabel(log)} · {getAuditLogRef(log)}
                      </p>
                    </td>
                    <td className="hidden p-4 align-top text-slate-600 2xl:table-cell">
                      <p className="font-medium text-slate-700">{getAuditTargetLabel(log)}</p>
                      {log.entityId ? (
                        <p className="mt-1 text-[11px] leading-5 tracking-wide text-slate-600">
                          {getAuditTargetReference(log)}
                        </p>
                      ) : null}
                    </td>
                    <td className="hidden p-4 align-top 2xl:table-cell">
                      <p className="break-all text-xs leading-5 text-slate-600" title={log.ipAddress || undefined}>
                        {getAuditIpLabel(log)}
                      </p>
                    </td>
                    <td className="p-4 align-top">
                      <span
                        className={`${STATUS_BADGE_COMPACT} ${getAuditStatusClassName(status)}`}
                      >
                        {getAuditStatusLabel(status)}
                      </span>
                    </td>
                  </RosterRow>
                );
              })}
              {filteredAuditLogs.length === 0 && (
                <TableEmptyRow columnCount={8} narrowColumnCount={5} wideFrom="2xl">
                  ไม่พบบันทึกที่ตรงกับเงื่อนไข
                </TableEmptyRow>
              )}
            </tbody>
          </table>
        </div>
          </>
        )}
        <ListPaginationFooter
          total={filteredAuditLogs.length}
          rangeStart={auditStartItemIndex}
          rangeEnd={auditEndItemIndex}
          currentPage={auditCurrentPage}
          canGoPrev={canGoPrevAudit}
          canGoNext={canGoNextAudit}
          pending={auditLoading}
          onPrev={onPrevPage}
          onNext={onNextPage}
        />
      </div>
    </div>
  );
}
