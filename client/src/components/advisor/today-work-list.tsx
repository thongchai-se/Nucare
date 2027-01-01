"use client";

import { useMemo, useState } from "react";
import { CalendarPlus, CheckCircle2, ClipboardCheck, ClipboardList, Phone, type LucideIcon } from "lucide-react";
import {
  ContactPhones,
  ScreeningReferralModal,
  type ScreeningReviewItem,
} from "@/components/screening-review/screening-review-queue";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { ADVISOR_REVIEWS_PATH, useAdvisorReviews } from "@/hooks/use-advisor-reviews";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { lastTalkText } from "@/lib/advisee-next-step";
import { activeTodayTab, buildAdvisorToday, isContactFirst, isOverdue, groupTodayByAction, waitingLabel, type TodayAction, type TodayPerson, type TodayTask } from "@/lib/advisor-today";
import { crisisContactText, crisisCountText, openCrisisSignal } from "@/lib/crisis-contact";
import type { ConversationOrigin } from "@/lib/conversation-matters";
import { WorkRow } from "@/components/ui/work-row";
import { WorkTabs } from "@/components/ui/work-tabs";
import { studentLine } from "@/lib/student-id";
import { stripSeedMarkers } from "@/lib/history-display";
import { incomingSourceText } from "@/lib/incoming-alerts";
import { LEARNING_ACTION_LABEL, courseTitle, learningProblem, type LearningIssue } from "@/lib/learning-issues";
import { phoneTelHref } from "@/lib/phone-display";
import { RISK_BADGE_CLASS, RISK_LABELS } from "@/lib/risk-labels";
import { formatThaiDate, formatThaiDateTime } from "@/lib/student-dashboard";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_TEXT_LINK } from "@/lib/ui-classes";
import { isCrisisSignal, type AdvisorAlertItem, type AdvisorConsultationRequestItem, type AdvisorStudent } from "./types";


type Task = TodayTask<ScreeningReviewItem, AdvisorAlertItem, AdvisorConsultationRequestItem>;
type Person = TodayPerson<ScreeningReviewItem, AdvisorAlertItem, AdvisorConsultationRequestItem>;

type TodayWorkListProps = {
  students: AdvisorStudent[];
  alerts: AdvisorAlertItem[];
  consultations: AdvisorConsultationRequestItem[];
  learningIssues: LearningIssue[];
  updatingAlertId: string | null;
  onOpenStudent: (studentId: string) => void;
  onAcknowledgeAlert: (alertId: string) => void;
  /** บันทึกผลหลังติดต่อนักศึกษาที่แชท AI แจ้งเร่งด่วน */
  onRecordContact: (studentId: string) => void;
  onRecordConversation: (student: { id: string; name: string }, origin?: ConversationOrigin) => void;
  /** เปลี่ยนเมื่อมีการบันทึกหรือส่งต่อจากฟอร์มอื่น */
  reviewsVersion: number;
  onScheduleConsultation: (requestId: string) => void;
  onOpenLearningIssue: (issueId: string) => void;
  /** ส่งต่อจากรายการนี้แล้ว */
  onReviewsChanged: () => void;
};

type Tab = TodayAction | "done";

/** การ์ดสรุปเป็นตัวเลือกกลุ่มด้วย เรียงตามลำดับที่ควรทำ */
const TABS: { id: Tab; label: string; hint: string; icon: LucideIcon; tone: string }[] = [
  { id: "contact", label: "ต้องติดต่อ", hint: "คุยกับนักศึกษาแล้วบันทึกการพูดคุย หรือวางแผนช่วยเหลือการเรียน", icon: Phone, tone: "bg-rose-600" },
  { id: "outcome", label: "รอบันทึกผล", hint: "เลยเวลานัดแล้ว บันทึกว่าได้คุยหรือนักศึกษาไม่มา", icon: ClipboardList, tone: "bg-amber-600" },
  { id: "schedule", label: "รอนัดเวลา", hint: "นักศึกษาขอคุยกับคุณ เลือกวันและสถานที่ให้", icon: CalendarPlus, tone: "bg-[#0057A8]" },
  { id: "done", label: "ติดตามแล้ว", hint: "คนที่คุณติดตามผลประเมินรอบนี้แล้ว", icon: CheckCircle2, tone: "bg-emerald-600" },
];
const VISIBLE_ROWS = 5;

