"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RoleToast } from "@/components/role-toast";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader, PageLoader } from "@/components/ui/page-loader";
import { useAuth } from "@/context/auth.context";
import { getApiErrorMessage } from "@/lib/api-error";
import { UNAUTHENTICATED_PATH } from "@/lib/auth-routes";
import api from "@/lib/axios";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { formatThaiDate } from "@/lib/student-dashboard";
import { ERASURE_STATUS_LABELS, erasureReasonSchema, type ErasureRequestSummary, type ErasureStatus } from "@/lib/student-privacy";
import { UI_DIALOG_CANCEL, UI_DIALOG_DANGER, UI_STATUS_DONE, UI_STATUS_NEUTRAL, UI_STATUS_PENDING } from "@/lib/ui-classes";

const apiPath = "/api/admin/erasure-requests";
const statuses = ["PENDING", "APPROVED", "REJECTED"] as const;
const statusStyle: Record<ErasureStatus, string> = {
  PENDING: UI_STATUS_PENDING,
  APPROVED: UI_STATUS_DONE,
  REJECTED: UI_STATUS_NEUTRAL,
};
const pageSize = 25;

type AdminRequest = ErasureRequestSummary & {
  reason: string | null;
  student: { name: string; studentId: string | null } | null;
  filesPending: boolean;
};
type ReviewList = { requests: AdminRequest[]; next: string | null; pendingCount: number; total: number };
type Decision = { request: AdminRequest; status: "APPROVED" | "REJECTED" };

