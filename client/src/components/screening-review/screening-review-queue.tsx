"use client";

import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CalendarPlus, Check, ClipboardCheck, ClipboardPen, Phone, Send, ShieldAlert, X } from "lucide-react";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { StaffModalOverlay } from "@/components/ui/staff-modal-overlay";
import { useListPagination } from "@/hooks/use-list-pagination";
import { getApiErrorMessage } from "@/lib/api-error";
import { SHORT_TOAST_DURATION_MS } from "@/lib/expandable-toast";
import api from "@/lib/axios";
import { REFERRAL_TARGET_LABEL } from "@/lib/referral-labels";
import { formatThaiPhoneDisplay, phoneTelHref } from "@/lib/phone-display";
import { followUpLabel, needsContactFirst } from "@/lib/screening-follow-up";
import { availableReferralTargets } from "@/components/advisor/referral-active";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import {
  UI_ACTION_PRIMARY_COMPACT,
  UI_ACTION_SECONDARY_COMPACT,
  UI_BUTTON_GHOST,
  UI_BUTTON_PRIMARY,
  UI_DIALOG_CLOSE,
  UI_STATUS_DANGER,
  UI_STATUS_DONE,
  UI_STATUS_PENDING,
} from "@/lib/ui-classes";
import { ScreeningFollowUpDialog } from "./screening-follow-up-dialog";
import { MeetingDialog, meetingSummary, useStudentMeetings } from "@/components/student-development/meeting-dialog";
import { RISK_LABELS } from "@/lib/risk-labels";

type ReferralTarget = "STUDENT_DEVELOPMENT" | "COUNSELING_CENTER";
type ReferralStatus = "PENDING" | "ACCEPTED" | "CLOSED";
type FollowUpState = "WAITING" | "ACKNOWLEDGED" | "FOLLOWED_UP";
type ReviewStatus = "PENDING" | "ACKNOWLEDGED" | "REFERRED";

export type ScreeningReviewItem = {
  responseId: string;
  studentUserId: string;
  studentCode: string | null;
  studentName: string;
  year: string;
  section: string;
  phone: string | null;
  guardianPhone: string | null;
  advisorName: string | null;
  riskLevel: "high" | "medium" | "normal";
  /** มีคำตอบที่ต้องติดต่อโดยเร็ว */
  urgent: boolean;
  /** ข้อความที่นักศึกษาเขียนขอความช่วยเหลือ มีเฉพาะมุมมองงานพัฒนานักศึกษา */
  helpRequest: string | null;
  surveyTitle: string;
  waveLabel: string;
  submittedAt: string;
  status: ReviewStatus;
  acknowledgedAt: string | null;
  followUp: FollowUpState;
  activeReferrals: Array<{ id: string; target: ReferralTarget; status: ReferralStatus }>;
};

type ScreeningReviewQueueProps = {
  /** `/api/student-development/screening-reviews` หรือ `/api/advisor/screening-reviews` */
  basePath: string;
  /** ผู้ใช้ฝั่งงานพัฒนานิสิตส่งต่อได้เฉพาะทีมสุขภาพจิต — ตรงกับกฎฝั่งเซิร์ฟเวอร์ */
  viewer: "staff" | "advisor";
  /** แสดงชื่อที่ปรึกษาในแถว (เฉพาะมุมมองภาพรวม) */
  showAdvisorName?: boolean;
  /** เรียกหลังบันทึกการติดตามหรือส่งต่อ เพื่อให้ตัวเลขนอกรายการตรงกัน */
  onChanged?: () => void;
};

type RiskFilter = "first" | "ALL" | "high" | "medium" | "help";

const TARGET_LABEL: Record<ReferralTarget, string> = {
  COUNSELING_CENTER: REFERRAL_TARGET_LABEL.COUNSELING_CENTER,
  STUDENT_DEVELOPMENT: REFERRAL_TARGET_LABEL.STUDENT_DEVELOPMENT,
};

const REFERRAL_STATUS_LABEL: Record<ReferralStatus, string> = {
  PENDING: "รอรับเคส",
  ACCEPTED: "กำลังดูแล",
  CLOSED: "ปิดเคสแล้ว",
};

const FOLLOW_UP_CLASS: Record<FollowUpState, string> = {
  WAITING: UI_STATUS_DANGER,
  ACKNOWLEDGED: UI_STATUS_PENDING,
  FOLLOWED_UP: UI_STATUS_DONE,
};

