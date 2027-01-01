"use client";

import { CareStatusBadge, FollowUpDueText } from "@/components/care-status-badge";
import { useMemo, useState } from "react";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { RecordTable } from "@/components/ui/record-table";
import { RosterPersonCell, RosterSearchInput, RosterSelectFilter, RosterTableCard, RosterToolbarEnd } from "@/components/ui/roster-table";
import { useListPagination } from "@/hooks/use-list-pagination";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { waitingLabel } from "@/lib/advisor-today";
import { caseCareStatus } from "@/lib/care-level";
import { stripSeedMarkers } from "@/lib/history-display";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { studentLine } from "@/lib/student-id";
import { UI_ACTION_SECONDARY_COMPACT, UI_STATUS_DANGER, UI_STATUS_PENDING } from "@/lib/ui-classes";
import { referralStage, referralStatusLabel } from "./referral-active";
import { SentMatterDialog } from "./sent-matter-dialog";
import type { AdvisorReferralItem, ReferralStatus, ReferralTarget } from "./types";

type ReferralHistoryViewProps = {
  referrals: AdvisorReferralItem[];
  loadingReferrals: boolean;
  referralStatusMap: Record<ReferralStatus, { label: string; className: string }>;
  referralTargetMap: Record<ReferralTarget, string>;
  formatThaiDate: (value: string | null) => string;
  formatThaiDateTime: (value: string | null) => string;
  /** ข่าวที่ยังไม่ได้อ่านของแต่ละเรื่อง */
  news: ReadonlyMap<string, readonly { id: string }[]>;
  onRead: (alertIds: string[]) => void;
  /** เรื่องที่ทีมปลายทางค้างเกินเวลา */
  stalled: ReadonlySet<string>;
};

type ReferralFilter = "ALL" | ReferralStatus;
const FILTERS: readonly { id: ReferralFilter; label: string; empty: string }[] = [
  { id: "ALL", label: "ทุกสถานะ", empty: "ยังไม่มีเรื่องที่ส่งต่อ" },
  { id: "PENDING", label: "รอรับเรื่อง", empty: "ไม่มีเรื่องที่รอทีมปลายทางรับ" },
  { id: "ACCEPTED", label: "กำลังดูแล", empty: "ไม่มีเรื่องที่ทีมปลายทางกำลังดูแล" },
  { id: "CLOSED", label: "จบแล้ว", empty: "ยังไม่มีเรื่องที่จบแล้ว" },
];

/** ทีมปลายทางควรรับเรื่องภายใน 24 ชั่วโมง */
const ACCEPT_WITHIN_MS = 24 * 60 * 60 * 1000;
const STAGES = ["ส่งต่อ", "รับเรื่อง", "ดูแล", "จบ"] as const;
const STAGE_INDEX: Record<ReferralStatus, number> = { PENDING: 1, ACCEPTED: 2, CLOSED: STAGES.length };

