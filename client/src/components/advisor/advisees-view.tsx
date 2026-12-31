"use client";

import { useMemo, useState } from "react";
import { Users } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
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
import { getNameInitials } from "@/lib/name-prefix";
import { formatStudentIdDisplay } from "@/lib/student-id";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_PAGE_DESCRIPTION, UI_PAGE_TITLE, UI_STATUS_PENDING } from "@/lib/ui-classes";
import { hasActiveReferral } from "./referral-active";
import type {
  AdvisorReferralItem,
  AdvisorStudent,
  ReferralStatus,
  RiskMeta,
  StudentRiskLevel,
} from "./types";

type AdviseesViewProps = {
  filteredStudents: AdvisorStudent[];
  searchTerm: string;
  onSearchTermChange: (value: string) => void;
  riskMeta: Record<StudentRiskLevel, RiskMeta>;
  referralStatusMap: Record<ReferralStatus, { label: string; className: string }>;
  latestReferralByStudent: Map<string, AdvisorReferralItem>;
  formatAssessmentSummary: (student: AdvisorStudent) => string;
  onOpenStudent: (studentId: string) => void;
  onRecordConversation: (student: AdvisorStudent) => void;
  onOpenReferral: (student: AdvisorStudent) => void;
};

function StatusPills({
  student,
  meta,
  referralBadge,
  referralStatus,
}: {
  student: AdvisorStudent;
  meta: RiskMeta;
  referralBadge: { label: string; className: string } | null;
  referralStatus?: ReferralStatus;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${meta.badgeClassName}`}>
        {meta.label}
      </span>
      {referralBadge ? (
        <span
          className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${
            referralStatus === "PENDING" ? UI_STATUS_PENDING : referralBadge.className
          }`}
        >
          ส่งต่อ: {referralBadge.label}
        </span>
      ) : null}
      {student.hasCrisisWellnessSignal ? (
        <span className="inline-flex rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white">
          ติดต่อโดยเร็ว
        </span>
      ) : null}
    </div>
  );
}

function RowActions({
  student,
  referralBlocked,
  latestReferral,
  fill = false,
  onRecordConversation,
  onOpenReferral,
}: {
  student: AdvisorStudent;
  referralBlocked: boolean;
  latestReferral?: AdvisorReferralItem;
  /** บนมือถือให้ปุ่มแบ่งความกว้างเท่ากัน */
  fill?: boolean;
  onRecordConversation: (student: AdvisorStudent) => void;
  onOpenReferral: (student: AdvisorStudent) => void;
}) {
  const sizeClass = fill ? "flex-1" : "";
  return (
    <div className={`flex flex-nowrap gap-2 ${fill ? "" : "justify-end"}`}>
      <button
        type="button"
        onClick={() => onRecordConversation(student)}
        className={`${UI_ACTION_SECONDARY_COMPACT} ${sizeClass} whitespace-nowrap`}
      >
        บันทึกการพูดคุย
      </button>
      <button
        type="button"
        onClick={() => onOpenReferral(student)}
        disabled={referralBlocked}
        title={
          referralBlocked
            ? latestReferral?.status === "ACCEPTED"
              ? "ส่งต่อไว้แล้ว ทีมปลายทางกำลังดูแล"
              : "ส่งต่อไว้แล้ว รอทีมปลายทางรับเรื่อง"
            : "ส่งต่อ"
        }
        className={`${UI_ACTION_PRIMARY_COMPACT} ${sizeClass} whitespace-nowrap`}
      >
        ส่งต่อ
      </button>
    </div>
  );
}

