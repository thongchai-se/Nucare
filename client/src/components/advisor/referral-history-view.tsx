"use client";

import { CareStatusBadge, FollowUpDueText } from "@/components/care-status-badge";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { useId, useMemo, useState } from "react";
import { Send, Users, X } from "lucide-react";
import { FilterSummaryChip } from "@/components/ui/filter-summary-chip";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { StaffModalOverlay } from "@/components/ui/staff-modal-overlay";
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
import { stripSeedMarkers } from "@/lib/history-display";
import { caseCareStatus } from "@/lib/care-level";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { formatStudentIdDisplay } from "@/lib/student-id";
import { UI_BUTTON_PRIMARY, UI_DIALOG_CLOSE, UI_PAGE_DESCRIPTION, UI_PAGE_TITLE, UI_PANEL_NEUTRAL, UI_STATUS_PENDING } from "@/lib/ui-classes";
import { ObservationRoadmap } from "./observation-roadmap";
import type { AdvisorReferralItem, ReferralStatus, ReferralTarget } from "./types";

type ReferralHistoryViewProps = {
  referrals: AdvisorReferralItem[];
  loadingReferrals: boolean;
  referralStatusMap: Record<ReferralStatus, { label: string; className: string }>;
  referralTargetMap: Record<ReferralTarget, string>;
  formatThaiDate: (value: string | null) => string;
  formatThaiDateTime: (value: string | null) => string;
};

type ReferralFilter = "ALL" | ReferralStatus;

const FILTER_META: Array<{ id: ReferralFilter; label: string; empty: string }> = [
  { id: "ALL", label: "ทั้งหมด", empty: "ยังไม่มีเรื่องที่ส่งต่อ" },
  { id: "PENDING", label: "รอรับเรื่อง", empty: "ไม่มีเรื่องที่รอทีมปลายทางรับ" },
  { id: "ACCEPTED", label: "กำลังดูแล", empty: "ไม่มีเรื่องที่ทีมปลายทางกำลังดูแล" },
  { id: "CLOSED", label: "ปิดเรื่องแล้ว", empty: "ยังไม่มีเรื่องที่ปิดแล้ว" },
];

/** ป้ายสถานะ เคสส่งโรงพยาบาลที่ยังต้องติดตามใช้สีรอดำเนินการ แม้เคสในระบบปิดแล้ว */
function referralBadge(referral: AdvisorReferralItem, status: { label: string; className: string }) {
  return {
    label: referral.hospitalReferredAt ? referral.hospitalOutcome ?? "ส่งต่อโรงพยาบาล" : status.label,
    className: `${STATUS_BADGE_COMPACT} ${referral.hospitalOpen ? UI_STATUS_PENDING : status.className}`,
  };
}

function statusHint({ status, hospitalOpen, closingMessage }: AdvisorReferralItem): string {
  if (hospitalOpen) {
    return "ผู้เชี่ยวชาญกำลังติดตามผลจากโรงพยาบาล";
  }
  if (status === "PENDING") {
    return "รอทีมปลายทางรับเรื่อง";
  }
  if (status === "ACCEPTED") {
    return "ทีมปลายทางรับเรื่องแล้ว และกำลังดูแลต่อ";
  }
  return closingMessage || "ทีมปลายทางปิดเรื่องแล้ว";
}