export default function ErasureRequestsPage() {
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const isAdmin = user?.role === "ADMIN";
  const [status, setStatus] = useState<ErasureStatus>("PENDING");
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [data, setData] = useState<ReviewList | null>(null);
  const [pendingCount, setPendingCount] = useState<number>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState("");
  const [decisionError, setDecisionError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const cursor = cursors.at(-1);

  useEffect(() => {
    if (!loading && !user) router.replace(UNAUTHENTICATED_PATH);
  }, [loading, router, user]);

  useEffect(() => {
    if (!isAdmin) return;
    const abort = new AbortController();
    void api.get<ReviewList>(apiPath, { params: { status, before: cursor ?? undefined }, signal: abort.signal })
      .then(({ data }) => {
        if (abort.signal.aborted) return;
        setPendingCount(data.pendingCount);
        setData(data);
      }).catch((error) => {
        if (!abort.signal.aborted) setError(getApiErrorMessage(error, "โหลดคำขอลบข้อมูลไม่สำเร็จ"));
      });
    return () => abort.abort();
  }, [attempt, cursor, isAdmin, status]);

  const reload = () => {
    setData(null);
    setError("");
    setAttempt((value) => value + 1);
  };

  const openDecision = (request: AdminRequest, status: Decision["status"]) => {
    setReason("");
    setDecisionError("");
    setDecision({ request, status });
  };

  const submitDecision = async () => {
    if (!decision || saving) return;
    const parsedReason = erasureReasonSchema.safeParse(reason);
    if (decision.status === "REJECTED" && !parsedReason.success) {
      setDecisionError("กรุณาระบุเหตุผล 1–500 ตัวอักษร");
      return;
    }
    setSaving(true);
    setDecisionError("");
    try {
      const { data } = await api.patch<{ filesPending: boolean }>(`${apiPath}/${decision.request.id}`, {
        status: decision.status,
        ...(decision.status === "REJECTED" && parsedReason.success ? { reason: parsedReason.data } : {}),
      });
      setNotice(decision.status === "REJECTED" ? "บันทึกผลไม่อนุมัติแล้ว"
        : data.filesPending ? "ลบบัญชีแล้ว ระบบจะลองลบไฟล์ที่ค้างอีกครั้ง" : "อนุมัติและลบข้อมูลแล้ว");
      setDecision(null);
      setCursors([null]);
      reload();
    } catch (error) {
      setDecisionError(getApiErrorMessage(error, "บันทึกผลพิจารณาไม่สำเร็จ"));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;
  if (!user) return null;
  if (!isAdmin) return <main className="mx-auto max-w-lg p-6"><InlineAlert>หน้านี้สำหรับผู้ดูแลระบบเท่านั้น</InlineAlert></main>;

  return (
    <AdminShell activeNav="erasure" title="คำขอลบข้อมูล" pendingErasureCount={pendingCount} onLogout={async () => {
      await logout();
      router.replace(UNAUTHENTICATED_PATH);
    }}>
      <main className="space-y-4 p-4 sm:p-6">
        <h1 className="text-2xl font-semibold text-slate-950">คำขอลบข้อมูลนักศึกษา</h1>
        <div className="rounded-2xl border border-slate-200 bg-white">
          <div className="flex items-center gap-3 border-b border-slate-200 p-4">
            <label htmlFor="erasure-filter" className="text-sm font-semibold text-slate-900">สถานะ</label>
            <select id="erasure-filter" value={status} className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
              onChange={(event) => {
                setStatus(event.target.value as ErasureStatus);
                setCursors([null]);
                reload();
              }}>
              {statuses.map((status) => <option key={status} value={status}>{ERASURE_STATUS_LABELS[status]}</option>)}
            </select>
          </div>
          {error ? <div className="space-y-3 p-4">
            <InlineAlert>{error}</InlineAlert>
            <button className={UI_DIALOG_CANCEL} type="button" onClick={reload}>ลองใหม่</button>
          </div> : null}
          {!data && !error ? <InlineLoader label="กำลังโหลดคำขอลบข้อมูล" className="min-h-36" /> : null}
          {data && !data.requests.length ? <p className="p-6 text-center text-sm text-slate-700">ไม่มีคำขอในสถานะนี้</p> : null}
          {data && data.requests.length > 0 ? (
            <>
              <ul className="divide-y divide-slate-200">
                {data.requests.map((request) => (
                  <li key={request.id} className="grid gap-3 p-4 sm:px-5 lg:grid-cols-[minmax(10rem,1fr)_minmax(0,2fr)_auto]">
                    <div className="min-w-0">
                      <h2 className="break-words font-semibold text-slate-950">{request.student?.name ?? "ลบข้อมูลผู้ยื่นแล้ว"}</h2>
                      {request.student?.studentId ? <p className="text-sm text-slate-700">{request.student.studentId}</p> : null}
                      <p className="text-sm text-slate-600">ยื่นเมื่อ {formatThaiDate(request.createdAt)}</p>
                    </div>
                    <div className="min-w-0 space-y-1">
                      {request.reason ? <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{request.reason}</p> : null}
                      {request.reviewReason ? <p className="whitespace-pre-wrap break-words text-sm text-slate-700">เหตุผลที่ไม่อนุมัติ {request.reviewReason}</p> : null}
                      {request.filesPending ? <p className="text-sm text-slate-700">รอลบไฟล์โปรไฟล์</p> : null}
                      {request.reviewedAt ? <p className="text-sm text-slate-600">พิจารณาเมื่อ {formatThaiDate(request.reviewedAt)}</p> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 self-start">
                      <span className={`${STATUS_BADGE_COMPACT} ${statusStyle[request.status]}`}>{ERASURE_STATUS_LABELS[request.status]}</span>
                      {request.status === "PENDING" && request.student ? (
                        <>
                          <button type="button" className={UI_DIALOG_CANCEL} onClick={() => openDecision(request, "REJECTED")}>ไม่อนุมัติ</button>
                          <button type="button" className={UI_DIALOG_DANGER} onClick={() => openDecision(request, "APPROVED")}>อนุมัติการลบ</button>
                        </>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
              <ListPaginationFooter total={data.total} currentPage={cursors.length}
                rangeStart={(cursors.length - 1) * pageSize + 1} rangeEnd={(cursors.length - 1) * pageSize + data.requests.length}
                canGoPrev={cursors.length > 1} canGoNext={!!data.next}
                onPrev={() => { setData(null); setCursors((value) => value.slice(0, -1)); }}
                onNext={() => { setData(null); setCursors((value) => [...value, data.next]); }} />
            </>
          ) : null}
          {data && !data.requests.length && cursors.length > 1 ? <button type="button" className={`m-4 ${UI_DIALOG_CANCEL}`}
            onClick={() => { setData(null); setCursors([null]); }}>กลับหน้าแรกของรายการ</button> : null}
        </div>
      </main>
      <ConfirmDialog
        open={!!decision} loading={saving} focusCancel onCancel={() => setDecision(null)}
        title={decision?.status === "APPROVED" ? "อนุมัติและลบข้อมูล" : "ยืนยันไม่อนุมัติคำขอ"}
        description={decision?.status === "APPROVED"
          ? `บัญชีและข้อมูลของ ${decision.request.student?.name ?? "นักศึกษา"} จะถูกลบถาวร ตรวจสอบข้อกำหนดการเก็บข้อมูลของคณะก่อนอนุมัติ`
          : "นักศึกษาจะเห็นเหตุผลที่ระบุจากหน้าโปรไฟล์"}
        confirmLabel={decision?.status === "APPROVED" ? "ลบข้อมูลถาวร" : "ยืนยันไม่อนุมัติ"}
        onConfirm={() => void submitDecision()}
      >
        {decision?.status === "REJECTED" ? <div className="space-y-1">
          <label htmlFor="erasure-review-reason" className="text-sm font-semibold text-slate-900">เหตุผลที่ไม่อนุมัติ</label>
          <textarea id="erasure-review-reason" className="w-full rounded-lg border border-slate-300 p-3 text-sm"
            value={reason} disabled={saving} maxLength={500} rows={3} required onChange={(event) => setReason(event.target.value)}
            aria-invalid={!!decisionError} aria-describedby={decisionError ? "erasure-decision-error" : undefined} />
        </div> : null}
        {decisionError ? <div id="erasure-decision-error"><InlineAlert>{decisionError}</InlineAlert></div> : null}
      </ConfirmDialog>
      <RoleToast open={!!notice} title={notice} onClose={() => setNotice("")} />
    </AdminShell>
  );
}