/** งานที่รอที่ปรึกษา เลือกดูทีละกลุ่ม หนึ่งแถวและหนึ่งปุ่มหลักต่อนักศึกษา เรื่องอื่นของคนเดียวกันดูได้ที่หน้านักศึกษา */
export function TodayWorkList({
  students, alerts, consultations, learningIssues, updatingAlertId,
  onOpenStudent, onAcknowledgeAlert, onRecordContact, onRecordConversation, reviewsVersion, onScheduleConsultation, onOpenLearningIssue, onReviewsChanged,
}: TodayWorkListProps) {
  const nameOrYou = useNameOrYou();
  const { pushToast } = useDashboardToast();
  const { reviews, error: loadError, load } = useAdvisorReviews(reviewsVersion);
  const [referTarget, setReferTarget] = useState<ScreeningReviewItem | null>(null);
  const [picked, setPicked] = useState<Tab | null>(null);
  const [expanded, setExpanded] = useState(false);

  const { people, followedUp } = useMemo(
    () => buildAdvisorToday({ students, reviews: reviews ?? [], alerts, consultations, learningIssues, now: new Date() }),
    [students, reviews, alerts, consultations, learningIssues],
  );
  const roster = useMemo(() => new Map(students.map((student) => [student.id, student])), [students]);
  const now = new Date();

  const finishReferral = (message: string) => {
    setReferTarget(null);
    pushToast({ title: message, tone: "success" });
    void load();
    onReviewsChanged();
  };

  const isAdvisee = (person: Person) => Boolean(person.studentId && roster.has(person.studentId));

  /** เรื่องเร่งด่วนจากแชทที่ยังไม่มีใครบันทึกผล */
  const crisisOf = (task: Task) => {
    const student = task.kind === "alert" && isCrisisSignal(task.alert) ? roster.get(task.alert.studentId ?? "") : undefined;
    const signal = openCrisisSignal(student?.wellnessSignals);
    return student && signal ? { student, signal } : null;
  };

  const describeTask = (person: Person, task: Task): { text: string; meta: string } => {
    if (task.kind === "review") {
      return {
        text: `ผลประเมิน${RISK_LABELS[task.review.riskLevel]}`,
        meta: task.review.followUp === "ACKNOWLEDGED" ? "รับเรื่องแล้ว รอติดตาม" : "ยังไม่ได้ติดตาม",
      };
    }
    if (task.kind === "alert") {
      const crisis = crisisOf(task);
      if (crisis) {
        const { signal, student: { crisisContact } } = crisis;
        return {
          text: stripSeedMarkers(task.alert.message) || task.alert.message,
          meta: [
            crisisCountText(signal, formatThaiDateTime),
            crisisContact?.outcome === "UNREACHABLE" ? crisisContactText(crisisContact, formatThaiDateTime, nameOrYou) : "",
          ].filter(Boolean).join(" · "),
        };
      }
      return {
        text: stripSeedMarkers(task.alert.message) || task.alert.message,
        meta: incomingSourceText(task.source, nameOrYou(task.alert.reporterName)),
      };
    }
    if (task.kind === "handover") return { text: "ผู้เชี่ยวชาญจบการดูแลแล้ว รอคุณติดตามต่อ", meta: task.message ? `ฝากไว้ว่า ${task.message}` : "" };
    if (task.kind === "followUp") return { text: "ถึงวันติดตามที่ตั้งไว้", meta: lastTalkText(roster.get(person.studentId ?? "") ?? {}) };
    if (task.kind === "learning") {
      return { text: `${learningProblem(task.issue)} · ${courseTitle(task.issue)}`, meta: task.next.text };
    }
    const { topic, preferredChannelLabel, status } = task.consultation;
    return {
      text: stripSeedMarkers(topic) || "ขอคำปรึกษา",
      meta: status === "ACCEPTED" ? `${preferredChannelLabel} · รับเรื่องแล้ว` : preferredChannelLabel,
    };
  };

  const renderAction = (person: Person, action: TodayAction, main: Task) => {
    if (action === "schedule") {
      return <button type="button" onClick={() => onScheduleConsultation(main.id)} className={`${UI_ACTION_PRIMARY_COMPACT}`}>นัดเวลา</button>;
    }
    if (main.kind === "learning") {
      return <button type="button" onClick={() => onOpenLearningIssue(main.id)} className={`${UI_ACTION_PRIMARY_COMPACT}`}>{LEARNING_ACTION_LABEL[main.next.state]}</button>;
    }
    // ไม่ใช่นักศึกษาในที่ปรึกษา ต้องรับเรื่องก่อนจึงปิดได้
    if (main.kind === "alert" && !isAdvisee(person) && main.alert.status === "OPEN") {
      return <button type="button" disabled={updatingAlertId === main.id} onClick={() => onAcknowledgeAlert(main.id)} className={`${UI_ACTION_PRIMARY_COMPACT}`}>รับเรื่อง</button>;
    }
    const crisis = crisisOf(main);
    if (crisis) {
      return <button type="button" onClick={() => onRecordContact(crisis.student.id)} className={`${UI_ACTION_PRIMARY_COMPACT}`}>บันทึกผลการติดต่อ</button>;
    }
    return (
      <button
        type="button"
        className={`${UI_ACTION_PRIMARY_COMPACT}`}
        onClick={() => onRecordConversation(
          { id: person.studentId ?? "", name: person.name },
          main.kind === "review" || main.kind === "followUp" || main.kind === "handover" ? undefined : { kind: main.kind, id: main.id },
        )}
      >
        {action === "outcome" ? "บันทึกผล" : "บันทึกการพูดคุย"}
      </button>
    );
  };

  const renderWaiting = (task: Task) => isOverdue(task, now)
    ? <span className="font-semibold text-red-700">ค้าง {waitingLabel(task.at, now)}</span>
    : waitingLabel(task.at, now);

  const renderPerson = (action: TodayAction, { person, main, others }: { person: Person; main: Task; others: Task[] }) => {
    const { text, meta } = describeTask(person, main);
    const advisee = isAdvisee(person);
    const name = stripSeedMarkers(person.name) || person.name;
    const lateOther = others.find((task) => isOverdue(task, now));
    const review = main.kind === "review" ? main.review : null;
    const phones = main.kind === "review" ? main.review : main.kind === "followUp" || main.kind === "handover" ? roster.get(person.studentId ?? "") : null;
    const more = `และอีก ${others.length.toLocaleString("th-TH")} เรื่อง`;
    const openStudent = advisee ? () => onOpenStudent(person.studentId!) : undefined;
    return (
      <WorkRow
        key={person.key} name={name} onOpen={openStudent} code={studentLine(person.code, person.year)}
        badges={person.urgent ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ติดต่อโดยเร็ว</span> : null}
        text={text}
        meta={<>
          {meta ? `${meta} · ` : ""}{renderWaiting(main)}
          {others.length ? <> · {openStudent
            ? <button type="button" onClick={openStudent} className="min-h-6 font-semibold text-[#0057A8] hover:underline">{more}</button>
            : more}{lateOther ? <> {renderWaiting(lateOther)}</> : null}</> : null}
        </>}
        actions={<>
          {review ? <button type="button" onClick={() => setReferTarget(review)} className={UI_ACTION_SECONDARY_COMPACT}>ส่งต่อ</button> : null}
          {renderAction(person, action, main)}
        </>}
      >
        {phones && (phoneTelHref(phones.phone) || phoneTelHref(phones.guardianPhone)) ? <ContactPhones item={phones} /> : null}
      </WorkRow>
    );
  };

  const groups = groupTodayByAction(people);
  const countOf = (id: Tab) => (id === "done" ? followedUp : groups[id]).length;
  const active = activeTodayTab(picked, { contact: countOf("contact"), outcome: countOf("outcome"), schedule: countOf("schedule"), done: countOf("done") });
  const activeTab = TABS.find(({ id }) => id === active);
  const rows = active && active !== "done" ? groups[active] : [];
  // คนที่เร่งด่วนหรือเสี่ยงสูงต้องเห็นครบเสมอ
  const limit = expanded ? rows.length : Math.max(VISIBLE_ROWS, rows.filter(({ person }) => isContactFirst(person)).length);

  if (reviews === null && !loadError) {
    return <DashboardPanel title="สิ่งที่ต้องทำ" flush><InlineLoader variant="table" flush label="กำลังโหลดสิ่งที่ต้องทำ" /></DashboardPanel>;
  }

  return (
    <div className="space-y-4">
      {loadError ? (
        <div className="space-y-3">
          <InlineAlert>{loadError} รายการด้านล่างยังไม่รวมผลประเมิน</InlineAlert>
          <button type="button" onClick={() => void load()} className={UI_ACTION_SECONDARY_COMPACT}>ลองใหม่</button>
        </div>
      ) : null}

      <WorkTabs
        tabs={TABS.map((tab) => ({ ...tab, count: countOf(tab.id) }))} active={active} unit="คน" label="งานของคุณ" idPrefix="today"
        onSelect={(id) => { setPicked(id); setExpanded(false); }}
      />

      {activeTab ? (
        <div role="tabpanel" id="today-panel" aria-labelledby={`today-tab-${activeTab.id}`}>
          <DashboardPanel title={activeTab.label} description={activeTab.hint} flush>
            {activeTab.id === "done" ? (
              <ul className="divide-y divide-slate-100">
                {followedUp.map((item) => (
                  <WorkRow
                    key={item.responseId} name={item.studentName} onOpen={() => onOpenStudent(item.studentUserId)} code={studentLine(item.studentCode, item.year)}
                    badges={<span className={`${STATUS_BADGE_COMPACT} ${RISK_BADGE_CLASS[item.riskLevel]}`}>{RISK_LABELS[item.riskLevel]}</span>}
                    meta={roster.get(item.studentUserId)?.nextFollowUpDueAt
                      ? `ติดตามครั้งถัดไป ${formatThaiDate(roster.get(item.studentUserId)!.nextFollowUpDueAt!)}` : lastTalkText(roster.get(item.studentUserId) ?? {})}
                    actions={<button type="button" onClick={() => onOpenStudent(item.studentUserId)} className={UI_ACTION_SECONDARY_COMPACT}>ดูบันทึก</button>}
                  />
                ))}
              </ul>
            ) : (
              <>
                <ul className="divide-y divide-slate-100">{rows.slice(0, limit).map((row) => renderPerson(activeTab.id as TodayAction, row))}</ul>
                {rows.length > limit ? (
                  <button type="button" onClick={() => setExpanded(true)} className={`${UI_TEXT_LINK} min-h-12 w-full border-t border-slate-100`}>
                    ดูอีก {(rows.length - limit).toLocaleString("th-TH")} คน
                  </button>
                ) : null}
              </>
            )}
          </DashboardPanel>
        </div>
      ) : !loadError ? (
        <DashboardPanel>
          <EmptyState icon={ClipboardCheck} title="ไม่มีงานค้าง" description="เมื่อมีผลประเมิน เรื่องที่แจ้ง หรือคำขอปรึกษาใหม่ จะแสดงที่นี่" />
        </DashboardPanel>
      ) : null}

      {referTarget ? (
        <ScreeningReferralModal
          basePath={ADVISOR_REVIEWS_PATH} item={referTarget} allowedTargets={["COUNSELING_CENTER", "STUDENT_DEVELOPMENT"]}
          onClose={() => setReferTarget(null)} onCreated={finishReferral}
        />
      ) : null}
    </div>
  );
}
