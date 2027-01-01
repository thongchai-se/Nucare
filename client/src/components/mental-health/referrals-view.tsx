"use client";

import { useNameOrYou } from "@/hooks/use-name-or-you";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { useMemo, useState } from "react";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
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
  RosterWideFallback,
  RosterToolbarEnd,
} from "@/components/ui/roster-table";
import { useListPagination } from "@/hooks/use-list-pagination";
import { stripSeedMarkers } from "@/lib/history-display";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_PAGE_DESCRIPTION, UI_PAGE_TITLE } from "@/lib/ui-classes";
import type { MentalHealthCase, MentalHealthReferral, RiskClasses } from "./types";

type ReferralsViewProps = {
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  filteredReferrals: MentalHealthReferral[];
  activeCaseByReferralId: Map<string, MentalHealthCase>;
  busyReferralId: string | null;
  formatThaiDateTime: (value: string) => string;
  getRiskClasses: (riskLevel: MentalHealthReferral["student"]["riskLevel"]) => RiskClasses;
  handleUpdateReferral: (referralId: string, status: MentalHealthReferral["status"]) => void | Promise<void>;
  openCareModal: (item: MentalHealthCase) => void;
};

function ReferralActions({
  item,
  activeCaseByReferralId,
  busyReferralId,
  handleUpdateReferral,
  openCareModal,
}: {
  item: MentalHealthReferral;
  activeCaseByReferralId: Map<string, MentalHealthCase>;
  busyReferralId: string | null;
  handleUpdateReferral: (referralId: string, status: MentalHealthReferral["status"]) => void | Promise<void>;
  openCareModal: (item: MentalHealthCase) => void;
}) {
  const busy = busyReferralId === item.id;
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {item.status === "PENDING" ? (
        <button
          type="button"
          disabled={Boolean(busyReferralId)}
          onClick={() => handleUpdateReferral(item.id, "ACCEPTED")}
          className={UI_ACTION_PRIMARY_COMPACT}
        >
          <ConfirmSubmitLabel busy={busy}>
            {busy ? "กำลังรับเคส..." : "ยืนยันรับเคส"}
          </ConfirmSubmitLabel>
        </button>
      ) : null}
      {item.status === "ACCEPTED" ? (
        <button
          type="button"
          onClick={() => {
            const target = activeCaseByReferralId.get(item.id);
            if (target) {
              openCareModal(target);
            }
          }}
          className={UI_ACTION_SECONDARY_COMPACT}
        >
          บันทึกผล
        </button>
      ) : null}
      {item.status === "PENDING" ? (
        <button
          type="button"
          disabled={Boolean(busyReferralId)}
          onClick={() => handleUpdateReferral(item.id, "CLOSED")}
          className={UI_ACTION_SECONDARY_COMPACT}
        >
          {busy ? "กำลังดำเนินการ..." : "ปฏิเสธคิว"}
        </button>
      ) : null}
      {item.status === "ACCEPTED" ? (
        <button
          type="button"
          disabled={Boolean(busyReferralId)}
          onClick={() => handleUpdateReferral(item.id, "CLOSED")}
          className={UI_ACTION_SECONDARY_COMPACT}
        >
          {busy ? "กำลังปิดเคส..." : "ปิดเคส"}
        </button>
      ) : null}
    </div>
  );
}