/** รายชื่อนิสิตในที่ปรึกษา — ตารางโทนเดียวกับติดตามคัดกรอง */
export function AdviseesView(props: AdviseesViewProps) {
  const {
    filteredStudents,
    searchTerm,
    onSearchTermChange,
    riskMeta,
    referralStatusMap,
    latestReferralByStudent,
    formatAssessmentSummary,
    onOpenStudent,
    onRecordConversation,
    onOpenReferral,
  } = props;

  const [yearFilter, setYearFilter] = useState<"ALL" | string>("ALL");

  const yearOptions = useMemo(() => {
    const years = filteredStudents
      .map((student) => student.year)
      .filter((year) => year && year !== "-");
    return Array.from(new Set(years)).sort(
      (left, right) => Number(left) - Number(right) || left.localeCompare(right, "th")
    );
  }, [filteredStudents]);

  const yearFilteredStudents = useMemo(
    () =>
      yearFilter === "ALL"
        ? filteredStudents
        : filteredStudents.filter((student) => student.year === yearFilter),
    [filteredStudents, yearFilter]
  );

  const pagination = useListPagination(yearFilteredStudents, `${searchTerm}:${yearFilter}`);
  const pageItems = pagination.pageItems;

  return (
    <div className="space-y-6">
      <div>
        <h1 className={UI_PAGE_TITLE}>นักศึกษาในที่ปรึกษา</h1>
        <p className={UI_PAGE_DESCRIPTION}>กดชื่อเพื่อดูประวัติประเมินและบันทึกการพูดคุย</p>
      </div>

      <RosterTableCard
        toolbar={
          <>
            <RosterSearchInput
              value={searchTerm}
              onChange={onSearchTermChange}
              placeholder="ค้นหาชื่อหรือรหัสนักศึกษา..."
              aria-label="ค้นหานักศึกษา"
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
        <RosterTable
          columns={[
            { key: "student", label: "นักศึกษา", width: "36%" },
            { key: "status", label: "สถานะ", width: "36%" },
            { key: "actions", label: "จัดการ", align: "right", width: "28%" },
          ]}
          emptyMessage={
            searchTerm.trim() ? "ไม่พบนักศึกษาที่ตรงกับคำค้น" : "ยังไม่มีนักศึกษาในที่ปรึกษา"
          }
        >
          {pageItems.map((student) => {
            const meta = riskMeta[student.riskLevel];
            const latestReferral = latestReferralByStudent.get(student.id);
            const referralBlocked = hasActiveReferral(latestReferral?.status);
            const shownReferral = referralBlocked ? latestReferral : student.otherActiveReferrals?.[0];
            const referralBadge =
              shownReferral ? referralStatusMap[shownReferral.status] : null;
            const code = formatStudentIdDisplay(student.studentId);

            return (
              <RosterRow key={student.id}>
                <RosterTd>
                  <RosterPersonCell
                    name={student.name}
                    meta={`${code} · ปี ${student.year || "-"}`}
                    avatarText={student.image || getNameInitials(student.name, "นศ")}
                    onClick={() => onOpenStudent(student.id)}
                  />
                </RosterTd>
                <RosterTd>
                  <StatusPills
                    student={student}
                    meta={meta}
                    referralBadge={referralBadge}
                    referralStatus={shownReferral?.status}
                  />
                  {student.latestInstrument ? (
                    <p className="mt-1.5 truncate text-xs text-slate-600">{formatAssessmentSummary(student)}</p>
                  ) : null}
                </RosterTd>
                <RosterTd align="right" className="max-w-none">
                  <RowActions
                    student={student}
                    referralBlocked={referralBlocked}
                    latestReferral={latestReferral}
                    onRecordConversation={onRecordConversation}
                    onOpenReferral={onOpenReferral}
                  />
                </RosterTd>
              </RosterRow>
            );
          })}
        </RosterTable>

        <RosterMobileList
          emptyMessage={
            searchTerm.trim() ? (
              "ไม่พบนักศึกษาที่ตรงกับคำค้น"
            ) : (
              <EmptyState
                icon={Users}
                title="ยังไม่มีนักศึกษาในที่ปรึกษา"
                description="เมื่อมีการมอบหมายนักศึกษา รายชื่อจะแสดงที่นี่"
              />
            )
          }
        >
          {pageItems.map((student) => {
            const meta = riskMeta[student.riskLevel];
            const latestReferral = latestReferralByStudent.get(student.id);
            const referralBlocked = hasActiveReferral(latestReferral?.status);
            const shownReferral = referralBlocked ? latestReferral : student.otherActiveReferrals?.[0];
            const referralBadge =
              shownReferral ? referralStatusMap[shownReferral.status] : null;
            const code = formatStudentIdDisplay(student.studentId);

            return (
              <RosterMobileCard key={student.id}>
                <RosterPersonCell
                  name={student.name}
                  meta={[`${code} · ปี ${student.year || "-"}`, student.latestInstrument ? formatAssessmentSummary(student) : null]
                    .filter(Boolean)
                    .join(" · ")}
                  avatarText={student.image || getNameInitials(student.name, "นศ")}
                  onClick={() => onOpenStudent(student.id)}
                />
                <StatusPills
                  student={student}
                  meta={meta}
                  referralBadge={referralBadge}
                  referralStatus={shownReferral?.status}
                />
                <RowActions
                  student={student}
                  referralBlocked={referralBlocked}
                  latestReferral={latestReferral}
                  fill
                  onRecordConversation={onRecordConversation}
                  onOpenReferral={onOpenReferral}
                />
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
