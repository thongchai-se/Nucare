"use client";

import { useMemo, useState } from "react";
import { CalendarClock, ClipboardCheck, HeartHandshake, Inbox, Phone, type LucideIcon } from "lucide-react";
import { CaseIntakeDialog } from "@/components/case-intake-dialog";
import { CareStatusBadge, FollowUpDueText } from "@/components/care-status-badge";
import { CrisisContactDialog } from "@/components/crisis-contact-dialog";
import { ScreeningFollowUpDialog } from "@/components/screening-review/screening-follow-up-dialog";
import { ContactPhones, ScreeningReferralModal, type ScreeningReviewItem } from "@/components/screening-review/screening-review-queue";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineAlert } from "@/components/ui/inline-alert";
import { WorkRow } from "@/components/ui/work-row";
import { WorkTabs } from "@/components/ui/work-tabs";
import { InlineLoader } from "@/components/ui/page-loader";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { waitingLabel } from "@/lib/advisor-today";
import { caseCareStatus } from "@/lib/care-level";
import { buildDevelopmentToday, developmentRows, isLate, type DevelopmentAction, type DevelopmentTask } from "@/lib/development-today";
import { crisisContactText, crisisCountText, urgentProgress, type CrisisSignal } from "@/lib/crisis-contact";
import { sanitizeDisplayNote } from "@/lib/display-note";
import { contactReason, followUpLabel } from "@/lib/screening-follow-up";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { studentLine } from "@/lib/student-id";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_TEXT_LINK } from "@/lib/ui-classes";
import type { WelfareTask } from "./types";

const REVIEWS_PATH = "/api/student-development/screening-reviews";
const VISIBLE_ROWS = 8;

type Task = DevelopmentTask<ScreeningReviewItem, WelfareTask, CrisisSignal>;
const formatWhen = (value: string) => new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
type Group = DevelopmentAction | "upcoming";

/** สีและไอคอนของการ์ดใช้ซ้ำในแถว ให้รู้ว่าแถวนี้เป็นงานกลุ่มไหน */
const GROUPS: { id: Group; label: string; hint: string; icon: LucideIcon; tone: string }[] = [
  { id: "contact", label: "ต้องติดต่อ", hint: "ติดต่อนักศึกษาแล้วบันทึกการติดต่อ", icon: Phone, tone: "bg-rose-600" },
  { id: "accept", label: "รอรับเคส", hint: "อ่านเรื่องได้เลย เบอร์ติดต่อจะแสดงหลังรับเคส", icon: Inbox, tone: "bg-[#0057A8]" },
  { id: "followUp", label: "ถึงรอบติดตาม", hint: "เคสของคุณที่ครบกำหนด หรือยังไม่ได้ตั้งรอบติดตาม", icon: CalendarClock, tone: "bg-amber-600" },
  { id: "upcoming", label: "ยังไม่ถึงรอบ", hint: "เคสที่คุณดูแลอยู่ วันนี้ยังไม่ต้องทำอะไร", icon: HeartHandshake, tone: "bg-emerald-600" },
];
const groupOf = (id: Group) => GROUPS.find((group) => group.id === id)!;

const isUrgent = (task: Task) => (task.action === "contact" ? !task.review || task.review.urgent : task.action === "accept" && Boolean(task.case.isUrgent));

function Waiting({ prefix, at, now }: { prefix: string; at: string; now: Date }) {
  return <span className={isLate(at, now) ? "font-semibold text-red-700" : undefined}>{prefix}{waitingLabel(at, now)}</span>;
}

function TaskDetail({ task, now }: { task: Task; now: Date }) {
  const nameOrYou = useNameOrYou();
  if (task.action === "contact" && task.signal) {
    const { signal } = task;
    return (
      <>
        <p className="mt-0.5 text-sm text-slate-800">แชท AI พบข้อความที่อาจหมายถึงการทำร้ายตนเอง</p>
        <p className="mt-1 text-xs text-slate-600">{[
          crisisCountText(signal, formatWhen),
          signal.contact?.outcome === "UNREACHABLE" ? crisisContactText(signal.contact, formatWhen, nameOrYou) : "",
          ...urgentProgress(signal, nameOrYou),
        ].filter(Boolean).join(" · ")}</p>
        <ContactPhones item={signal.student} />
      </>
    );
  }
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
        <p className="mt-0.5 text-sm text-slate-800 [overflow-wrap:anywhere]">ส่งต่อโดย {nameOrYou(task.case.owner)}</p>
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
  signals: CrisisSignal[];
  currentUserId: string;
  onReviewsChanged: () => void;
  /** บันทึกผลเรื่องจากแชท AI หรือเปิดเคสแล้ว */
  onSignalsChanged: () => void;
  onOpenCase: (caseId: string) => void;
  onOpenTeamCases: () => void;
};