const RISK_FILTERS: Array<{ value: RiskFilter; label: string }> = [
  { value: "first", label: "ต้องติดต่อก่อน" },
  { value: "ALL", label: "ทั้งหมด" },
  { value: "high", label: RISK_LABELS.high },
  { value: "medium", label: RISK_LABELS.medium },
  { value: "help", label: "ขอความช่วยเหลือ" },
];

const RISK_BADGE_CLASS: Record<ScreeningReviewItem["riskLevel"], string> = {
  high: "bg-red-100 text-red-800",
  medium: "bg-amber-100 text-amber-800",
  normal: "bg-slate-100 text-slate-700",
};

const formatThaiDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return new Intl.DateTimeFormat("th-TH", { dateStyle: "medium" }).format(date);
};

/** เบอร์ที่โทรได้ทันที บอกชัดเมื่อยังไม่มีเบอร์ของใครเลย */
export function ContactPhones({ item }: { item: ScreeningReviewItem }) {
  const phones = [
    { label: "นักศึกษา", value: item.phone },
    { label: "ผู้ปกครอง", value: item.guardianPhone },
  ].filter(({ value }) => phoneTelHref(value));
  if (!phones.length) return <p className="mt-2 text-xs text-slate-600">ยังไม่มีเบอร์ติดต่อในระบบ</p>;
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
      {phones.map(({ label, value }) => (
        <a key={label} href={phoneTelHref(value) ?? undefined}
          className="inline-flex min-h-8 items-center gap-1.5 text-xs font-semibold text-blue-800 hover:underline">
          <Phone className="size-3.5 shrink-0" aria-hidden />
          {label} {formatThaiPhoneDisplay(value)}
        </a>
      ))}
    </div>
  );
}

