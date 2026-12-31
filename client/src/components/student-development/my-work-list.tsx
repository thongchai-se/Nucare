"use client";

import { useMemo, useState } from "react";
import { CalendarClock, ClipboardCheck, HeartHandshake, Inbox, Phone, type LucideIcon } from "lucide-react";
import { CareStatusBadge, FollowUpDueText } from "@/components/care-status-badge";
import { ScreeningFollowUpDialog } from "@/components/screening-review/screening-follow-up-dialog";
import { ContactPhones, ScreeningReferralModal, type ScreeningReviewItem } from "@/components/screening-review/screening-review-queue";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { waitingLabel } from "@/lib/advisor-today";
import { caseCareStatus } from "@/lib/care-level";
import { buildDevelopmentToday, developmentRows, isLate, type DevelopmentAction, type DevelopmentTask } from "@/lib/development-today";
import { sanitizeDisplayNote } from "@/lib/display-note";
import { SHORT_TOAST_DURATION_MS } from "@/lib/expandable-toast";
import { contactReason, followUpLabel } from "@/lib/screening-follow-up";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { formatStudentIdDisplay } from "@/lib/student-id";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_TEXT_LINK } from "@/lib/ui-classes";
import type { WelfareTask } from "./types";

const REVIEWS_PATH = "/api/student-development/screening-reviews";
const VISIBLE_ROWS = 8;
const ROW_ACTION = "min-h-11 flex-1 justify-center whitespace-nowrap sm:min-h-10 sm:flex-none";

type Task = DevelopmentTask<ScreeningReviewItem, WelfareTask>;
type Group = DevelopmentAction | "upcoming";

/** สีและไอคอนของการ์ดใช้ซ้ำในแถว ให้รู้ว่าแถวนี้เป็นงานกลุ่มไหน */
const GROUPS: { id: Group; label: string; hint: string; icon: LucideIcon; tone: string }[] = [
  { id: "contact", label: "ต้องติดต่อ", hint: "ติดต่อนักศึกษาแล้วบันทึกการติดต่อ", icon: Phone, tone: "bg-rose-600" },
  { id: "accept", label: "รอรับเคส", hint: "อ่านเรื่องได้เลย เบอร์ติดต่อจะแสดงหลังรับเคส", icon: Inbox, tone: "bg-[#0057A8]" },
  { id: "followUp", label: "ถึงรอบติดตาม", hint: "เคสของคุณที่ครบกำหนด หรือยังไม่ได้ตั้งรอบติดตาม", icon: CalendarClock, tone: "bg-amber-600" },
  { id: "upcoming", label: "ยังไม่ถึงรอบ", hint: "เคสที่คุณดูแลอยู่ วันนี้ยังไม่ต้องทำอะไร", icon: HeartHandshake, tone: "bg-emerald-600" },
];
const groupOf = (id: Group) => GROUPS.find((group) => group.id === id)!;

