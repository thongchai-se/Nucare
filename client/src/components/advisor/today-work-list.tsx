"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { activeTodayTab, buildAdvisorToday, isContactFirst, isOverdue, nextStep, waitingLabel, type TodayAction, type TodayPerson, type TodayTask } from "@/lib/advisor-today";
import { getApiErrorMessage } from "@/lib/api-error";
import { crisisContactText, crisisCountText, openCrisisSignal } from "@/lib/crisis-contact";
import api from "@/lib/axios";
import type { ConversationOrigin } from "@/lib/conversation-matters";
import { stripSeedMarkers } from "@/lib/history-display";
import { incomingSourceText } from "@/lib/incoming-alerts";
import { LEARNING_ACTION_LABEL, courseTitle, learningProblem, type LearningIssue } from "@/lib/learning-issues";
import { getNameInitials } from "@/lib/name-prefix";
import { phoneTelHref } from "@/lib/phone-display";
import { RISK_BADGE_CLASS, RISK_LABELS } from "@/lib/risk-labels";
import { formatThaiDateTime } from "@/lib/student-dashboard";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_TEXT_LINK } from "@/lib/ui-classes";
import { isCrisisSignal, type AdvisorAlertItem, type AdvisorConsultationRequestItem, type AdvisorStudent } from "./types";

const REVIEWS_PATH = "/api/advisor/screening-reviews";

type Task = TodayTask<ScreeningReviewItem, AdvisorAlertItem, AdvisorConsultationRequestItem>;
type Person = TodayPerson<ScreeningReviewItem, AdvisorAlertItem, AdvisorConsultationRequestItem>;

function Initials({ name }: { name: string }) {
  return (
    <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#278ACA]/15 text-sm font-semibold text-[#0057A8]">
      {getNameInitials(name)}
    </span>
  );
}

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
  { id: "outcome", label: "รอบันทึก", hint: "ถึงเวลานัดไปแล้ว ยังไม่ได้บันทึกว่าคุยอะไร", icon: ClipboardList, tone: "bg-amber-600" },
  { id: "schedule", label: "รอนัดเวลา", hint: "นักศึกษาขอคุยกับคุณ เลือกวันและสถานที่ให้", icon: CalendarPlus, tone: "bg-[#0057A8]" },
  { id: "done", label: "ติดตามแล้ว", hint: "คนที่คุณติดตามผลประเมินรอบนี้แล้ว", icon: CheckCircle2, tone: "bg-emerald-600" },
];
const VISIBLE_ROWS = 5;

