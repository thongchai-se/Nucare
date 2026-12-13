"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Plus, RefreshCw } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RoleToast, type RoleToastTone } from "@/components/role-toast";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { roleLabelMap } from "@/lib/roles";
import type { EvaluationListItem, EvaluationPage, EvaluationStatus } from "@/lib/service-evaluation";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_PAGE_TITLE, UI_STATUS_ACTIVE, UI_STATUS_NEUTRAL, UI_STATUS_SCHEDULED } from "@/lib/ui-classes";
import { EvaluationEditor, EvaluationPublishDialog } from "./evaluation-editor";
import { EvaluationPagination, EvaluationResults } from "./evaluation-report";

const states: Record<EvaluationStatus, { label: string; className: string }> = {
  DRAFT: { label: "ฉบับร่าง", className: UI_STATUS_NEUTRAL },
  SCHEDULED: { label: "ตั้งเวลาแล้ว", className: UI_STATUS_SCHEDULED },
  OPEN: { label: "เปิดรับคำตอบ", className: UI_STATUS_ACTIVE },
  CLOSED: { label: "ปิดรับแล้ว", className: UI_STATUS_NEUTRAL },
};
const transition = {
  openNow: { label: "เปิดรับตอนนี้", text: "แบบประเมินจะแสดงแก่บทบาทที่เลือกทันที" },
  cancelSchedule: { label: "ยกเลิกกำหนดการ", text: "แบบประเมินจะกลับเป็นฉบับร่างและแก้ไขได้" },
  close: { label: "ปิดรับคำตอบ", text: "แบบประเมินจะหยุดรับคำตอบ และยังเปิดดูผลที่ส่งแล้วได้" },
};
type Transition = keyof typeof transition;
const displayDate = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" });
const displayCount = new Intl.NumberFormat("th-TH");

