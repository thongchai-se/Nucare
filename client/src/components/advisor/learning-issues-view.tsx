"use client";

import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { InlineAlert } from "@/components/ui/inline-alert";
import { FILTER_CHIP_GROUP, FilterSummaryChip } from "@/components/ui/filter-summary-chip";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader } from "@/components/ui/page-loader";
import { RecordTable } from "@/components/ui/record-table";
import { RosterPersonCell, RosterSearchInput, RosterTableCard } from "@/components/ui/roster-table";
import { WorkspaceHeading } from "@/components/ui/workspace-heading";
import { useListPagination } from "@/hooks/use-list-pagination";
import {
  LEARNING_ACTION_LABEL, LEARNING_STATUS, courseTitle, filterLearningIssues, formatLearningDate, learningNextAction, learningNow, learningProblem, learningRelation,
  learningStatus, learningTurn, type LearningFilter, type LearningIssue,
} from "@/lib/learning-issues";
import { studentLine } from "@/lib/student-id";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY } from "@/lib/ui-classes";
import { LearningIssueDetail } from "./learning-issue-detail";
import { LearningReportDialog } from "./learning-report-dialog";

type Change = { issues: LearningIssue[]; message?: string };

const STATUS_TABS: { id: LearningFilter["status"]; label: string; empty: string }[] = [
  { id: "MINE", label: "รอคุณทำ", empty: "ไม่มีเรื่องที่รอคุณ" },
  { id: "OTHERS", label: "รอคนอื่น", empty: "ไม่มีเรื่องที่รอคนอื่น" },
  { id: "RESOLVED", label: "จบแล้ว", empty: "ยังไม่มีเรื่องที่จบ" },
];

/** บอกในบรรทัดเดียวว่ารอใครทำอะไร เรื่องที่จบแล้วแสดงผลสรุป */
function PlanProgress({ issue, now }: { issue: LearningIssue; now: Date }) {
  const { label, className } = LEARNING_STATUS[learningStatus(issue)];
  const overdue = learningNextAction(issue, now)?.state === "DUE";
  return (
    <>
      <span className={`${STATUS_BADGE_COMPACT} ${className}`}>{label}</span>
      <p className={`mt-1 line-clamp-2 text-xs empty:hidden ${overdue ? "font-semibold text-red-700" : "text-slate-700"}`}>{issue.resolvedAt ? issue.resolutionNote : learningNow(issue, now)}</p>
    </>
  );
}