function GroupIcon({ id }: { id: Group }) {
  const { icon: Icon, tone } = groupOf(id);
  return (
    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${tone}`}>
      <Icon className="h-[18px] w-[18px]" aria-hidden />
    </span>
  );
}

const isUrgent = (task: Task) => (task.action === "contact" ? task.review.urgent : task.action === "accept" && Boolean(task.case.isUrgent));

function Waiting({ prefix, at, now }: { prefix: string; at: string; now: Date }) {
  return <span className={isLate(at, now) ? "font-semibold text-red-700" : undefined}>{prefix}{waitingLabel(at, now)}</span>;
}

function TaskDetail({ task, now }: { task: Task; now: Date }) {
  if (task.action === "contact") {
    return (
      <>
        <p className="mt-0.5 text-sm text-slate-800">{contactReason(task.review)}</p>
        <p className="mt-1 text-xs text-slate-600">{followUpLabel(task.review, "staff")} · <Waiting prefix="ทำแบบประเมิน " at={task.at} now={now} /></p>
        <ContactPhones item={task.review} />
      </>
    );
  }
  if (task.action === "accept") {
    return (
      <>
        <p className="mt-0.5 text-sm text-slate-800 [overflow-wrap:anywhere]">ส่งต่อโดย {task.case.owner}</p>
        <p className="mt-1 text-xs text-slate-600"><Waiting prefix="ส่งมา " at={task.at} now={now} /></p>
      </>
    );
  }
  const note = sanitizeDisplayNote(task.case.note);
  return (
    <>
      {note ? <p className="mt-0.5 line-clamp-2 text-sm text-slate-800 [overflow-wrap:anywhere]">{note}</p> : null}
      <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
        {task.case.careLevel ? <CareStatusBadge status={task.case.careLevel} /> : "รับเคสแล้ว ยังไม่ได้ตั้งรอบติดตาม"}
        <FollowUpDueText dueAt={task.case.followUpDueAt} />
      </p>
    </>
  );
}

type MyWorkListProps = {
  /** null ระหว่างโหลดครั้งแรก */
  reviews: ScreeningReviewItem[] | null;
  reviewsFailed: boolean;
  cases: WelfareTask[];
  currentUserId: string;
  onReviewsChanged: () => void;
  onOpenCase: (caseId: string) => void;
  onOpenTeamCases: () => void;
};

/** งานที่รอเจ้าหน้าที่คนนี้ รวมทุกเรื่องไว้รายการเดียว หนึ่งแถวและหนึ่งปุ่มหลักต่อนักศึกษา การ์ดด้านบนใช้กรอง */
export function MyWorkList({ reviews, reviewsFailed, cases, currentUserId, onReviewsChanged, onOpenCase, onOpenTeamCases }: MyWorkListProps) {
  const { pushToast } = useDashboardToast();
  const [picked, setPicked] = useState<Group | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [followUpTarget, setFollowUpTarget] = useState<ScreeningReviewItem | null>(null);
  const [referTarget, setReferTarget] = useState<ScreeningReviewItem | null>(null);
  const now = new Date();
  const { people, upcoming } = useMemo(
    () => buildDevelopmentToday({ reviews: reviews ?? [], cases, currentUserId, now: new Date() }),
    [reviews, cases, currentUserId],
  );

  if (reviews === null && !reviewsFailed) {
    return <DashboardPanel title="สิ่งที่ต้องทำ" flush><InlineLoader variant="table" flush label="กำลังโหลดสิ่งที่ต้องทำ" /></DashboardPanel>;
  }

  const countOf = (id: Group) => (id === "upcoming" ? upcoming.length : developmentRows(people, id).length);
  // ทำกลุ่มที่เลือกหมดแล้ว กลับไปแสดงงานทั้งหมด
  const active = picked && countOf(picked) ? picked : null;
  const rows = active === "upcoming" ? [] : developmentRows(people, active);
  // งานด่วนและคนที่ต้องติดต่อเห็นครบเสมอ
  const limit = expanded ? rows.length : Math.max(VISIBLE_ROWS, rows.filter(({ main }) => main.rank <= 1).length);
  const pick = (next: Group | null) => { setPicked(next); setExpanded(false); };
  const finish = (message: string) => {
    setFollowUpTarget(null);
    setReferTarget(null);
    pushToast({ title: message, tone: "success", durationMs: SHORT_TOAST_DURATION_MS });
    onReviewsChanged();
  };

  return (
    <div className="space-y-4">
      {reviewsFailed ? (
        <div className="space-y-3">
          <InlineAlert>โหลดรายชื่อที่ต้องติดต่อไม่สำเร็จ รายการด้านล่างอาจไม่ครบ</InlineAlert>
          <button type="button" onClick={onReviewsChanged} className={UI_ACTION_SECONDARY_COMPACT}>ลองใหม่</button>
        </div>
      ) : null}

      <div role="group" aria-label="กรองงานของฉัน" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {GROUPS.map(({ id, label, icon: Icon, tone }) => {
          const count = countOf(id);
          const selected = id === active;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={selected}
              disabled={!count}
              onClick={() => pick(selected ? null : id)}
              className={`flex items-center gap-2.5 rounded-2xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40 2xl:gap-3 2xl:p-4 ${
                selected ? "border-[#0057A8] bg-[#0057A8]/5" : count ? "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50" : "border-slate-200 bg-white"
              }`}
            >
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${count ? tone : "bg-slate-400"}`}>
                <Icon className="h-[18px] w-[18px]" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className={`block text-2xl font-semibold leading-none tabular-nums ${count ? "text-slate-950" : "text-slate-600"}`}>
                  {count.toLocaleString("th-TH")} <span className="text-sm font-medium text-slate-600">คน</span>
                </span>
                <span className={`mt-1 block text-xs font-medium 2xl:text-sm ${selected ? "text-[#0057A8]" : "text-slate-600"}`}>{label}</span>
              </span>
            </button>
          );
        })}
      </div>

      {!people.length && active === null ? (
        reviewsFailed ? null : (
          <DashboardPanel>
            <EmptyState icon={ClipboardCheck} title="ไม่มีงานค้าง" description="ผลที่ต้องติดต่อ เคสใหม่ และเคสที่ถึงรอบติดตามจะแสดงที่นี่" />
          </DashboardPanel>
        )
      ) : (
        <DashboardPanel
          flush
          title={active ? groupOf(active).label : `สิ่งที่ต้องทำ ${people.length.toLocaleString("th-TH")} คน`}
          description={active ? groupOf(active).hint : "เรียงจากเรื่องด่วนและค้างนานที่สุด"}
          action={active ? <button type="button" onClick={() => pick(null)} className={`${UI_TEXT_LINK} min-h-6`}>ดูงานทั้งหมด</button> : undefined}
        >
          {active === "upcoming" ? (
            <>
              <ul className="divide-y divide-slate-100">
                {upcoming.map((item) => (
                  <li key={item.id} className="flex items-center gap-3.5 px-5 py-4 sm:px-6">
                    <GroupIcon id="upcoming" />
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-semibold text-slate-900 [overflow-wrap:anywhere]">{item.studentName}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        <CareStatusBadge status={caseCareStatus(item.referralStatus, item.careLevel)} />
                        {item.followUpDueAt ? <FollowUpDueText dueAt={item.followUpDueAt} /> : "ดูแลตามปกติ"}
                      </p>
                    </div>
                    <button type="button" aria-label={`ดูเคส ${item.studentName}`} onClick={() => onOpenCase(item.id)} className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11 shrink-0 sm:min-h-10`}>ดูเคส</button>
                  </li>
                ))}
              </ul>
              <button type="button" onClick={onOpenTeamCases} className={`${UI_TEXT_LINK} min-h-12 w-full border-t border-slate-100`}>ดูเคสของทั้งทีม</button>
            </>
          ) : (
            <>
              <ul className="divide-y divide-slate-100">
                {rows.slice(0, limit).map(({ person, main, others }) => (
                  <li key={person.studentId} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-6">
                    <div className="flex min-w-0 flex-1 items-start gap-3.5">
                      <GroupIcon id={main.action} />
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-base font-semibold text-slate-900 [overflow-wrap:anywhere]">{person.name}</span>
                          <span className="text-xs text-slate-600">
                            {person.code ? formatStudentIdDisplay(person.code) : ""}{person.year && person.year !== "-" ? ` · ปี ${person.year}` : ""}
                          </span>
                          {isUrgent(main) ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span> : null}
                        </p>
                        <TaskDetail task={main} now={now} />
                        {others.length ? (
                          <p className="mt-1 text-xs font-medium text-slate-700">
                            มีอีก {others.length.toLocaleString("th-TH")} เรื่อง: {[...new Set(others.map(({ action }) => groupOf(action).label))].join(", ")}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 sm:flex-row-reverse">
                      {main.action === "contact" ? (
                        <>
                          <button type="button" aria-label={`บันทึกการติดต่อ ${person.name}`} onClick={() => setFollowUpTarget(main.review)} className={`${UI_ACTION_PRIMARY_COMPACT} ${ROW_ACTION} sm:w-36`}>บันทึกการติดต่อ</button>
                          <button type="button" aria-label={`ส่งต่อ ${person.name}`} onClick={() => setReferTarget(main.review)} className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11 sm:min-h-10`}>ส่งต่อ</button>
                        </>
                      ) : (
                        <button type="button" aria-label={`${main.action === "accept" ? "ดูและรับเคส" : "ติดตามเคส"} ${person.name}`} onClick={() => onOpenCase(main.case.id)} className={`${UI_ACTION_PRIMARY_COMPACT} ${ROW_ACTION} sm:w-36`}>
                          {main.action === "accept" ? "ดูและรับเคส" : "ติดตามเคส"}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {rows.length > limit ? (
                <button type="button" onClick={() => setExpanded(true)} className={`${UI_TEXT_LINK} min-h-12 w-full border-t border-slate-100`}>
                  ดูอีก {(rows.length - limit).toLocaleString("th-TH")} คน
                </button>
              ) : null}
            </>
          )}
        </DashboardPanel>
      )}

      {followUpTarget ? (
        <ScreeningFollowUpDialog title="บันทึกการติดต่อ" basePath={REVIEWS_PATH} item={followUpTarget} onClose={() => setFollowUpTarget(null)} onSaved={finish} />
      ) : null}
      {referTarget ? (
        <ScreeningReferralModal basePath={REVIEWS_PATH} item={referTarget} allowedTargets={["COUNSELING_CENTER"]} onClose={() => setReferTarget(null)} onCreated={finish} />
      ) : null}
    </div>
  );
}