/** คิวทบทวนผลคัดกรองระดับปานกลาง/สูง — ผู้ดูแลกดรับทราบหรือสร้างส่งต่อเอง ระบบไม่ส่งต่ออัตโนมัติ */
export function ScreeningReviewQueue({
  basePath,
  viewer,
  showAdvisorName = false,
  onChanged,
}: ScreeningReviewQueueProps) {
  const [items, setItems] = useState<ScreeningReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedScope, setLoadedScope] = useState("");
  const [loadError, setLoadError] = useState("");
  const { pushToast } = useDashboardToast();
  const [pickedFilter, setRiskFilter] = useState<RiskFilter>(viewer === "staff" ? "first" : "ALL");
  // ติดต่อครบแล้วให้เห็นรายการที่เหลือ ไม่ขึ้นว่าว่าง
  const riskFilter: RiskFilter = pickedFilter === "first" && !items.some(needsContactFirst) ? "ALL" : pickedFilter;
  const [includeReferred, setIncludeReferred] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [referTarget, setReferTarget] = useState<ScreeningReviewItem | null>(null);
  const [followUpTarget, setFollowUpTarget] = useState<ScreeningReviewItem | null>(null);
  const [meetingTarget, setMeetingTarget] = useState<ScreeningReviewItem | null>(null);
  const meetings = useStudentMeetings(viewer === "staff");
  const latestRequest = useRef<AbortController | null>(null);
  const scope = `${basePath}:${includeReferred}`;
  const showQueuePreview = loading && loadedScope !== scope;

  const allowedTargets = useMemo<ReferralTarget[]>(
    () =>
      viewer === "advisor" ? ["COUNSELING_CENTER", "STUDENT_DEVELOPMENT"] : ["COUNSELING_CENTER"],
    [viewer]
  );

  const load = useCallback(async () => {
    latestRequest.current?.abort();
    const request = new AbortController();
    latestRequest.current = request;
    setLoading(true);
    setLoadError("");
    try {
      const response = await api.get<{ items: ScreeningReviewItem[] }>(basePath, {
        params: { status: includeReferred ? "ALL" : "OPEN" },
        signal: request.signal,
      });
      if (!request.signal.aborted) {
        setItems(response.data.items);
        setLoadedScope(scope);
      }
    } catch (error) {
      if (!request.signal.aborted) {
        setLoadError(getApiErrorMessage(error, "โหลดคิวทบทวนผลคัดกรองไม่สำเร็จ"));
      }
    } finally {
      if (!request.signal.aborted) {
        setLoading(false);
      }
    }
  }, [basePath, includeReferred, scope]);

  useEffect(() => {
    void load();
    return () => latestRequest.current?.abort();
  }, [load]);

  const visibleItems = useMemo(
    () => (riskFilter === "ALL" ? items : items.filter((item) => riskFilter === "first" ? needsContactFirst(item)
      : riskFilter === "help" ? item.helpRequest : item.riskLevel === riskFilter)),
    [items, riskFilter]
  );
  const pagination = useListPagination(visibleItems, `${basePath}:${riskFilter}:${includeReferred}`, { fixedRowsPerPage: 10 });

  const handleAcknowledge = async (item: ScreeningReviewItem) => {
    if (busyId) {
      return;
    }
    setBusyId(item.responseId);
    try {
      await api.post(`${basePath}/${encodeURIComponent(item.responseId)}/acknowledge`);
      setItems((current) =>
        current.map((row) =>
          row.responseId === item.responseId && row.status === "PENDING"
            ? {
                ...row,
                status: "ACKNOWLEDGED",
                acknowledgedAt: new Date().toISOString(),
                followUp: viewer === "advisor" && row.followUp === "WAITING" ? "ACKNOWLEDGED" : row.followUp,
              }
            : row
        )
      );
      pushToast({ title: `รับทราบผลของ ${item.studentName} แล้ว`, tone: "success", durationMs: SHORT_TOAST_DURATION_MS });
      if (item.helpRequest && item.activeReferrals.length > 0 && !includeReferred) {
        void load();
      }
      onChanged?.();
    } catch (error) {
      pushToast({ title: getApiErrorMessage(error, "รับทราบไม่สำเร็จ กรุณาลองใหม่"), tone: "error" });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <DashboardPanel
      icon={ShieldAlert}
      title={viewer === "staff" ? "รายชื่อจากรอบล่าสุด" : "ผลรอบประเมินที่ควรทบทวน"}
      description="ติดต่อนักศึกษาแล้วบันทึกการติดตาม หรือสร้างส่งต่อ"
      flush
    >
      <div className="ui-split-row flex flex-col gap-3 border-b border-slate-100 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-wrap gap-2" role="group" aria-label="กรองตามระดับความเสี่ยง">
          {RISK_FILTERS.filter(({ value }) => (value !== "help" && value !== "first") || viewer === "staff").map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={riskFilter === option.value}
              onClick={() => setRiskFilter(option.value)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                riskFilter === option.value
                  ? "bg-[#0057A8] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
          <AnimatedCheckbox
            checked={includeReferred}
            onChange={(event) => setIncludeReferred(event.target.checked)}
          />
          รวมที่ส่งต่อแล้ว
        </label>
      </div>

      {loading && !showQueuePreview && <LoadingStatus />}
      {loadError ? (
        <div className="px-5 py-4 sm:px-6">
          <InlineAlert>{loadError}</InlineAlert>
          <button type="button" onClick={() => void load()} className={`${UI_ACTION_SECONDARY_COMPACT} mt-3`}>
            ลองใหม่
          </button>
        </div>
      ) : showQueuePreview ? (
        <InlineLoader variant="table" flush label="กำลังโหลดคิวทบทวนผลคัดกรอง" />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="ไม่มีผลรอบประเมินที่ต้องทบทวน"
          description={
            viewer === "staff"
              ? includeReferred
                ? "ผลปานกลาง ผลสูง และคำขอความช่วยเหลือจากรอบล่าสุดจะแสดงที่นี่"
                : 'ผลปานกลาง ผลสูง และคำขอความช่วยเหลือจากรอบล่าสุดจะแสดงที่นี่ นักศึกษาที่ส่งต่อแล้วจะแสดงเมื่อติ๊ก "รวมที่ส่งต่อแล้ว"'
              : "เมื่อมีผลคัดกรองระดับปานกลางหรือสูงจากรอบล่าสุด จะแสดงที่นี่"
          }
        />
      ) : (
        <ul className="divide-y divide-slate-100">
          {pagination.pageItems.map((item) => {
            const busy = busyId === item.responseId;
            const referrals = item.activeReferrals;
            const canRefer = availableReferralTargets(referrals).some((target) => allowedTargets.includes(target));
            return (
              <li
                key={item.responseId}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6"
              >
                <div className="min-w-0 flex-[1_1_22rem]">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-slate-900">{item.studentName}</p>
                    <span
                      className={`inline-flex whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold ${RISK_BADGE_CLASS[item.riskLevel]}`}
                    >
                      {RISK_LABELS[item.riskLevel]}
                    </span>
                    {item.urgent && item.followUp !== "FOLLOWED_UP" ? (
                      <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_DANGER}`}>ติดต่อโดยเร็ว</span>
                    ) : null}
                    {item.status !== "REFERRED" ? (
                      <span className={`${STATUS_BADGE_COMPACT} ${FOLLOW_UP_CLASS[item.followUp]}`}>
                        {followUpLabel(item, viewer)}
                      </span>
                    ) : null}
                    {referrals.map((referral) => (
                      <span
                        key={referral.id}
                        className="inline-flex whitespace-nowrap rounded-md bg-blue-100 px-2.5 py-1 text-[11px] font-semibold text-blue-800"
                      >
                        ส่งต่อ{TARGET_LABEL[referral.target]} · {REFERRAL_STATUS_LABEL[referral.status]}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {item.studentCode || "-"} • ชั้นปี {item.year} • {item.surveyTitle} ({item.waveLabel}) •{" "}
                    {formatThaiDate(item.submittedAt)}
                    {showAdvisorName ? ` • ที่ปรึกษา: ${item.advisorName ?? "ยังไม่มอบหมาย"}` : ""}
                  </p>
                  {item.helpRequest ? (
                    <p className="mt-2 max-w-prose whitespace-pre-line text-sm text-slate-900 [overflow-wrap:anywhere]">
                      <span className="font-semibold">ขอความช่วยเหลือ:</span> {item.helpRequest}
                    </p>
                  ) : null}
                  <ContactPhones item={item} />
                  {meetings.byStudent.has(item.studentUserId) ? (
                    <p className="mt-1 text-xs font-semibold text-blue-900 [overflow-wrap:anywhere]">
                      {meetingSummary(meetings.byStudent.get(item.studentUserId)!)}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {item.status === "PENDING" && item.followUp !== "FOLLOWED_UP" ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAcknowledge(item)}
                      className={UI_ACTION_SECONDARY_COMPACT}
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden />
                      รับทราบ
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setFollowUpTarget(item)}
                    className={item.followUp === "FOLLOWED_UP" ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT}
                  >
                    <ClipboardPen className="h-3.5 w-3.5" aria-hidden />
                    {viewer === "staff" ? "บันทึกการติดต่อ" : "บันทึกการติดตาม"}
                  </button>
                  {viewer === "staff" ? (
                    <button type="button" disabled={busy} onClick={() => setMeetingTarget(item)} className={UI_ACTION_SECONDARY_COMPACT}>
                      <CalendarPlus className="h-3.5 w-3.5" aria-hidden />
                      {meetings.byStudent.has(item.studentUserId) ? "แก้ไขนัด" : "นัดพบ"}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy || !canRefer}
                    onClick={() => setReferTarget(item)}
                    className={UI_ACTION_SECONDARY_COMPACT}
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden />
                    สร้างส่งต่อ
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!showQueuePreview && !loadError && pagination.totalPages > 1 ? (
        <ListPaginationFooter
          total={pagination.total}
          rangeStart={pagination.rangeStart}
          rangeEnd={pagination.rangeEnd}
          currentPage={pagination.currentPage}
          pending={loading}
          canGoPrev={pagination.canGoPrev}
          canGoNext={pagination.canGoNext}
          onPrev={() => pagination.setCurrentPage(pagination.currentPage - 1)}
          onNext={() => pagination.setCurrentPage(pagination.currentPage + 1)}
        />
      ) : null}

      {followUpTarget ? (
        <ScreeningFollowUpDialog
          basePath={basePath}
          item={followUpTarget}
          title={viewer === "staff" ? "บันทึกการติดต่อ" : undefined}
          onClose={() => setFollowUpTarget(null)}
          onSaved={(message) => {
            setFollowUpTarget(null);
            pushToast({ title: message, tone: "success", durationMs: SHORT_TOAST_DURATION_MS });
            void load();
            onChanged?.();
          }}
        />
      ) : null}

      {meetingTarget ? (
        <MeetingDialog studentId={meetingTarget.studentUserId} studentName={meetingTarget.studentName}
          meeting={meetings.byStudent.get(meetingTarget.studentUserId) ?? null}
          onClose={() => setMeetingTarget(null)} onChanged={() => void meetings.reload()} />
      ) : null}

      {referTarget ? (
        <ScreeningReferralModal
          basePath={basePath}
          item={referTarget}
          allowedTargets={allowedTargets}
          onClose={() => setReferTarget(null)}
          onCreated={(message) => {
            setReferTarget(null);
            pushToast({ title: message, tone: "success", durationMs: SHORT_TOAST_DURATION_MS });
            void load();
            onChanged?.();
          }}
        />
      ) : null}
    </DashboardPanel>
  );
}

type ScreeningReferralModalProps = {
  basePath: string;
  item: ScreeningReviewItem;
  allowedTargets: ReferralTarget[];
  onClose: () => void;
  onCreated: (message: string) => void;
};

/** โมดัลสร้างส่งต่อจากผลคัดกรอง — ปิดปลายทางที่มีเคสเปิดอยู่แล้วตามกฎกันซ้ำ */
export function ScreeningReferralModal({
  basePath,
  item,
  allowedTargets,
  onClose,
  onCreated,
}: ScreeningReferralModalProps) {
  const openTargets = availableReferralTargets(item.activeReferrals);
  const firstOpenTarget = allowedTargets.find((target) => openTargets.includes(target)) ?? null;
  const [target, setTarget] = useState<ReferralTarget | null>(firstOpenTarget);
  const [reason, setReason] = useState("");
  const [isUrgent, setIsUrgent] = useState(item.riskLevel === "high");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const reasonLength = reason.trim().length;
  const canSubmit = Boolean(target) && reasonLength >= 1 && !submitting;

  const handleClose = () => {
    if (!submitting) {
      onClose();
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!target || !canSubmit) {
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await api.post(`${basePath}/${encodeURIComponent(item.responseId)}/referrals`, {
        target,
        reason: reason.trim(),
        isUrgent,
      });
      onCreated(`ส่งต่อ ${item.studentName} ไป${TARGET_LABEL[target]}แล้ว`);
    } catch (submitError) {
      setError(getApiErrorMessage(submitError, "ส่งต่อไม่สำเร็จ กรุณาลองใหม่"));
      setSubmitting(false);
    }
  };

  return (
    <StaffModalOverlay panelClassName="max-w-xl" labelledBy="screening-referral-title" onEscape={submitting ? undefined : handleClose}>
      <div className="relative shrink-0 border-b border-slate-100 bg-[#F4F7FB] p-5 pr-16">
        <div>
          <h3 id="screening-referral-title" className="text-lg font-bold text-slate-800">ส่งต่อนักศึกษา</h3>
          <p className="mt-0.5 text-xs text-slate-600">
            {item.studentName} • {item.studentCode || "-"}
          </p>
        </div>
        <button
          type="button"
          aria-label="ปิด"
          onClick={handleClose}
          disabled={submitting}
          className={UI_DIALOG_CLOSE}
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          <fieldset className="space-y-2">
            <legend className="text-xs font-bold text-slate-700">ส่งต่อไปที่</legend>
            {allowedTargets.map((option) => {
              const blocked = !openTargets.includes(option);
              return (
                <label
                  key={option}
                  className={`flex items-start gap-3 rounded-xl border p-4 ${
                    blocked
                      ? "cursor-not-allowed border-slate-100 bg-slate-50 text-slate-600"
                      : "cursor-pointer border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <input
                    type="radio"
                    name="target"
                    value={option}
                    checked={target === option}
                    disabled={blocked}
                    onChange={() => setTarget(option)}
                    className="mt-1 h-4 w-4 text-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    <span className="block text-sm font-bold">{TARGET_LABEL[option]}</span>
                    {blocked ? (
                      <span className="mt-1 block text-xs">ส่งต่อปลายทางนี้ไว้แล้วและยังไม่ปิด</span>
                    ) : null}
                  </span>
                </label>
              );
            })}
          </fieldset>

          <div className="space-y-1">
            <label htmlFor="screening-referral-reason" className="text-xs font-bold text-slate-700">
              ข้อมูลส่งต่อให้ทีมปลายทาง (จำเป็น)
            </label>
            <textarea
              id="screening-referral-reason"
              rows={5}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={4000}
              placeholder="สิ่งที่สังเกตหรือพูดคุยแล้ว ความช่วยเหลือที่ต้องการ และข้อควรระวัง"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none transition focus:ring-2 focus:ring-blue-500"
            />
            <p className="text-xs text-slate-600">
              ไม่ต้องใส่คะแนนหรือคำตอบรายข้อ ทีมปลายทางเห็นผลประเมินอยู่แล้ว
            </p>
          </div>

          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <AnimatedCheckbox
              checked={isUrgent}
              onChange={(event) => setIsUrgent(event.target.checked)}
            />
            ต้องการให้ติดต่อเร็ว
          </label>

          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>

        <div className="flex flex-col-reverse justify-center gap-2 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
          <button type="button" onClick={handleClose} disabled={submitting} className={UI_BUTTON_GHOST}>
            ยกเลิก
          </button>
          <button type="submit" disabled={!canSubmit} className={UI_BUTTON_PRIMARY}>
            {submitting ? "กำลังส่ง..." : "ยืนยันการส่งต่อ"}
          </button>
        </div>
      </form>
    </StaffModalOverlay>
  );
}
