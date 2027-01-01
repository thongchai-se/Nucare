"use client";

import { ROW_MENU_ITEM, RowMenu } from "@/components/ui/row-menu";
import { RecordTable } from "@/components/ui/record-table";
import { RosterPersonCell, RosterSelectFilter, RosterTableCard } from "@/components/ui/roster-table";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { studentLine } from "@/lib/student-id";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClipboardCheck, Phone } from "lucide-react";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { ReferralDialog } from "@/components/referral-dialog";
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
  UI_STATUS_DANGER,
  UI_STATUS_DONE,
  UI_STATUS_PENDING,
} from "@/lib/ui-classes";
import { ScreeningFollowUpDialog } from "./screening-follow-up-dialog";
import { MeetingDialog, meetingSummary, useStudentMeetings } from "@/components/student-development/meeting-dialog";
import { RISK_BADGE_CLASS, RISK_LABELS } from "@/lib/risk-labels";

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

const formatThaiDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return new Intl.DateTimeFormat("th-TH", { dateStyle: "medium" }).format(date);
};

/** เบอร์ที่โทรได้ทันที บอกชัดเมื่อยังไม่มีเบอร์ของใครเลย */
export function ContactPhones({ item }: { item: { phone?: string | null; guardianPhone?: string | null } }) {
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
  const nameOrYou = useNameOrYou();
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
    <div className="space-y-4">
      <RosterTableCard toolbar={<>
        <RosterSelectFilter value={riskFilter} onChange={(value) => setRiskFilter(value as RiskFilter)} aria-label="กรองตามระดับความเสี่ยง">
          {RISK_FILTERS.filter(({ value }) => (value !== "help" && value !== "first") || viewer === "staff").map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </RosterSelectFilter>
        <label className="flex min-h-10 items-center gap-2 text-sm font-medium text-slate-700">
          <AnimatedCheckbox checked={includeReferred} onChange={(event) => setIncludeReferred(event.target.checked)} />
          รวมที่ส่งต่อแล้ว
        </label>
      </>}>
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
        <RecordTable
          label="ผลรอบประเมินที่ควรติดตาม" items={pagination.pageItems} rowKey={({ responseId }) => responseId} emptyMessage="ไม่มีรายชื่อ" actionsWidth="34%"
          columns={[
            { key: "student", label: "นักศึกษา", width: "22%", render: (item) => (
              <><RosterPersonCell name={item.studentName} meta={studentLine(item.studentCode, item.year)} /><ContactPhones item={item} /></>
            ) },
            { key: "result", label: "ผลประเมิน", width: "24%", render: (item) => (
              <>
                <span className="flex flex-wrap gap-1.5">
                  <span className={`${STATUS_BADGE_COMPACT} ${RISK_BADGE_CLASS[item.riskLevel]}`}>{RISK_LABELS[item.riskLevel]}</span>
                  {item.urgent && item.followUp !== "FOLLOWED_UP" ? <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_DANGER}`}>ติดต่อโดยเร็ว</span> : null}
                </span>
                <p className="mt-1 text-xs text-slate-600">{item.surveyTitle} · {formatThaiDate(item.submittedAt)}</p>
                {item.helpRequest ? <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-slate-900"><span className="font-semibold">ขอความช่วยเหลือ:</span> {item.helpRequest}</p> : null}
              </>
            ) },
            { key: "status", label: "การติดตาม", width: "20%", render: (item) => (
              <div className="space-y-1.5">
                {item.status !== "REFERRED" ? <span className={`${STATUS_BADGE_COMPACT} ${FOLLOW_UP_CLASS[item.followUp]}`}>{followUpLabel(item, viewer)}</span> : null}
                {item.activeReferrals.map((referral) => (
                  <p key={referral.id} className="text-xs text-slate-700">ส่งต่อ{TARGET_LABEL[referral.target]} · {REFERRAL_STATUS_LABEL[referral.status]}</p>
                ))}
                {meetings.byStudent.has(item.studentUserId) ? <p className="text-xs font-semibold text-slate-900">{meetingSummary(meetings.byStudent.get(item.studentUserId)!)}</p> : null}
                {showAdvisorName ? <p className="text-xs text-slate-600">ที่ปรึกษา: {nameOrYou(item.advisorName) ?? "ยังไม่มอบหมาย"}</p> : null}
              </div>
            ) },
          ]}
          actions={(item) => {
            const busy = busyId === item.responseId;
            const canRefer = availableReferralTargets(item.activeReferrals).some((target) => allowedTargets.includes(target));
            return (
              <>
                {item.status === "PENDING" && item.followUp !== "FOLLOWED_UP" ? viewer === "staff" ? (
                  <RowMenu label={`คำสั่งเพิ่มเติมของ ${item.studentName}`}>
                    <button type="button" disabled={busy} onClick={() => void handleAcknowledge(item)} className={ROW_MENU_ITEM}>ฉันรับทราบแล้ว</button>
                  </RowMenu>
                ) : (
                  <button type="button" disabled={busy} onClick={() => void handleAcknowledge(item)} className={UI_ACTION_SECONDARY_COMPACT}>รับทราบ</button>
                ) : null}
                {viewer === "staff" ? (
                  <button type="button" disabled={busy} onClick={() => setMeetingTarget(item)} className={UI_ACTION_SECONDARY_COMPACT}>{meetings.byStudent.has(item.studentUserId) ? "แก้ไขนัด" : "นัดพบ"}</button>
                ) : null}
                <button type="button" disabled={busy || !canRefer} onClick={() => setReferTarget(item)} className={UI_ACTION_SECONDARY_COMPACT}>ส่งต่อ</button>
                <button type="button" disabled={busy} onClick={() => setFollowUpTarget(item)} className={item.followUp === "FOLLOWED_UP" ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT}>
                  {viewer === "staff" ? "บันทึกการติดต่อ" : "บันทึกการติดตาม"}
                </button>
              </>
            );
          }}
        />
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
      </RosterTableCard>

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
    </div>
  );
}

type ScreeningReferralModalProps = {
  basePath: string;
  item: ScreeningReviewItem;
  allowedTargets: ReferralTarget[];
  onClose: () => void;
  onCreated: (message: string) => void;
};

/** ส่งต่อจากผลคัดกรอง ปิดปลายทางที่มีเคสเปิดอยู่แล้วตามกฎกันซ้ำ */
export function ScreeningReferralModal({ basePath, item, allowedTargets, onClose, onCreated }: ScreeningReferralModalProps) {
  return (
    <ReferralDialog
      studentName={item.studentName} studentCode={item.studentCode ?? ""} targets={allowedTargets}
      openTargets={availableReferralTargets(item.activeReferrals)} defaultUrgent={item.riskLevel === "high"} onClose={onClose}
      onSubmit={async (input) => {
        try {
          await api.post(`${basePath}/${encodeURIComponent(item.responseId)}/referrals`, input);
          onCreated(`ส่งต่อ ${item.studentName} ไป${TARGET_LABEL[input.target]}แล้ว`);
        } catch (submitError) {
          return getApiErrorMessage(submitError, "ส่งต่อไม่สำเร็จ กรุณาลองใหม่");
        }
      }}
    />
  );
}