/** เรื่องที่ส่งต่อให้ทีมอื่น บอกว่าถึงขั้นไหนและอยู่กับใคร */
export function ReferralHistoryView({ referrals, loadingReferrals, referralStatusMap, referralTargetMap, formatThaiDate, formatThaiDateTime, news, onRead, stalled }: ReferralHistoryViewProps) {
  const nameOrYou = useNameOrYou();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<ReferralFilter>("ALL");
  const [search, setSearch] = useState("");
  const now = new Date();
  const selected = selectedId ? referrals.find(({ id }) => id === selectedId) : undefined;

  const counts = useMemo(() => {
    const totals: Record<ReferralFilter, number> = { ALL: referrals.length, PENDING: 0, ACCEPTED: 0, CLOSED: 0 };
    for (const referral of referrals) totals[referralStage(referral)]++;
    return totals;
  }, [referrals]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return referrals.filter((referral) => (filter === "ALL" || referralStage(referral) === filter)
      && (!query || `${referral.studentName} ${referral.studentCode ?? ""}`.toLowerCase().includes(query)))
      // เรื่องที่มีข่าวใหม่อยู่บนสุด
      .sort((left, right) => Number(news.has(right.id)) - Number(news.has(left.id)));
  }, [filter, news, referrals, search]);
  const open = (id: string) => {
    setSelectedId(id);
    const unread = news.get(id);
    if (unread) onRead(unread.map((alert) => alert.id));
  };
  const pagination = useListPagination(filtered, `${filter}:${search}`);

  const ownerText = (referral: AdvisorReferralItem): string => {
    const stage = referralStage(referral);
    if (stage === "PENDING") return `ส่งไป ${waitingLabel(referral.createdAt, now)} ยังไม่มีผู้รับ`;
    const owner = referral.currentOwnerName ? `${stage === "CLOSED" ? "ดูแลโดย" : "อยู่กับ"} ${nameOrYou(referral.currentOwnerName)}` : "";
    return [owner, stalled.has(referral.id) ? "ไม่มีความคืบหน้ามาระยะหนึ่ง" : ""].filter(Boolean).join(" · ");
  };
  const isLate = (referral: AdvisorReferralItem) => stalled.has(referral.id)
    || (referral.status === "PENDING" && now.getTime() - Date.parse(referral.createdAt) > ACCEPT_WITHIN_MS);
  const describe = (referral: AdvisorReferralItem): { now: string; hint?: string } => {
    const team = referralTargetMap[referral.target];
    const owner = nameOrYou(referral.currentOwnerName) || team;
    if (referral.hospitalOpen) return { now: referralStatusLabel(referral, referralStatusMap), hint: `${owner} ยังติดตามนักศึกษาต่อ จนกว่าจะแจ้งว่ายุติ` };
    if (referral.status === "PENDING") return { now: `รอ${team}รับเรื่อง`, hint: "ระหว่างนี้คุณยังติดต่อนักศึกษาได้ตามปกติ" };
    if (referral.status === "ACCEPTED") {
      return { now: `${owner} กำลังดูแล`, hint: referral.latestCareSessionAt ? `บันทึกการดูแลล่าสุด ${formatThaiDate(referral.latestCareSessionAt)}` : "ยังไม่มีบันทึกการดูแล" };
    }
    return { now: referral.hospitalReferredAt ? referralStatusLabel(referral, referralStatusMap) : "จบแล้ว", hint: referral.closingMessage ?? undefined };
  };

  return (
    <>
      {loadingReferrals && referrals.length > 0 ? <LoadingStatus /> : null}
      <RosterTableCard
        toolbar={
          <>
            <RosterSearchInput value={search} onChange={setSearch} placeholder="ค้นหาชื่อหรือรหัส..." aria-label="ค้นหาการส่งต่อ" />
            <RosterToolbarEnd>
              <RosterSelectFilter value={filter} onChange={(value) => setFilter(value as ReferralFilter)} aria-label="กรองสถานะการส่งต่อ">
                {FILTERS.map(({ id, label }) => <option key={id} value={id}>{label} ({counts[id]})</option>)}
              </RosterSelectFilter>
            </RosterToolbarEnd>
          </>
        }
      >
        {loadingReferrals && referrals.length === 0 ? (
          <InlineLoader variant="table" flush label="กำลังโหลดเรื่องที่ส่งต่อ" />
        ) : (
          <>
            <RecordTable
              label="เรื่องที่ส่งต่อให้ทีมอื่น" items={pagination.pageItems} rowKey={({ id }) => id} actionsWidth="16%"
              emptyMessage={search.trim() ? "ไม่พบเรื่องที่ตรงกับคำค้น" : FILTERS.find(({ id }) => id === filter)!.empty}
              columns={[
                { key: "student", label: "นักศึกษา", width: "28%", render: (referral) => (
                  <RosterPersonCell name={referral.studentName} meta={studentLine(referral.studentCode, referral.year)} onClick={() => open(referral.id)} />
                ) },
                { key: "target", label: "ส่งให้", width: "24%", render: (referral) => (
                  <><p className="text-slate-900">{referralTargetMap[referral.target]}</p><p className="mt-1 text-xs text-slate-600">{formatThaiDate(referral.createdAt)}</p></>
                ) },
                { key: "now", label: "ตอนนี้", width: "32%", render: (referral) => (
                  <>
                    <span className="flex flex-wrap gap-1.5">
                      <span className={`${STATUS_BADGE_COMPACT} ${referral.hospitalOpen ? UI_STATUS_PENDING : referralStatusMap[referral.status].className}`}>{referralStatusLabel(referral, referralStatusMap)}</span>
                      {news.has(referral.id) ? <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_DANGER}`}>อัปเดตใหม่</span> : null}
                      {referral.isUrgent && referralStage(referral) !== "CLOSED" ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span> : null}
                    </span>
                    <p className={`mt-1 text-xs empty:hidden ${isLate(referral) ? "font-semibold text-red-700" : "text-slate-600"}`}>{ownerText(referral)}</p>
                  </>
                ) },
              ]}
              actions={(referral) => (
                <button type="button" onClick={() => open(referral.id)} aria-label={`ดูความคืบหน้าของ ${referral.studentName}`} className={UI_ACTION_SECONDARY_COMPACT}>เปิดดู</button>
              )}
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

      {selected ? (
        <SentMatterDialog
          studentName={selected.studentName} subtitle={`${studentLine(selected.studentCode, selected.year)} · ส่งให้${referralTargetMap[selected.target]}`}
          stages={STAGES} stage={STAGE_INDEX[referralStage(selected)]} {...describe(selected)}
          badges={<>
            {selected.isUrgent ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span> : null}
            {selected.status === "ACCEPTED" ? <><CareStatusBadge status={caseCareStatus(selected.status, selected.careLevel)} /><FollowUpDueText dueAt={selected.followUpDueAt} /></> : null}
          </>}
          reasonLabel="เหตุผลที่คุณส่งต่อ" reason={stripSeedMarkers(selected.reason) || selected.reason?.trim() || "-"}
          steps={selected.roadmap ?? []} formatThaiDateTime={formatThaiDateTime} onClose={() => setSelectedId(null)}
        />
      ) : null}
    </>
  );
}
