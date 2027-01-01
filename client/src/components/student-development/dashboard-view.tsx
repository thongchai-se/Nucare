"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ScreeningReviewItem } from "@/components/screening-review/screening-review-queue";
import { WaitingConsultationNotice } from "@/components/staff-consultation/waiting-consultation-notice";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { WorkspaceHeading } from "@/components/ui/workspace-heading";
import { UI_ACTION_SECONDARY_COMPACT, UI_CARD, UI_TEXT_LINK } from "@/lib/ui-classes";
import type { CrisisSignal } from "@/lib/crisis-contact";
import { CareOverviewPanel } from "./care-overview-panel";
import { MyWorkList } from "./my-work-list";
import { OverdueWorkPanel } from "./overdue-work-panel";
import type { OpenRound, PendingStudent, WelfareTask } from "./types";

const THAI_DATE = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", weekday: "long", day: "numeric", month: "long" });

type DashboardViewProps = {
  currentUserId: string;
  /** เรื่องจากอาจารย์ที่รอตอบ */
  waitingConsultations: number;
  onOpenConsultations: () => void;
  openRounds: OpenRound[];
  welfareTasks: WelfareTask[];
  /** ผลรอบล่าสุดที่ยังไม่มีใครติดต่อ null ระหว่างโหลดครั้งแรก */
  contactFirst: ScreeningReviewItem[] | null;
  reviewsFailed: boolean;
  /** แชท AI พบข้อความวิกฤต ยังไม่มีใครบันทึกผล */
  crisisSignals: CrisisSignal[];
  onReviewsChanged: () => void;
  onSignalsChanged: () => void;
  onOpenReminder: (student: PendingStudent | null, roundId?: string | null) => void;
  onOpenCase: (caseId: string) => void;
  onOpenTeamCases: () => void;
  onFindStudent: (name: string) => void;
  onOpenTracking: () => void;
};

/** ความคืบหน้าของแบบเดียว */
function RoundProgress({ round, onRemind }: { round: OpenRound; onRemind: () => void }) {
  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <p className="text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">{round.surveyTitle}</p>
      <p className="mt-0.5 text-xs text-slate-600">{round.label}</p>
      <div
        role="progressbar"
        aria-label={`ความคืบหน้า ${round.surveyTitle} ${round.label}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={round.percentage}
        className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"
      >
        <div className="h-full rounded-full bg-[#0057A8] transition-[width] duration-300" style={{ width: `${round.percentage}%` }} />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-700">
          ทำแล้ว {round.completed.toLocaleString("th-TH")} จาก {round.totalTarget.toLocaleString("th-TH")} คน
          {round.pending ? <span className="font-semibold text-amber-800"> · ค้าง {round.pending.toLocaleString("th-TH")}</span> : null}
        </p>
        {round.pending ? (
          <button type="button" aria-label={`ส่งแจ้งเตือนคนที่ค้าง ${round.surveyTitle}`} onClick={onRemind} className={UI_ACTION_SECONDARY_COMPACT}>ส่งแจ้งเตือน</button>
        ) : null}
      </div>
    </li>
  );
}

/** หน้าหลักงานพัฒนานักศึกษา งานของตัวเองอยู่ในรายการเดียว งานของคนอื่นและความคืบหน้าแบบประเมินเป็นข้อมูลประกอบ */
export function DashboardView({
  currentUserId, waitingConsultations, onOpenConsultations, openRounds, welfareTasks, contactFirst, reviewsFailed, crisisSignals,
  onReviewsChanged, onSignalsChanged, onOpenReminder, onOpenCase, onOpenTeamCases, onFindStudent, onOpenTracking,
}: DashboardViewProps) {
  const [reportOpen, setReportOpen] = useState(false);
  return (
    <div className="space-y-6">
      <WorkspaceHeading title="งานวันนี้" description={THAI_DATE.format(new Date())} />
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20.5rem]">
        <div className="min-w-0 space-y-4">
          <WaitingConsultationNotice side="STUDENT_DEVELOPMENT" waiting={waitingConsultations} onOpen={onOpenConsultations} />
          <MyWorkList
            reviews={contactFirst}
            reviewsFailed={reviewsFailed}
            cases={welfareTasks}
            currentUserId={currentUserId}
            signals={crisisSignals}
            onReviewsChanged={onReviewsChanged}
            onSignalsChanged={onSignalsChanged}
            onOpenCase={onOpenCase}
            onOpenTeamCases={onOpenTeamCases}
          />
        </div>
        <div className="grid min-w-0 items-start gap-6 md:grid-cols-2 xl:grid-cols-1">
          {openRounds.length ? (
            <DashboardPanel title="แบบประเมินที่เปิดอยู่" action={<button type="button" onClick={onOpenTracking} className={`${UI_TEXT_LINK} min-h-6`}>ดูคนที่ค้าง</button>}>
              <ul className="divide-y divide-slate-100">
                {openRounds.map((round) => <RoundProgress key={round.id} round={round} onRemind={() => onOpenReminder(null, round.id)} />)}
              </ul>
            </DashboardPanel>
          ) : null}
          <OverdueWorkPanel cases={welfareTasks} currentUserId={currentUserId} onOpenCase={onOpenCase} onFindStudent={onFindStudent} />
        </div>
      </div>

      <div className="space-y-4">
        <button
          type="button"
          aria-expanded={reportOpen}
          aria-controls="care-report"
          onClick={() => setReportOpen((open) => !open)}
          className={`${UI_CARD} flex min-h-12 w-full items-center justify-between gap-3 px-5 py-3.5 text-left text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40 sm:px-6`}
        >
          รายงานภาพรวมการดูแล
          <ChevronDown className={`size-4 shrink-0 text-slate-600 transition-transform ${reportOpen ? "rotate-180" : ""}`} aria-hidden />
        </button>
        <div id="care-report" hidden={!reportOpen}>{reportOpen ? <CareOverviewPanel /> : null}</div>
      </div>
    </div>
  );
}