export function ReferralsView({
  searchQuery,
  setSearchQuery,
  filteredReferrals,
  activeCaseByReferralId,
  busyReferralId,
  formatThaiDateTime,
  getRiskClasses,
  handleUpdateReferral,
  openCareModal,
}: ReferralsViewProps) {
  const nameOrYou = useNameOrYou();
  const [statusFilter, setStatusFilter] = useState<"ALL" | MentalHealthReferral["status"]>("ALL");

  const statusFilteredReferrals = useMemo(
    () =>
      statusFilter === "ALL"
        ? filteredReferrals
        : filteredReferrals.filter((item) => item.status === statusFilter),
    [filteredReferrals, statusFilter]
  );

  const pagination = useListPagination(statusFilteredReferrals, `${searchQuery}:${statusFilter}`);
  const pageItems = pagination.pageItems;

  return (
    <div className="space-y-6">
      <div>
        <h1 className={UI_PAGE_TITLE}>รายการส่งต่อ</h1>
        <p className={UI_PAGE_DESCRIPTION}>
          ดูประวัติที่คิวรอรับเคสก่อนกดรับ นักศึกษามีเคสเปิดได้ทีละ 1
        </p>
      </div>

      <RosterTableCard
        toolbar={
          <>
            <RosterSearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="ค้นหาชื่อนักศึกษา หรือผู้ส่งต่อ"
              aria-label="ค้นหารายการส่งต่อ"
            />
            <RosterToolbarEnd>
              <RosterSelectFilter
                value={statusFilter}
                onChange={(value) => setStatusFilter(value as "ALL" | MentalHealthReferral["status"])}
                aria-label="กรองสถานะส่งต่อ"
              >
                <option value="ALL">ทุกสถานะ</option>
                <option value="PENDING">รอรับเคส</option>
                <option value="ACCEPTED">กำลังดูแล</option>
                <option value="CLOSED">ปิดแล้ว</option>
              </RosterSelectFilter>
            </RosterToolbarEnd>
          </>
        }
      >
        <RosterTable
          columns={[
            { key: "student", label: "นักศึกษา", width: "30%" },
            { key: "risk", label: "ความเสี่ยง", width: "14%" },
            { key: "advisor", label: "ผู้ส่งต่อ", width: "20%" },
            { key: "date", label: "วันที่ส่งเรื่อง", width: "14%", wideOnly: true },
            { key: "actions", label: "จัดการ", align: "right", width: "22%" },
          ]}
          emptyMessage="ไม่พบรายการส่งต่อที่ตรงกับคำค้นหา"
        >
          {pageItems.map((item) => {
            const risk = getRiskClasses(item.student.riskLevel);
            const statusLabel =
              item.status === "PENDING" ? "รอรับเคส" : item.status === "ACCEPTED" ? "กำลังดูแล" : "ปิดเคสแล้ว";
            return (
              <RosterRow key={item.id}>
                <RosterTd>
                  <RosterPersonCell
                    name={item.student.name}
                    meta={`${item.student.studentId || "ไม่ระบุรหัส"} · ปี ${item.student.year} · ${statusLabel}`}
                    avatarText={item.student.name}
                  />
                </RosterTd>
                <RosterTd>
                  <span className={`${STATUS_BADGE_COMPACT} ${risk.badge}`}>
                    {risk.label}
                  </span>
                </RosterTd>
                <RosterTd className="text-slate-600">
                  <p className="truncate">{nameOrYou(item.advisorName)}</p>
                  {item.currentOwnerName ? (
                    <p className="mt-1 truncate text-xs text-slate-600">ผู้รับเคส: {nameOrYou(item.currentOwnerName)}</p>
                  ) : null}
                  <RosterWideFallback>{formatThaiDateTime(item.createdAt)}</RosterWideFallback>
                </RosterTd>
                <RosterTd wideOnly className="whitespace-nowrap text-slate-600">
                  {formatThaiDateTime(item.createdAt)}
                </RosterTd>
                <RosterTd align="right">
                  <ReferralActions
                    item={item}
                    activeCaseByReferralId={activeCaseByReferralId}
                    busyReferralId={busyReferralId}
                    handleUpdateReferral={handleUpdateReferral}
                    openCareModal={openCareModal}
                  />
                </RosterTd>
              </RosterRow>
            );
          })}
        </RosterTable>

        <RosterMobileList emptyMessage="ไม่พบรายการส่งต่อที่ตรงกับคำค้นหา">
          {pageItems.map((item) => {
            const risk = getRiskClasses(item.student.riskLevel);
            const statusLabel =
              item.status === "PENDING" ? "รอรับเคส" : item.status === "ACCEPTED" ? "กำลังดูแล" : "ปิดเคสแล้ว";
            return (
              <RosterMobileCard key={item.id}>
                <div className="flex items-start justify-between gap-3">
                  <RosterPersonCell
                    name={item.student.name}
                    meta={`${item.student.studentId || "ไม่ระบุรหัส"} · ปี ${item.student.year} · ${statusLabel} · ${nameOrYou(item.advisorName)}`}
                    avatarText={item.student.name}
                  />
                  <span className={`${STATUS_BADGE_COMPACT} ${risk.badge}`}>
                    {risk.label}
                  </span>
                </div>
                <p className="mt-3 text-sm text-slate-600">
                  {stripSeedMarkers(item.reason) || item.reason}
                </p>
                {item.currentOwnerName ? (
                  <p className="mt-2 text-xs text-slate-600">ผู้รับเคส: {nameOrYou(item.currentOwnerName)}</p>
                ) : null}
                <div className="mt-4">
                  <ReferralActions
                    item={item}
                    activeCaseByReferralId={activeCaseByReferralId}
                    busyReferralId={busyReferralId}
                    handleUpdateReferral={handleUpdateReferral}
                    openCareModal={openCareModal}
                  />
                </div>
              </RosterMobileCard>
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
      </RosterTableCard>
    </div>
  );
}
