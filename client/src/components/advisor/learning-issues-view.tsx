"use client";

import { useMemo, useState } from "react";
import { BookOpen, Plus } from "lucide-react";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader } from "@/components/ui/page-loader";
import {
  RosterMobileCard, RosterMobileList, RosterPersonCell, RosterRow, RosterSearchInput, RosterSelectFilter, RosterTable, RosterTableCard, RosterTd,
  RosterToolbarEnd,
} from "@/components/ui/roster-table";
import { useListPagination } from "@/hooks/use-list-pagination";
import {
  LEARNING_STATUS, courseTitle, filterLearningIssues, formatLearningDate, learningNextAction, learningProblem, learningStatus,
  type LearningFilter, type LearningIssue,
} from "@/lib/learning-issues";
import { formatStudentIdDisplay } from "@/lib/student-id";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_PAGE_DESCRIPTION, UI_PAGE_TITLE } from "@/lib/ui-classes";
import { LearningIssueDetail } from "./learning-issue-detail";
import { LearningReportDialog } from "./learning-report-dialog";

type Change = { issues: LearningIssue[]; message?: string };

/** ความคืบหน้าของแผนในบรรทัดเดียว */
function PlanProgress({ issue, now }: { issue: LearningIssue; now: Date }) {
  const status = LEARNING_STATUS[learningStatus(issue)];
  const next = learningNextAction(issue, now);
  const done = issue.steps.filter(({ doneAt }) => doneAt).length;
  return (
    <div className="min-w-0">
      <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${status.className}`}>{status.label}</span>
      {next?.state === "DUE" || next?.state === "CLOSE" ? (
        <p className={`mt-1 line-clamp-2 text-xs ${next.state === "DUE" ? "font-semibold text-red-700" : "text-slate-600"}`}>{next.text}</p>
      ) : issue.steps.length ? (
        <p className="mt-1 text-xs text-slate-600">เสร็จ {done.toLocaleString("th-TH")} จาก {issue.steps.length.toLocaleString("th-TH")} ขั้นตอน</p>
      ) : null}
    </div>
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
  const [filter, setFilter] = useState<LearningFilter>({ search: "", scope: "ALL", status: "OPEN" });
  const [reporting, setReporting] = useState(false);
  const filtered = useMemo(() => filterLearningIssues(issues ?? [], filter), [issues, filter]);
  const pagination = useListPagination(filtered, JSON.stringify(filter));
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

  const emptyMessage = filter.search.trim()
    ? "ไม่พบเรื่องที่ตรงกับคำค้น"
    : filter.status === "OPEN" ? "ไม่มีเรื่องที่ยังไม่จบ" : "ไม่มีเรื่องในตัวกรองนี้";
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className={UI_PAGE_TITLE}>ปัญหาการเรียนและการฝึก</h1>
          <p className={UI_PAGE_DESCRIPTION}>เรื่องของนักศึกษาในที่ปรึกษา และเรื่องที่คุณแจ้ง</p>
        </div>
        <button type="button" onClick={() => setReporting(true)} className={`${UI_BUTTON_PRIMARY} min-h-11`}>
          <Plus className="size-4 shrink-0" aria-hidden /> แจ้งปัญหา
        </button>
      </div>
      {openIssueId ? <InlineAlert>ไม่พบเรื่องนี้ อาจเปลี่ยนอาจารย์ที่ปรึกษาแล้ว</InlineAlert> : null}

      <RosterTableCard
        toolbar={
          <>
            <RosterSearchInput value={filter.search} onChange={(search) => setFilter({ ...filter, search })} placeholder="ค้นหาชื่อ รหัส หรือรายวิชา..." aria-label="ค้นหาปัญหาการเรียน" />
            <RosterToolbarEnd>
              <RosterSelectFilter value={filter.scope} onChange={(scope) => setFilter({ ...filter, scope: scope as LearningFilter["scope"] })} aria-label="กรองความเกี่ยวข้อง">
                <option value="ALL">ทั้งหมด</option>
                <option value="ADVISEE">ในที่ปรึกษา</option>
                <option value="REPORTED">ที่ฉันแจ้ง</option>
              </RosterSelectFilter>
              <RosterSelectFilter value={filter.status} onChange={(status) => setFilter({ ...filter, status: status as LearningFilter["status"] })} aria-label="กรองสถานะ">
                <option value="OPEN">ยังไม่จบ</option>
                <option value="WAITING">{LEARNING_STATUS.WAITING.label}</option>
                <option value="HELPING">{LEARNING_STATUS.HELPING.label}</option>
                <option value="RESOLVED">{LEARNING_STATUS.RESOLVED.label}</option>
                <option value="ALL">ทุกสถานะ</option>
              </RosterSelectFilter>
            </RosterToolbarEnd>
          </>
        }
      >
        <RosterTable
          columns={[
            { key: "student", label: "นักศึกษา", width: "26%" },
            { key: "problem", label: "ปัญหา", width: "34%" },
            { key: "plan", label: "แผนช่วยเหลือ", width: "26%" },
            { key: "date", label: "วันที่พบ", width: "14%" },
          ]}
          emptyMessage={emptyMessage}
        >
          {pagination.pageItems.map((issue) => (
            <RosterRow key={issue.id} onClick={() => onOpenIssue(issue.id)}>
              <RosterTd><RosterPersonCell name={issue.student.name} meta={formatStudentIdDisplay(issue.student.studentId)} onClick={() => onOpenIssue(issue.id)} /></RosterTd>
              <RosterTd>
                <p className="line-clamp-2 text-sm text-slate-900 [overflow-wrap:anywhere]">{learningProblem(issue)}</p>
                <p className="mt-1 flex items-start gap-1 text-xs text-slate-600"><BookOpen className="mt-0.5 size-3 shrink-0" aria-hidden /><span className="line-clamp-2 [overflow-wrap:anywhere]">{courseTitle(issue)}</span></p>
              </RosterTd>
              <RosterTd><PlanProgress issue={issue} now={now} /></RosterTd>
              <RosterTd className="text-slate-600">{formatLearningDate(issue.occurredAt)}</RosterTd>
            </RosterRow>
          ))}
        </RosterTable>
        <RosterMobileList emptyMessage={emptyMessage}>
          {pagination.pageItems.map((issue) => (
            <button key={issue.id} type="button" onClick={() => onOpenIssue(issue.id)} className="w-full text-left">
              <RosterMobileCard>
                <RosterPersonCell name={issue.student.name} meta={formatStudentIdDisplay(issue.student.studentId)} />
                <p className="text-sm text-slate-900 [overflow-wrap:anywhere]">{learningProblem(issue)} · {courseTitle(issue)}</p>
                <PlanProgress issue={issue} now={now} />
                <p className="text-xs text-slate-600">พบ {formatLearningDate(issue.occurredAt)}</p>
              </RosterMobileCard>
            </button>
          ))}
        </RosterMobileList>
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
          onClose={() => setReporting(false)}
          onSaved={({ id, issues: latest, message }) => {
            setReporting(false);
            onChanged({ issues: latest, message });
            onOpenIssue(id);
          }}
        />
      ) : null}
    </div>
  );
}
