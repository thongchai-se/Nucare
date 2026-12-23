"use client";

import {
  ArrowRightLeft,
  Bell,
  ClipboardCheck,
  Megaphone,
  Send,
  HeartHandshake,
  Users,
} from "lucide-react";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricCard } from "@/components/ui/metric-card";
import { sanitizeDisplayNote } from "@/lib/display-note";
import { getNameInitials } from "@/lib/name-prefix";
import { formatStudentIdDisplay } from "@/lib/student-id";
import { referralStatusBadgeClass, STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { UI_ACTION_PRIMARY_COMPACT, UI_BUTTON_PRIMARY, UI_INLINE_ACTION, UI_PAGE_TITLE, UI_TEXT_LINK } from "@/lib/ui-classes";
import { RiskSummaryCards } from "./risk-summary-cards";
import { OverdueWorkPanel } from "./overdue-work-panel";
import { CareOverviewPanel } from "./care-overview-panel";
import { ContactFirstPanel } from "./contact-first-panel";
import { PendingRounds } from "./pending-rounds";
import type { ScreeningReviewItem } from "@/components/screening-review/screening-review-queue";
import type {
  OpenRound,
  PendingStudent,
  RiskGroup,
  RiskInsightCard,
  ScreeningMeta,
  ScreeningStats,
  StudentDevelopmentAlert,
  WelfareTask,
} from "./types";

type DashboardViewProps = {
  screeningStats: ScreeningStats;
  screeningMeta?: ScreeningMeta;
  pendingStudents: PendingStudent[];
  wellnessActivities: RiskInsightCard[];
  welfareTasks: WelfareTask[];
  alerts?: StudentDevelopmentAlert[];
  /** ผลรอบล่าสุดที่ยังไม่มีใครติดต่อ เรียงตามความเร่งด่วนจากเซิร์ฟเวอร์ */
  contactFirst: ScreeningReviewItem[];
  reviewsFailed: boolean;
  onOpenReminder: (student: PendingStudent | null, roundId?: string | null) => void;
  onSelectRiskGroup: (group: RiskGroup) => void;
  onOpenCase: (caseId: string) => void;
  onFindStudent: (name: string) => void;
  onNavigate: (view: "care" | "tracking" | "reviews" | "wellness" | "welfare") => void;
};

/** ความคืบหน้าของแบบเดียว แสดงชื่อเมื่อเปิดหลายแบบพร้อมกัน */
function RoundProgress({ round, named, onRemind }: { round: OpenRound; named: boolean; onRemind: () => void }) {
  return (
    <li className="flex flex-col gap-4 py-5 first:pt-0 last:pb-0">
      <div className="ui-split-row flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          {named ? (
            <p className="mb-1 text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">
              {round.surveyTitle} <span className="font-normal text-slate-600">· {round.label}</span>
            </p>
          ) : null}
          <p className="text-3xl font-semibold tabular-nums tracking-tight text-slate-950">{round.percentage}%</p>
          <p className="mt-1 text-sm text-slate-600">
            ทำแบบประเมินแล้ว {round.completed} จาก {round.totalTarget} คน
            {round.pending > 0 ? <span className="text-amber-800"> · ค้าง {round.pending} คน</span> : null}
          </p>
          {round.notAssigned > 0 ? (
            <p className="mt-1 text-sm text-slate-600">ไม่อยู่ในกลุ่มเป้าหมายรอบนี้ {round.notAssigned} คน</p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onRemind}
          disabled={round.pending === 0}
          className={`${UI_BUTTON_PRIMARY} shrink-0 self-start`}
        >
          <Megaphone className="h-4 w-4" aria-hidden />
          ส่งแจ้งเตือนทั้งหมด
        </button>
      </div>
      <div
        role="progressbar"
        aria-label={`ความคืบหน้า ${round.surveyTitle} ${round.label}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={round.percentage}
        className="h-2.5 overflow-hidden rounded-full bg-slate-100"
      >
        <div
          className="h-full rounded-full bg-[#0057A8] transition-[width] duration-300"
          style={{ width: `${round.percentage}%` }}
        />
      </div>
      {round.pending === 0 && round.totalTarget > 0 ? (
        <p className="text-sm text-emerald-700">ครบทุกรายการในรอบนี้แล้ว</p>
      ) : null}
    </li>
  );
}

export function DashboardView({
  screeningStats,
  screeningMeta,
  pendingStudents,
  wellnessActivities,
  welfareTasks,
  alerts = [],
  contactFirst,
  reviewsFailed,
  onOpenReminder,
  onSelectRiskGroup,
  onOpenCase,
  onFindStudent,
  onNavigate,
}: DashboardViewProps) {
  const openRounds = screeningMeta?.openWaves ?? [];

  let waitingWelfareCount = 0;
  let openWelfareCount = 0;
  for (const task of welfareTasks) {
    if (task.referralStatus === "CLOSED") {
      continue;
    }
    openWelfareCount += 1;
    if (task.status === "รอรับเคส") {
      waitingWelfareCount += 1;
    }
  }

  // แสดงเฉพาะเคสที่ยังเปิดอยู่ในหัวข้อ "ที่ต้องติดตาม"
  const openWelfareTasks = welfareTasks.filter((task) => task.referralStatus !== "CLOSED");


  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className={UI_PAGE_TITLE}>งานพัฒนานักศึกษา</h1>
        <button type="button" className={UI_BUTTON_PRIMARY} onClick={() => onNavigate("care")}>
          <Users className="size-4" aria-hidden />
          รายชื่อนักศึกษา
        </button>
      </div>
      <ContactFirstPanel items={contactFirst} failed={reviewsFailed} onOpen={() => onNavigate("reviews")} />
      <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard
          tone="blue"
          icon={ArrowRightLeft}
          label="เคสรอรับ"
          value={waitingWelfareCount}
          emphasized={waitingWelfareCount > 0}
          onClick={() => onNavigate("welfare")}
        />
        <MetricCard
          tone="emerald"
          icon={HeartHandshake}
          label="กำลังดูแล"
          value={openWelfareCount - waitingWelfareCount}
          onClick={() => onNavigate("welfare")}
        />
        <MetricCard
          tone="amber"
          icon={ClipboardCheck}
          label="ค้างประเมิน"
          value={screeningMeta?.hasOpenSurveyWave ? screeningStats.pending : "—"}
          subtitle={!openRounds.length ? "ไม่มีรอบที่เปิดอยู่"
            : openRounds.length > 1 ? `คนที่ค้างอย่างน้อย 1 จาก ${openRounds.length} แบบ` : undefined}
          onClick={screeningMeta?.hasOpenSurveyWave ? () => onNavigate("tracking") : undefined}
        />
      </div>

      <OverdueWorkPanel onOpenCase={onOpenCase} onFindStudent={onFindStudent} />

      {alerts.length > 0 ? (
        <DashboardPanel
          title="เคสส่งต่อใหม่"
          description="มีรายการส่งมายังงานพัฒนานักศึกษา"
          icon={Bell}
          action={
            <button
              type="button"
              onClick={() => onNavigate("welfare")}
              className={UI_ACTION_PRIMARY_COMPACT}
            >
              ดูเคสส่งต่อ
            </button>
          }
          flush
        >
          <ul className="divide-y divide-slate-100">
            {alerts.slice(0, 5).map((alert) => {
              const note = sanitizeDisplayNote(alert.message);
              return (
                <li key={alert.id} className="flex items-start gap-3 px-5 py-3.5 sm:px-6">
                  <span
                    className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#0057A8]"
                    aria-hidden
                  >
                    <ArrowRightLeft className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900">{alert.studentName || "เคสส่งต่อ"}</p>
                    {note ? (
                      <p className="mt-0.5 line-clamp-2 text-sm leading-5 text-slate-600">{note}</p>
                    ) : (
                      <p className="mt-0.5 text-sm text-slate-500">เปิดเคสเพื่อดูรายละเอียด</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </DashboardPanel>
      ) : null}

      {/* แสดงความคืบหน้าและรายชื่อค้างประเมินเฉพาะตอนมีรอบเปิด ไม่ให้กล่องว่างซ้ำกันหลายกล่อง */}
      {screeningMeta?.hasOpenSurveyWave ? (
        <div className="grid gap-6 xl:grid-cols-2">
        <DashboardPanel title={openRounds.length === 1 ? `ความคืบหน้า · ${openRounds[0].label}` : "ความคืบหน้าของแต่ละแบบ"} icon={ClipboardCheck}>
          <ul className="divide-y divide-slate-100">
            {openRounds.map((round) => (
              <RoundProgress
                key={round.id}
                round={round}
                named={openRounds.length > 1}
                onRemind={() => onOpenReminder(null, round.id)}
              />
            ))}
          </ul>
        </DashboardPanel>
        <DashboardPanel
          flush
          title="ยังไม่ทำแบบประเมิน"
          description="รอบที่เปิดอยู่"
          action={
            <button type="button" onClick={() => onNavigate("tracking")} className={UI_TEXT_LINK}>
              ดูทั้งหมด
            </button>
          }
        >
          {pendingStudents.length > 0 ? (
            <ul className="divide-y divide-slate-100">
              {pendingStudents.slice(0, 3).map((student) => (
                <li
                  key={student.id}
                  className="ui-split-row flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-slate-50/80 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-sm font-semibold text-amber-800">
                      {(student.studentCode || student.id).slice(-2)}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{student.name}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {student.studentCode || student.id} • ชั้นปี {student.year} • {student.lastActive}
                      </p>
                      <div className="mt-2"><PendingRounds student={student} openRounds={openRounds} /></div>
                    </div>
                  </div>
                  <button type="button" onClick={() => onOpenReminder(student)} className={UI_INLINE_ACTION}>
                    <Send className="h-3.5 w-3.5" aria-hidden />
                    ส่งข้อความ
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={ClipboardCheck}
              title="ไม่มีนักศึกษาค้างติดตาม"
              description="เมื่อมีผู้ค้างประเมิน รายชื่อจะแสดงที่นี่"
            />
          )}
        </DashboardPanel>
        </div>
      ) : null}

      <div>
        <DashboardPanel
          title="สรุปกลุ่มเสี่ยง"
          description={`จากผลคัดกรองล่าสุด · ยังไม่ประเมิน ${screeningStats.unscreenedRiskCount.toLocaleString("th-TH")} คน`}
          action={
            <button type="button" onClick={() => onNavigate("wellness")} className={UI_TEXT_LINK}>
              ดูรายละเอียด
            </button>
          }
        >
          {wellnessActivities.length > 0 ? (
            <RiskSummaryCards items={wellnessActivities} onSelect={onSelectRiskGroup} />
          ) : (
            <EmptyState
              icon={Users}
              title="ยังไม่มีสรุปกลุ่มเสี่ยง"
              description="เมื่อมีผลคัดกรองแล้ว กลุ่มจะแสดงที่นี่"
            />
          )}
        </DashboardPanel>
      </div>

      <DashboardPanel
        title="เคสส่งต่อ"
        description="ที่ต้องติดตาม"
        action={
          <button type="button" onClick={() => onNavigate("welfare")} className={UI_TEXT_LINK}>
            ดูเคสส่งต่อ
          </button>
        }
      >
        {openWelfareTasks.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {openWelfareTasks.slice(0, 6).map((task) => {
              const note = sanitizeDisplayNote(task.note);
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onOpenCase(task.id)}
                  className="rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-[#0057A8]/25 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/30"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0057A8] text-sm font-bold text-white">
                      {getNameInitials(task.studentName, "นศ")}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-[1_1_9rem]">
                          <p className="text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">
                            {task.studentName}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {formatStudentIdDisplay(task.studentCode)}
                            {task.year && task.year !== "-" ? ` · ปี ${task.year}` : ""}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          {task.isUrgent ? (
                            <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span>
                          ) : null}
                          <span
                            className={`${STATUS_BADGE_COMPACT} ${referralStatusBadgeClass(task.referralStatus)}`}
                          >
                            {task.status}
                          </span>
                        </div>
                      </div>
                      {note ? (
                        <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate-600">{note}</p>
                      ) : null}
                      <p className="mt-3 truncate text-[11px] text-slate-500">
                        {task.acceptedByName
                          ? `ผู้รับเคส ${task.acceptedByName}`
                          : `ส่งโดย ${task.owner}`}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={ClipboardCheck}
            title="ไม่มีเคสที่ต้องติดตาม"
            description="เมื่ออาจารย์ส่งต่อมายังงานพัฒนานักศึกษา จะแสดงที่นี่"
          />
        )}
      </DashboardPanel>

      <CareOverviewPanel />
    </div>
  );
}