/** งานที่รอที่ปรึกษา เลือกดูทีละกลุ่ม หนึ่งแถวและหนึ่งปุ่มหลักต่อนักศึกษา เรื่องอื่นของคนเดียวกันดูได้ที่หน้านักศึกษา */
export function TodayWorkList({
  students, alerts, consultations, learningIssues, updatingAlertId,
  onOpenStudent, onAcknowledgeAlert, onRecordContact, onRecordConversation, reviewsVersion, onScheduleConsultation, onOpenLearningIssue, onReviewsChanged,
}: TodayWorkListProps) {
  const { pushToast } = useDashboardToast();
  const [reviews, setReviews] = useState<ScreeningReviewItem[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [referTarget, setReferTarget] = useState<ScreeningReviewItem | null>(null);
  const [picked, setPicked] = useState<Tab | null>(null);
  const [expanded, setExpanded] = useState(false);
  const latestRequest = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    latestRequest.current?.abort();
    const request = new AbortController();
    latestRequest.current = request;
    setLoadError("");
    try {
      const { data } = await api.get<{ items: ScreeningReviewItem[] }>(REVIEWS_PATH, { params: { status: "OPEN" }, signal: request.signal });
      if (!request.signal.aborted) setReviews(data.items);
    } catch (error) {
      if (!request.signal.aborted) setLoadError(getApiErrorMessage(error, "โหลดผลประเมินไม่สำเร็จ"));
    }
  }, []);

  useEffect(() => {
    void load();
    return () => latestRequest.current?.abort();
  }, [load, reviewsVersion]);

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

  const describeTask = (task: Task): { text: string; meta: string } => {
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
            crisisContact?.outcome === "UNREACHABLE" ? crisisContactText(crisisContact, formatThaiDateTime) : "",
          ].filter(Boolean).join(" · "),
        };
      }
      return {
        text: stripSeedMarkers(task.alert.message) || task.alert.message,
        meta: incomingSourceText(task.source, task.alert.reporterName),
      };
    }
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
    const base = "min-h-11 flex-1 justify-center sm:min-h-10 sm:w-36 sm:flex-none";
    if (action === "schedule") {
      return <button type="button" onClick={() => onScheduleConsultation(main.id)} className={`${UI_ACTION_PRIMARY_COMPACT} ${base}`}>นัดเวลา</button>;
    }
    if (main.kind === "learning") {
      return <button type="button" onClick={() => onOpenLearningIssue(main.id)} className={`${UI_ACTION_PRIMARY_COMPACT} ${base}`}>{LEARNING_ACTION_LABEL[main.next.state]}</button>;
    }
    // ไม่ใช่นักศึกษาในที่ปรึกษา ต้องรับเรื่องก่อนจึงปิดได้
    if (main.kind === "alert" && !isAdvisee(person) && main.alert.status === "OPEN") {
      return <button type="button" disabled={updatingAlertId === main.id} onClick={() => onAcknowledgeAlert(main.id)} className={`${UI_ACTION_PRIMARY_COMPACT} ${base}`}>รับเรื่อง</button>;
    }
    const crisis = crisisOf(main);
    if (crisis) {
      return <button type="button" onClick={() => onRecordContact(crisis.student.id)} className={`${UI_ACTION_PRIMARY_COMPACT} ${base}`}>บันทึกผลการติดต่อ</button>;
    }
    return (
      <button
        type="button"
        className={`${UI_ACTION_PRIMARY_COMPACT} ${base}`}
        onClick={() => onRecordConversation(
          { id: person.studentId ?? "", name: person.name },
          main.kind === "review" ? undefined : { kind: main.kind, id: main.id },
        )}
      >
        บันทึกการพูดคุย
      </button>
    );
  };

  const renderWaiting = (task: Task) => isOverdue(task, now)
    ? <span className="font-semibold text-red-700">ค้าง {waitingLabel(task.at, now)}</span>
    : waitingLabel(task.at, now);

  const renderPerson = (person: Person) => {
    const { action, main, others } = nextStep(person);
    const { text, meta } = describeTask(main);
    const advisee = isAdvisee(person);
    const name = stripSeedMarkers(person.name) || person.name;
    const lateOther = others.find((task) => isOverdue(task, now));
    const review = main.kind === "review" ? main.review : null;
    const more = `และอีก ${others.length.toLocaleString("th-TH")} เรื่อง`;
    return (
      <li key={person.key} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-6">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <Initials name={name} />
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {advisee ? (
                <button type="button" onClick={() => onOpenStudent(person.studentId!)} className="text-left text-base font-semibold text-slate-900 [overflow-wrap:anywhere] hover:underline">{name}</button>
              ) : <span className="text-base font-semibold text-slate-900 [overflow-wrap:anywhere]">{name}</span>}
              {person.urgent ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ติดต่อโดยเร็ว</span> : null}
            </p>
            <p className="mt-0.5 line-clamp-2 text-sm text-slate-800 [overflow-wrap:anywhere]">{text}</p>
            <p className="mt-1 text-xs text-slate-600">{meta ? `${meta} · ` : ""}{renderWaiting(main)}</p>
            {others.length ? (
              <p className="mt-1 text-xs text-slate-600">
                {advisee ? (
                  <button type="button" onClick={() => onOpenStudent(person.studentId!)} className="min-h-6 font-semibold text-[#0057A8] hover:underline">{more}</button>
                ) : more}
                {lateOther ? <> · {renderWaiting(lateOther)}</> : null}
              </p>
            ) : null}
            {review && (phoneTelHref(review.phone) || phoneTelHref(review.guardianPhone)) ? <ContactPhones item={review} /> : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:flex-row-reverse">
          {renderAction(person, action, main)}
          {review ? <button type="button" onClick={() => setReferTarget(review)} className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11 sm:min-h-10`}>ส่งต่อ</button> : null}
        </div>
      </li>
    );
  };

  const groups = {
    contact: people.filter((person) => nextStep(person).action === "contact"),
    outcome: people.filter((person) => nextStep(person).action === "outcome"),
    schedule: people.filter((person) => nextStep(person).action === "schedule"),
  };
  const countOf = (id: Tab) => (id === "done" ? followedUp : groups[id]).length;
  const active = activeTodayTab(picked, { contact: countOf("contact"), outcome: countOf("outcome"), schedule: countOf("schedule"), done: countOf("done") });
  const activeTab = TABS.find(({ id }) => id === active);
  const rows = active && active !== "done" ? groups[active] : [];
  // คนที่เร่งด่วนหรือเสี่ยงสูงต้องเห็นครบเสมอ
  const limit = expanded ? rows.length : Math.max(VISIBLE_ROWS, rows.filter(isContactFirst).length);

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

      <div role="tablist" aria-label="งานของคุณ" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {TABS.map(({ id, label, icon: Icon, tone }) => {
          const count = countOf(id);
          const selected = id === active;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`today-tab-${id}`}
              aria-selected={selected}
              aria-controls="today-panel"
              disabled={!count}
              onClick={() => { setPicked(id); setExpanded(false); }}
              className={`flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40 sm:p-4 ${
                selected ? "border-[#0057A8] bg-[#0057A8]/5" : count ? "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50" : "border-slate-200 bg-white"
              }`}
            >
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${count ? tone : "bg-slate-400"}`}>
                <Icon className="h-[18px] w-[18px]" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className={`block text-2xl font-semibold leading-none tabular-nums ${count ? "text-slate-950" : "text-slate-600"}`}>{count.toLocaleString("th-TH")} <span className="text-sm font-medium text-slate-600">คน</span></span>
                <span className={`mt-1 block text-xs font-medium sm:text-sm ${selected ? "text-[#0057A8]" : "text-slate-600"}`}>{label}</span>
              </span>
            </button>
          );
        })}
      </div>

      {activeTab ? (
        <div role="tabpanel" id="today-panel" aria-labelledby={`today-tab-${activeTab.id}`}>
          <DashboardPanel title={activeTab.label} description={activeTab.hint} flush>
            {activeTab.id === "done" ? (
              <ul className="divide-y divide-slate-100">
                {followedUp.map((item) => (
                  <li key={item.responseId} className="flex items-center gap-3.5 px-5 py-4 sm:px-6">
                    <Initials name={item.studentName} />
                    <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold text-slate-900">
                      {item.studentName}
                      <span className={`${STATUS_BADGE_COMPACT} ${RISK_BADGE_CLASS[item.riskLevel]}`}>{RISK_LABELS[item.riskLevel]}</span>
                    </p>
                    <button type="button" onClick={() => onOpenStudent(item.studentUserId)} className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11 shrink-0 sm:min-h-10`}>ดูบันทึก</button>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <ul className="divide-y divide-slate-100">{rows.slice(0, limit).map(renderPerson)}</ul>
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
          basePath={REVIEWS_PATH} item={referTarget} allowedTargets={["COUNSELING_CENTER", "STUDENT_DEVELOPMENT"]}
          onClose={() => setReferTarget(null)} onCreated={finishReferral}
        />
      ) : null}
    </div>
  );
}