/** ติดตามเคสส่งต่อ — การ์ดสถานะกรองรายการ ไม่มีหัวแถบจำนวนบนตาราง */
export function ReferralHistoryView({
  referrals,
  loadingReferrals,
  referralStatusMap,
  referralTargetMap,
  formatThaiDate,
  formatThaiDateTime,
}: ReferralHistoryViewProps) {
  const detailTitleId = useId();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<ReferralFilter>("ALL");
  const [search, setSearch] = useState("");
  const [yearFilter, setYearFilter] = useState<"ALL" | string>("ALL");

  const selected = useMemo(
    () => (selectedId ? referrals.find((item) => item.id === selectedId) ?? null : null),
    [referrals, selectedId]
  );

  const summary = useMemo(() => {
    let pending = 0;
    let accepted = 0;
    let closed = 0;
    for (const item of referrals) {
      if (item.status === "PENDING") pending += 1;
      else if (item.status === "ACCEPTED") accepted += 1;
      else closed += 1;
    }
    return { pending, accepted, closed, total: referrals.length };
  }, [referrals]);

  const countByFilter: Record<ReferralFilter, number> = {
    ALL: summary.total,
    PENDING: summary.pending,
    ACCEPTED: summary.accepted,
    CLOSED: summary.closed,
  };

  const yearOptions = useMemo(() => {
    const years = referrals.map((item) => item.year).filter((year) => year && year !== "-");
    return Array.from(new Set(years)).sort(
      (left, right) => Number(left) - Number(right) || left.localeCompare(right, "th")
    );
  }, [referrals]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return referrals.filter((item) => {
      if (activeFilter !== "ALL" && item.status !== activeFilter) {
        return false;
      }
      if (yearFilter !== "ALL" && item.year !== yearFilter) {
        return false;
      }
      if (!query) {
        return true;
      }
      const haystack = `${item.studentName} ${item.studentCode || ""}`.toLowerCase();
      return haystack.includes(query);
    });
  }, [activeFilter, referrals, search, yearFilter]);

  const pagination = useListPagination(filtered, `${activeFilter}:${yearFilter}:${search}`);
  const pageItems = pagination.pageItems;

  const emptyLabel = FILTER_META.find((tab) => tab.id === activeFilter)?.empty ?? "ไม่มีรายการ";

  return (
    <div className="space-y-6">
      <div className="ui-split-row flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className={UI_PAGE_TITLE}>ติดตามการส่งต่อ</h1>
          <p className={UI_PAGE_DESCRIPTION}>
            กดสถานะเพื่อกรอง กดรายชื่อเพื่อดูความคืบหน้า
          </p>
        </div>
        {loadingReferrals && referrals.length > 0 && <LoadingStatus />}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="tablist" aria-label="สถานะการส่งต่อ">
        {FILTER_META.map((tab) => (
          <FilterSummaryChip
            key={tab.id}
            label={tab.label}
            value={countByFilter[tab.id]}
            selected={activeFilter === tab.id}
            onClick={() => setActiveFilter(tab.id)}
          />
        ))}
      </div>

      <RosterTableCard
        toolbar={
          <>
            <RosterSearchInput
              value={search}
              onChange={setSearch}
              placeholder="ค้นหาชื่อหรือรหัส..."
              aria-label="ค้นหาการส่งต่อ"
            />
            <RosterToolbarEnd>
              <RosterSelectFilter
                value={yearFilter}
                onChange={setYearFilter}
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
        {loadingReferrals && referrals.length === 0 ? (
          <InlineLoader variant="table" flush label="กำลังโหลดประวัติการส่งต่อ" />
        ) : (
          <>
            <RosterTable
              columns={[
                { key: "student", label: "นักศึกษา", width: "32%" },
                { key: "target", label: "ส่งถึง", width: "24%" },
                { key: "date", label: "วันที่ส่ง", width: "20%" },
                { key: "status", label: "สถานะ", width: "24%" },
              ]}
              emptyMessage={emptyLabel}
            >
              {pageItems.map((referral) => {
                const badge = referralBadge(referral, referralStatusMap[referral.status]);
                const code = formatStudentIdDisplay(referral.studentCode);
                return (
                  <RosterRow key={referral.id} onClick={() => setSelectedId(referral.id)}>
                    <RosterTd>
                      <RosterPersonCell
                        name={referral.studentName}
                        meta={`${code} · ปี ${referral.year || "-"}`}
                        avatarText={code}
                      />
                    </RosterTd>
                    <RosterTd>
                      <p className="truncate text-slate-600">{referralTargetMap[referral.target]}</p>
                    </RosterTd>
                    <RosterTd className="whitespace-nowrap text-slate-600">
                      {formatThaiDateTime(referral.createdAt)}
                    </RosterTd>
                    <RosterTd>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={badge.className}>{badge.label}</span>
                        {referral.isUrgent ? (
                          <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span>
                        ) : null}
                      </div>
                    </RosterTd>
                  </RosterRow>
                );
              })}
            </RosterTable>

            <RosterMobileList emptyMessage={emptyLabel}>
              {pageItems.map((referral) => {
                const badge = referralBadge(referral, referralStatusMap[referral.status]);
                const code = formatStudentIdDisplay(referral.studentCode);
                return (
                  <button
                    key={referral.id}
                    type="button"
                    onClick={() => setSelectedId(referral.id)}
                    className="w-full text-left"
                  >
                    <RosterMobileCard>
                      <div className="flex items-start justify-between gap-3">
                        <RosterPersonCell
                          name={referral.studentName}
                          meta={`${code} · ${referralTargetMap[referral.target]}`}
                          avatarText={code}
                        />
                        <span className={`shrink-0 ${badge.className}`}>
                          {badge.label}
                        </span>
                      </div>
                      <p className="mt-3 text-sm text-slate-600">{formatThaiDateTime(referral.createdAt)}</p>
                    </RosterMobileCard>
                  </button>
                );
              })}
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

      {selected ? (
        <StaffModalOverlay panelClassName="max-w-2xl" labelledBy={detailTitleId} onEscape={() => setSelectedId(null)}>
          <div className="relative shrink-0 border-b border-slate-100 bg-white p-5 pr-16">
            <div className="min-w-0">
              <h3 id={detailTitleId} className="text-lg font-bold text-slate-800">
                รายละเอียดการส่งต่อ
              </h3>
              <p className="mt-0.5 truncate text-xs text-slate-600">
                {selected.studentName} ({formatStudentIdDisplay(selected.studentCode) || "-"})
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className={UI_DIALOG_CLOSE}
              aria-label="ปิดรายละเอียด"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
            <div className={UI_PANEL_NEUTRAL}>
              <p className="text-xs font-semibold text-slate-600">สถานะที่ติดตามได้</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className={referralBadge(selected, referralStatusMap[selected.status]).className}>
                  {referralBadge(selected, referralStatusMap[selected.status]).label}
                </span>
                {selected.isUrgent ? (
                  <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ความเร่งด่วน: วิกฤต</span>
                ) : null}
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700 [overflow-wrap:anywhere]">{statusHint(selected)}</p>
              {selected.status === "PENDING" ? null : (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <CareStatusBadge
                    status={caseCareStatus(selected.status, selected.careLevel)}
                    label={selected.status === "CLOSED" ? "ฟ้า · ปิดเรื่องแล้ว" : undefined}
                  />
                  {selected.status === "ACCEPTED" ? <FollowUpDueText dueAt={selected.followUpDueAt} /> : null}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-600">เหตุผลในการส่งต่อ</p>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                {stripSeedMarkers(selected.reason) || selected.reason?.trim() || "-"}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className={UI_PANEL_NEUTRAL}>
                <p className="flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                  <Send size={12} /> ส่งถึง
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-800">
                  {referralTargetMap[selected.target]}
                </p>
              </div>
              <div className={UI_PANEL_NEUTRAL}>
                <p className="text-[11px] font-semibold text-slate-600">วันที่ส่ง</p>
                <p className="mt-1 text-sm font-semibold text-slate-800">
                  {formatThaiDateTime(selected.createdAt)}
                </p>
              </div>
              <div className={UI_PANEL_NEUTRAL}>
                <p className="flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                  <Users size={12} /> ผู้รับผิดชอบ
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-800">
                  {selected.currentOwnerName || "ยังไม่มีผู้รับเรื่อง"}
                </p>
              </div>
              <div className={UI_PANEL_NEUTRAL}>
                <p className="text-[11px] font-semibold text-slate-600">บันทึกล่าสุด</p>
                <p className="mt-1 text-sm font-semibold text-slate-800">
                  {selected.latestCareSessionAt
                    ? formatThaiDate(selected.latestCareSessionAt)
                    : selected.careSessionCount > 0
                      ? `${selected.careSessionCount} ครั้ง`
                      : "ยังไม่มีบันทึกดูแล"}
                </p>
              </div>
            </div>

            <div className={UI_PANEL_NEUTRAL}>
              <p className="text-[11px] font-semibold text-slate-600">เส้นทางติดตาม</p>
              <p className="mt-1 text-xs text-slate-600">
                ส่งต่อ → รับเรื่อง → บันทึกดูแล → ปิดเรื่อง — กดแต่ละขั้นเพื่อดูรายละเอียด
              </p>
              <ObservationRoadmap
                steps={selected.roadmap ?? []}
                formatThaiDateTime={(value) => formatThaiDateTime(value)}
              />
            </div>
          </div>

          <div className="flex justify-center border-t border-slate-100 bg-slate-50 p-5">
            <button type="button" onClick={() => setSelectedId(null)} className={UI_BUTTON_PRIMARY}>
              ปิด
            </button>
          </div>
        </StaffModalOverlay>
      ) : null}
    </div>
  );
}

