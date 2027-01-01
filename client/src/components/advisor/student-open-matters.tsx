import { BookOpen, MessageCircle, Send } from "lucide-react";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { waitingLabel } from "@/lib/advisor-today";
import { incomingSource, incomingSourceText } from "@/lib/incoming-alerts";
import { stripSeedMarkers } from "@/lib/history-display";
import { courseTitle, learningNow, learningProblem, type LearningIssue } from "@/lib/learning-issues";
import { REFERRAL_TARGET_LABEL } from "@/lib/referral-labels";
import { UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";
import { SOURCE_ICON } from "./incoming-source-icon";
import { referralStatusLabel } from "./referral-active";
import type {
  AdvisorAlertItem, AdvisorConsultationRequestItem, AdvisorReferralItem, AdvisorStudent, ReferralStatus,
} from "./types";

type StudentOpenMattersProps = {
  /** เรื่องที่แจ้งเข้ามาของนักศึกษาคนนี้ที่ยังไม่ปิด */
  alerts: AdvisorAlertItem[];
  consultations: AdvisorConsultationRequestItem[];
  /** ปัญหาการเรียนหรือการฝึกที่ยังไม่จบ */
  learningIssues: LearningIssue[];
  referral: AdvisorReferralItem | null;
  otherReferrals: NonNullable<AdvisorStudent["otherActiveReferrals"]>;
  referralStatusMap: Record<ReferralStatus, { label: string }>;
  updatingAlertId: string | null;
  formatThaiDateTime: (value: string | null) => string;
  onAcknowledgeAlert: (alertId: string) => void;
  onOpenConsultation: (request: AdvisorConsultationRequestItem) => void;
  onOpenReferrals: () => void;
  onOpenLearningIssue: (issueId: string) => void;
};

const CONSULTATION_STEP: Record<string, { text: string; action?: string }> = {
  PENDING: { text: "คำขอปรึกษา รอนัดเวลา", action: "ดูคำขอ" },
  ACCEPTED: { text: "รับเรื่องแล้ว รอนัดเวลา", action: "ไปนัดเวลา" },
  SCHEDULED: { text: "นัดหมายแล้ว", action: "ดูนัด" },
  AWAITING_OUTCOME: { text: "นัดผ่านไปแล้ว รอบันทึก" },
};

/** ทุกเรื่องที่ยังไม่จบของนักศึกษาคนเดียว เห็นเนื้อหาและทำต่อได้จากหน้านี้ */
export function StudentOpenMatters({
  alerts, consultations, learningIssues, referral, otherReferrals, referralStatusMap, updatingAlertId, formatThaiDateTime,
  onAcknowledgeAlert, onOpenConsultation, onOpenReferrals, onOpenLearningIssue,
}: StudentOpenMattersProps) {
  const nameOrYou = useNameOrYou();
  const now = new Date();
  const actionClass = `${UI_ACTION_SECONDARY_COMPACT} sm:min-h-9`;
  const rows = [
    ...alerts.map((alert) => {
      const source = incomingSource(alert) ?? "teacher";
      return {
        key: alert.id, icon: SOURCE_ICON[source],
        text: stripSeedMarkers(alert.message) || alert.message,
        meta: `${incomingSourceText(source, nameOrYou(alert.reporterName))} · ${alert.status === "OPEN" ? "รอรับเรื่อง" : "รับเรื่องแล้ว"} · ${waitingLabel(alert.createdAt, now)}`,
        action: alert.status === "OPEN" ? (
          <button type="button" disabled={updatingAlertId === alert.id} onClick={() => onAcknowledgeAlert(alert.id)} className={actionClass}>รับเรื่อง</button>
        ) : null,
      };
    }),
    ...consultations.map((request) => {
      const { text, action } = CONSULTATION_STEP[request.status] ?? { text: "คำขอปรึกษา" };
      return {
        key: request.id, icon: MessageCircle,
        text: stripSeedMarkers(request.topic) || "คำขอปรึกษา",
        meta: request.scheduledAt ? `${text} · ${formatThaiDateTime(request.scheduledAt)}` : `${text} · ${waitingLabel(request.createdAt, now)}`,
        action: action ? <button type="button" onClick={() => onOpenConsultation(request)} className={actionClass}>{action}</button> : null,
      };
    }),
    ...learningIssues.map((issue) => ({
      key: issue.id, icon: BookOpen,
      text: `${learningProblem(issue)} · ${courseTitle(issue)}`,
      meta: `${learningNow(issue, now)} · ${waitingLabel(issue.createdAt, now)}`,
      action: <button type="button" onClick={() => onOpenLearningIssue(issue.id)} className={actionClass}>ดูแผน</button>,
    })),
    ...(referral ? [{
      key: referral.id, icon: Send,
      text: `ส่งต่อ${REFERRAL_TARGET_LABEL[referral.target]}`,
      meta: `${referralStatusLabel(referral, referralStatusMap)} · ${waitingLabel(referral.createdAt, now)}`,
      action: <button type="button" onClick={onOpenReferrals} className={actionClass}>ดูการส่งต่อ</button>,
    }] : []),
    ...otherReferrals.map((item) => ({
      key: item.id, icon: Send,
      text: `${item.senderName === null ? "นักศึกษาขอนัด" : "ส่งต่อ"}${REFERRAL_TARGET_LABEL[item.target]}`,
      meta: [referralStatusMap[item.status].label, item.senderName ? `ส่งโดย ${nameOrYou(item.senderName)}` : ""].filter(Boolean).join(" · "),
      action: null,
    })),
  ];

  if (!rows.length) return <p className="mt-2 text-sm text-slate-600">ไม่มีเรื่องที่ค้างอยู่</p>;
  return (
    <ul className="mt-3 divide-y divide-slate-100">
      {rows.map(({ key, icon: Icon, text, meta, action }) => (
        <li key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 sm:flex-nowrap">
          <div className="flex min-w-0 flex-[1_1_100%] items-start gap-2.5 sm:flex-1">
            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden />
            <div className="min-w-0">
              <p className="text-sm text-slate-900 [overflow-wrap:anywhere]">{text}</p>
              <p className="mt-0.5 text-xs text-slate-600">{meta}</p>
            </div>
          </div>
          {action ? <div className="shrink-0 pl-6 sm:pl-0">{action}</div> : null}
        </li>
      ))}
    </ul>
  );
}