/** ปัญหาการเรียนรายวิชาและการฝึกปฏิบัติของนักศึกษาในที่ปรึกษา และเรื่องที่ตนแจ้ง */
export function LearningIssuesView({ issues, loadError, openIssueId, onRetry, onChanged, onOpenIssue, studentLink }: {
  /** null ระหว่างโหลดครั้งแรกหรือโหลดไม่สำเร็จ */
  issues: LearningIssue[] | null;
  loadError: string;
  openIssueId: string | null;
  onRetry: () => void;
  onChanged: (change: Change) => void;
  onOpenIssue: (issueId: string | null) => void;
  studentLink: (studentId: string) => (() => void) | undefined;
}) {
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<LearningFilter["status"] | null>(null);
  const [reporting, setReporting] = useState(false);
  const counts = useMemo(() => {
    const totals: Record<LearningFilter["status"], number> = { MINE: 0, OTHERS: 0, RESOLVED: 0 };
    for (const issue of issues ?? []) totals[learningTurn(issue, new Date())]++;
    return totals;
  }, [issues]);
  // เปิดมาเจองานของตัวเองก่อน ถ้าไม่มีจึงแสดงเรื่องที่รอคนอื่น
  const status = picked ?? (counts.MINE || !counts.OTHERS ? "MINE" : "OTHERS");
  const filtered = useMemo(() => filterLearningIssues(issues ?? [], { search, status }, new Date()), [issues, search, status]);
  const pagination = useListPagination(filtered, `${status}:${search}`);
  const now = new Date();
  const opened = openIssueId ? issues?.find(({ id }) => id === openIssueId) : undefined;

  if (!issues) {
    return loadError ? (
      <div className="space-y-3">
        <InlineAlert>{loadError}</InlineAlert>
        <button type="button" onClick={onRetry} className={UI_BUTTON_SECONDARY}>ลองใหม่</button>
      </div>
    ) : <InlineLoader variant="table" label="กำลังโหลดปัญหาการเรียนและการฝึก" />;
  }
  if (opened) {
    return <LearningIssueDetail key={opened.id} issue={opened} onBack={() => onOpenIssue(null)} onChanged={onChanged} onOpenStudent={studentLink(opened.student.id)} />;
  }

  const emptyMessage = search.trim() ? "ไม่พบเรื่องที่ตรงกับคำค้น" : STATUS_TABS.find(({ id }) => id === status)!.empty;
  return (
    <div className="space-y-6">
      <WorkspaceHeading title="ปัญหาการเรียน/ฝึก" description="อาจารย์ผู้สอนแจ้งปัญหา อาจารย์ที่ปรึกษาวางแผนช่วย แล้วทุกคนเห็นว่าตอนนี้รอใคร" actions={
        <button type="button" onClick={() => setReporting(true)} className={`${UI_BUTTON_PRIMARY} min-h-11`}>
          <Plus className="size-4 shrink-0" aria-hidden /> แจ้งปัญหา
        </button>
      } />
      {openIssueId ? <InlineAlert>ไม่พบเรื่องนี้ อาจเปลี่ยนอาจารย์ที่ปรึกษาแล้ว</InlineAlert> : null}

      <div className={FILTER_CHIP_GROUP} role="tablist" aria-label="ใครต้องทำต่อ">
        {STATUS_TABS.map(({ id, label }) => (
          <FilterSummaryChip key={id} label={label} value={counts[id]} selected={status === id} onClick={() => setPicked(id)} />
        ))}
      </div>

      <RosterTableCard toolbar={<RosterSearchInput value={search} onChange={setSearch} placeholder="ค้นหาชื่อ รหัส หรือรายวิชา..." aria-label="ค้นหาปัญหาการเรียน" />}>
        <RecordTable
          label="ปัญหาการเรียนและการฝึก" items={pagination.pageItems} rowKey={({ id }) => id} emptyMessage={emptyMessage} actionsWidth="14%"
          columns={[
            { key: "student", label: "นักศึกษา", width: "21%", render: ({ id, student }) => (
              <RosterPersonCell name={student.name} meta={studentLine(student.studentId, student.studyYear)} onClick={() => onOpenIssue(id)} />
            ) },
            { key: "problem", label: "ปัญหา", width: "23%", render: (issue) => (
              <><p className="text-slate-900">{learningProblem(issue)}</p><p className="mt-1 text-xs text-slate-600">{courseTitle(issue)} · {formatLearningDate(issue.occurredAt)}</p></>
            ) },
            { key: "relation", label: "ใครแจ้ง", width: "19%", render: (issue) => {
              const { text, role } = learningRelation(issue);
              return <><p className="text-slate-900">{text}</p><p className="mt-1 text-xs text-slate-600">{role}</p></>;
            } },
            { key: "now", label: "ตอนนี้", width: "23%", render: (issue) => <PlanProgress issue={issue} now={now} /> },
          ]}
          actions={(issue) => {
            const next = learningNextAction(issue, now);
            return (
              <button type="button" onClick={() => onOpenIssue(issue.id)} className={next ? UI_ACTION_PRIMARY_COMPACT : UI_ACTION_SECONDARY_COMPACT}>
                {next ? LEARNING_ACTION_LABEL[next.state] : "เปิดดู"}
              </button>
            );
          }}
        />
        {pagination.total > 0 ? (
          <ListPaginationFooter
            total={pagination.total} rangeStart={pagination.rangeStart} rangeEnd={pagination.rangeEnd} currentPage={pagination.currentPage}
            canGoPrev={pagination.canGoPrev} canGoNext={pagination.canGoNext}
            onPrev={() => pagination.setCurrentPage((page) => Math.max(1, page - 1))} onNext={() => pagination.setCurrentPage((page) => page + 1)}
          />
        ) : null}
      </RosterTableCard>

      {reporting ? (
        <LearningReportDialog
          isAdvisee={(studentId) => Boolean(studentLink(studentId))}
          onClose={() => setReporting(false)}
          onSaved={({ ids, issues: latest, message }) => {
            setReporting(false);
            onChanged({ issues: latest, message });
            if (ids.length === 1) return onOpenIssue(ids[0]);
            // แจ้งหลายคนแล้วอยู่ที่รายการ เปิดแท็บที่มีเรื่องใหม่
            const first = latest.find(({ id }) => id === ids[0]);
            if (first) setPicked(learningTurn(first, new Date()));
          }}
        />
      ) : null}
    </div>
  );
}