export function EvaluationWorkspace({ canManage }: { canManage: boolean }) {
  const endpoint = `/api/${canManage ? "student-development" : "executive"}/service-evaluations`;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const reportId = searchParams.get("evaluation");
  const [draft, setDraft] = useState<{ item: EvaluationListItem | null }>();
  const [publish, setPublish] = useState<EvaluationListItem>();
  const [confirmation, setConfirmation] = useState<{ item: EvaluationListItem; action: Transition }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ title: string; tone: RoleToastTone }>();
  const [data, setData] = useState<EvaluationPage<EvaluationListItem>>();
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const showingList = !draft && !reportId;

  useEffect(() => {
    if (!showingList) return;
    const request = new AbortController();
    setLoading(true);
    setError("");
    void api.get<EvaluationPage<EvaluationListItem>>(endpoint, { params: { page }, signal: request.signal })
      .then(({ data: response }) => { if (!request.signal.aborted) setData(response); })
      .catch((failure: unknown) => {
        if (!request.signal.aborted) setError(getApiErrorMessage(failure, "โหลดรายการแบบประเมินไม่สำเร็จ"));
      }).finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [attempt, endpoint, page, showingList]);

  useEffect(() => {
    if (!showingList || !data) return;
    const now = Date.now();
    const upcoming = data.items.flatMap(({ status, opensAt, closesAt }) => {
      const next = status === "SCHEDULED" ? opensAt : status === "OPEN" ? closesAt : null;
      const timestamp = next ? Date.parse(next) : NaN;
      return timestamp > now ? [timestamp] : [];
    });
    if (!upcoming.length) return;
    const timeout = window.setTimeout(() => setAttempt((count) => count + 1), Math.min(Math.min(...upcoming) - now + 250, 2_147_483_647));
    return () => window.clearTimeout(timeout);
  }, [data, showingList]);

  const navigateReport = (id: string | null) => {
    const query = new URLSearchParams(searchParams.toString());
    if (id) query.set("evaluation", id);
    else query.delete("evaluation");
    const suffix = query.toString();
    router.push(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false });
  };

  const statusSaved = (message: string) => {
    setNotice({ title: message, tone: "success" });
    setAttempt((count) => count + 1);
  };

  const confirmStatus = async () => {
    if (!confirmation || busy) return;
    const { item, action } = confirmation;
    setBusy(true);
    setError("");
    try {
      await api.patch(`${endpoint}/${encodeURIComponent(item.id)}/status`, { action, revision: item.revision });
      statusSaved(action === "openNow" ? "เปิดรับคำตอบแล้ว" : action === "close" ? "ปิดรับคำตอบแล้ว" : "ยกเลิกกำหนดการแล้ว");
    } catch (failure) {
      setNotice({ title: getApiErrorMessage(failure, "เปลี่ยนสถานะไม่สำเร็จ กรุณาโหลดรายการใหม่"), tone: "error" });
    } finally {
      setBusy(false);
      setConfirmation(undefined);
    }
  };

  return (
    <div className="space-y-5">
      <h1 className={UI_PAGE_TITLE}>แบบประเมินความพึงพอใจ</h1>
      <RoleToast open={Boolean(notice)} title={notice?.title ?? ""} tone={notice?.tone} onClose={() => setNotice(undefined)} />
      {reportId && !draft ? (
        <>
          <button type="button" className={UI_BUTTON_SECONDARY} onClick={() => navigateReport(null)}><ArrowLeft className="size-4" aria-hidden /> กลับไปรายการ</button>
          <EvaluationResults key={reportId} endpoint={endpoint} id={reportId} />
        </>
      ) : draft ? (
        <EvaluationEditor item={draft.item} onBack={() => setDraft(undefined)} onSaved={() => {
          setDraft(undefined);
          setPage(1);
          statusSaved("บันทึกฉบับร่างแล้ว");
        }} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {canManage ? <button type="button" className={UI_BUTTON_PRIMARY} onClick={() => setDraft({ item: null })}><Plus className="size-4" aria-hidden /> สร้างแบบประเมิน</button> : null}
            <button type="button" className={UI_BUTTON_SECONDARY} disabled={loading} onClick={() => setAttempt((count) => count + 1)}><RefreshCw className="size-4" aria-hidden /> โหลดรายการใหม่</button>
          </div>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
          {loading && !data ? <InlineLoader variant="table" label="กำลังโหลดรายการแบบประเมิน" /> : null}
          {data ? (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-busy={loading || undefined}>
              {data.items.length ? (
                <ul className="divide-y divide-slate-200" aria-label="รายการแบบประเมินความพึงพอใจ">
                  {data.items.map((item) => {
                    const endsAt = item.closedAt ?? item.closesAt;
                    return (
                    <li key={item.id} className="flex flex-col gap-3 p-4 sm:px-6 xl:flex-row xl:items-center xl:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                          <h2 className="min-w-0 break-words text-base font-semibold text-slate-950">{item.title}</h2>
                          <span className={`${STATUS_BADGE_COMPACT} ${states[item.status].className}`}>{states[item.status].label}</span>
                        </div>
                        <p className="text-sm text-slate-600">{item.audienceRoles.map((role) => roleLabelMap[role]).join(" · ")}</p>
                        <p className="text-sm tabular-nums text-slate-600">
                          {item.questions.length} ข้อให้คะแนน · {displayCount.format(item.responseCount)} ผู้ตอบ
                          {item.opensAt ? ` · เปิด ${displayDate.format(new Date(item.opensAt))}` : ""}
                          {endsAt ? ` · ปิด ${displayDate.format(new Date(endsAt))}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        {item.status === "OPEN" || item.status === "CLOSED" ? (
                          <button type="button" className={UI_BUTTON_SECONDARY} onClick={() => navigateReport(item.id)} aria-label={`ดูผล ${item.title}`}>ดูผล</button>
                        ) : null}
                        {canManage && item.status === "DRAFT" ? (
                          <>
                            <button type="button" className={UI_BUTTON_SECONDARY} onClick={() => setDraft({ item })}>แก้ไข</button>
                            <button type="button" className={UI_BUTTON_PRIMARY} onClick={() => setPublish(item)}>เผยแพร่</button>
                          </>
                        ) : null}
                        {canManage && item.status === "SCHEDULED" ? (
                          <>
                            <button type="button" className={UI_BUTTON_SECONDARY} onClick={() => setConfirmation({ item, action: "cancelSchedule" })}>ยกเลิกกำหนดการ</button>
                            <button type="button" className={UI_BUTTON_PRIMARY} onClick={() => setConfirmation({ item, action: "openNow" })}>เปิดรับตอนนี้</button>
                          </>
                        ) : null}
                        {canManage && item.status === "OPEN" ? (
                          <button type="button" className={UI_BUTTON_SECONDARY} onClick={() => setConfirmation({ item, action: "close" })}>ปิดรับคำตอบ</button>
                        ) : null}
                      </div>
                    </li>
                    );
                  })}
                </ul>
              ) : <p className="p-6 text-sm text-slate-600">{canManage ? "ยังไม่มีแบบประเมินความพึงพอใจ" : "ยังไม่มีแบบประเมินที่เปิดรับคำตอบแล้ว"}</p>}
              <EvaluationPagination data={data} busy={loading} onPageChange={setPage} />
            </div>
          ) : null}
        </>
      )}
      {publish ? <EvaluationPublishDialog item={publish} onCancel={() => setPublish(undefined)} onSaved={() => {
        setPublish(undefined);
        statusSaved("บันทึกการเผยแพร่แล้ว");
      }} /> : null}
      {confirmation ? <ConfirmDialog open tone={confirmation.action === "close" ? "danger" : "primary"} focusCancel
        title={transition[confirmation.action].label} description={transition[confirmation.action].text}
        confirmLabel={transition[confirmation.action].label} loading={busy}
        onConfirm={() => void confirmStatus()} onCancel={() => setConfirmation(undefined)} /> : null}
    </div>
  );
}