/** งานที่รอเจ้าหน้าที่คนนี้ รวมทุกเรื่องไว้รายการเดียว หนึ่งแถวและหนึ่งปุ่มหลักต่อนักศึกษา การ์ดด้านบนใช้กรอง */
export function MyWorkList({ reviews, reviewsFailed, cases, signals, currentUserId, onReviewsChanged, onSignalsChanged, onOpenCase, onOpenTeamCases }: MyWorkListProps) {
  const { pushToast } = useDashboardToast();
  const [picked, setPicked] = useState<Group | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [followUpTarget, setFollowUpTarget] = useState<ScreeningReviewItem | null>(null);
  const [referTarget, setReferTarget] = useState<ScreeningReviewItem | null>(null);
  const [crisisTarget, setCrisisTarget] = useState<CrisisSignal | null>(null);
  const [intakeTarget, setIntakeTarget] = useState<CrisisSignal | null>(null);
  const now = new Date();
  const { people, upcoming } = useMemo(
    () => buildDevelopmentToday({ reviews: reviews ?? [], cases, signals, currentUserId, now: new Date() }),
    [reviews, cases, signals, currentUserId],
  );

  if (reviews === null && !reviewsFailed) {
    return <DashboardPanel title="สิ่งที่ต้องทำ" flush><InlineLoader variant="table" flush label="กำลังโหลดสิ่งที่ต้องทำ" /></DashboardPanel>;
  }

  const countOf = (id: Group) => (id === "upcoming" ? upcoming.length : developmentRows(people, id).length);
  // เปิดกลุ่มที่ควรทำก่อนให้เอง ทำกลุ่มที่เลือกหมดแล้วเลื่อนไปกลุ่มถัดไปที่ยังมีงาน
  const active = picked && countOf(picked) ? picked : GROUPS.find(({ id }) => countOf(id))?.id ?? null;
  const rows = active === "upcoming" ? [] : developmentRows(people, active);
  // งานด่วนและคนที่ต้องติดต่อเห็นครบเสมอ
  const limit = expanded ? rows.length : Math.max(VISIBLE_ROWS, rows.filter(({ main }) => main.rank <= 1).length);
  const pick = (next: Group) => { setPicked(next); setExpanded(false); };
  const finish = (message: string) => {
    setFollowUpTarget(null);
    setReferTarget(null);
    pushToast({ title: message, tone: "success" });
    onReviewsChanged();
  };

  const finishCrisis = (title: string, tone: "success" | "warning") => {
    setCrisisTarget(null);
    setIntakeTarget(null);
    pushToast({ title, tone });
    onSignalsChanged();
  };

  return (
    <div className="space-y-4">
      {reviewsFailed ? (
        <div className="space-y-3">
          <InlineAlert>โหลดรายชื่อที่ต้องติดต่อไม่สำเร็จ รายการด้านล่างอาจไม่ครบ</InlineAlert>
          <button type="button" onClick={onReviewsChanged} className={UI_ACTION_SECONDARY_COMPACT}>ลองใหม่</button>
        </div>
      ) : null}

      <WorkTabs
        tabs={GROUPS.map((group) => ({ ...group, count: countOf(group.id) }))} active={active} unit="คน" label="งานของคุณ" idPrefix="sd" onSelect={pick}
      />

      {active === null ? (
        reviewsFailed ? null : (
          <DashboardPanel>
            <EmptyState icon={ClipboardCheck} title="ไม่มีงานค้าง" description="ผลที่ต้องติดต่อ เคสใหม่ และเคสที่ถึงรอบติดตามจะแสดงที่นี่" />
          </DashboardPanel>
        )
      ) : (
        <div role="tabpanel" id="sd-panel" aria-labelledby={`sd-tab-${active}`}>
          <DashboardPanel
            flush
            title={groupOf(active).label}
            description={groupOf(active).hint}
          >
            {active === "upcoming" ? (
              <>
                <ul className="divide-y divide-slate-100">
                  {upcoming.map((item) => (
                    <WorkRow
                      key={item.id} name={item.studentName} onOpen={() => onOpenCase(item.id)} code={studentLine(item.studentCode)}
                      meta={<span className="flex flex-wrap items-center gap-2">
                        <CareStatusBadge status={caseCareStatus(item.referralStatus, item.careLevel)} />
                        {item.followUpDueAt ? <FollowUpDueText dueAt={item.followUpDueAt} /> : "ดูแลตามปกติ"}
                      </span>}
                      actions={<button type="button" aria-label={`ดูเคส ${item.studentName}`} onClick={() => onOpenCase(item.id)} className={UI_ACTION_SECONDARY_COMPACT}>ดูเคส</button>}
                    />
                  ))}
                </ul>
                <button type="button" onClick={onOpenTeamCases} className={`${UI_TEXT_LINK} min-h-12 w-full border-t border-slate-100`}>ดูเคสของทั้งทีม</button>
              </>
            ) : (
              <>
                <ul className="divide-y divide-slate-100">
                  {rows.slice(0, limit).map(({ person, main, others }) => (
                    <WorkRow
                      key={person.studentId} name={person.name} code={studentLine(person.code, person.year)}
                      badges={isUrgent(main) ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span> : null}
                      actions={
                        main.action === "contact" && main.signal ? (
                          <button type="button" aria-label={`บันทึกผลการติดต่อ ${person.name}`} onClick={() => setCrisisTarget(main.signal)} className={UI_ACTION_PRIMARY_COMPACT}>บันทึกผลการติดต่อ</button>
                        ) : main.action === "contact" ? (
                          <>
                            <button type="button" aria-label={`ส่งต่อ ${person.name}`} onClick={() => setReferTarget(main.review)} className={`${UI_ACTION_SECONDARY_COMPACT}`}>ส่งต่อ</button>
                            <button type="button" aria-label={`บันทึกการติดต่อ ${person.name}`} onClick={() => setFollowUpTarget(main.review)} className={`${UI_ACTION_PRIMARY_COMPACT}`}>บันทึกการติดต่อ</button>
                          </>
                        ) : (
                          <button type="button" aria-label={`${main.action === "accept" ? "ดูและรับเคส" : "ติดตามเคส"} ${person.name}`} onClick={() => onOpenCase(main.case.id)} className={`${UI_ACTION_PRIMARY_COMPACT}`}>
                            {main.action === "accept" ? "ดูและรับเคส" : "ติดตามเคส"}
                          </button>
                        )
                      }
                    >
                      <TaskDetail task={main} now={now} />
                      {others.length ? (
                        <p className="mt-1 text-xs text-slate-600">
                          และอีก {others.length.toLocaleString("th-TH")} เรื่อง: {[...new Set(others.map(({ action }) => groupOf(action).label))].join(", ")}
                        </p>
                      ) : null}
                    </WorkRow>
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
        </div>
      )}

      {crisisTarget ? (
        <CrisisContactDialog
          studentId={crisisTarget.student.id}
          studentName={crisisTarget.student.name}
          detail={crisisCountText(crisisTarget, formatWhen)}
          lastDetectedAt={crisisTarget.lastDetectedAt}
          escalate={crisisTarget.hasOpenCase ? undefined : {
            label: "เปิดเคส", hint: "ดูแลเองหรือส่งให้ทีมสุขภาพจิต",
            onSelect: () => { setIntakeTarget(crisisTarget); setCrisisTarget(null); },
          }}
          onClose={() => setCrisisTarget(null)}
          onSaved={(message) => finishCrisis(message, "success")}
          onStale={(message) => finishCrisis(message, "warning")}
        />
      ) : null}
      {intakeTarget ? (
        <CaseIntakeDialog
          source={{ kind: "staff", studentId: intakeTarget.student.id, origin: "AI_CHAT" }}
          studentName={intakeTarget.student.name}
          onClose={() => setIntakeTarget(null)}
          onCreated={() => finishCrisis("เปิดเคสแล้ว", "success")}
        />
      ) : null}
      {followUpTarget ? (
        <ScreeningFollowUpDialog title="บันทึกการติดต่อ" basePath={REVIEWS_PATH} item={followUpTarget} onClose={() => setFollowUpTarget(null)} onSaved={finish} />
      ) : null}
      {referTarget ? (
        <ScreeningReferralModal basePath={REVIEWS_PATH} item={referTarget} allowedTargets={["COUNSELING_CENTER"]} onClose={() => setReferTarget(null)} onCreated={finish} />
      ) : null}
    </div>
  );
}
