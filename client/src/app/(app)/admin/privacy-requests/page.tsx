"use client";

import { RecordTable } from "@/components/ui/record-table";
import { RosterPersonCell } from "@/components/ui/roster-table";
import { useEffect, useState } from "react";
import { AdminPage, AdminViewChips } from "@/components/admin/admin-page";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RoleToast } from "@/components/role-toast";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader } from "@/components/ui/page-loader";
import { RosterSelectFilter, RosterTableCard } from "@/components/ui/roster-table";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import {
  ADMIN_PRIVACY_REQUESTS_URL, PRIVACY_STATUS_STYLES, privacyReasonSchema, privacyStatusLabel,
  type PrivacyRequestKind, type PrivacyRequestStatus, type PrivacyRequestSummary,
} from "@/lib/privacy-requests";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { formatThaiDate } from "@/lib/student-dashboard";
import { UI_ACTION_DANGER_COMPACT, UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_BUTTON_SECONDARY } from "@/lib/ui-classes";

type AdminRequest = PrivacyRequestSummary & {
  reason: string | null;
  filesPending: boolean;
  student: { name: string; studentId: string | null } | null;
};
type RequestPage = {
  pending: Record<PrivacyRequestKind, number>;
  total: number;
  page: number;
  pageSize: number;
  requests: AdminRequest[];
};
type Decision = { request: AdminRequest; status: "APPROVED" | "REJECTED" };

const statuses: PrivacyRequestStatus[] = ["PENDING", "APPROVED", "REJECTED"];

export default function PrivacyRequestsPage() {
  const [query, setQuery] = useState({ kind: "correction" as PrivacyRequestKind, status: "PENDING" as PrivacyRequestStatus, page: 1 });
  const [pending, setPending] = useState<Record<PrivacyRequestKind, number>>();

  return (
    <AdminPage nav="privacy-requests" title="คำขอข้อมูลส่วนบุคคล" description="คำขอแก้ไขและลบข้อมูลที่นักศึกษาส่งจากหน้าโปรไฟล์"
      pendingRequests={pending && pending.correction + pending.erasure}>
      <AdminViewChips<PrivacyRequestKind> label="ประเภทคำขอ" value={query.kind} onChange={(kind) => setQuery({ kind, status: "PENDING", page: 1 })}
        options={[
          { value: "correction", label: `ขอแก้ไข${pending?.correction ? ` (${pending.correction})` : ""}` },
          { value: "erasure", label: `ขอลบ${pending?.erasure ? ` (${pending.erasure})` : ""}` },
        ]} />
      <RequestList key={query.kind} query={query} onQuery={setQuery} onPending={setPending} />
    </AdminPage>
  );
}

type Query = { kind: PrivacyRequestKind; status: PrivacyRequestStatus; page: number };

function RequestList({ query, onQuery, onPending }: {
  query: Query; onQuery: (query: Query) => void; onPending: (pending: Record<PrivacyRequestKind, number>) => void;
}) {
  const { kind, status, page } = query;
  const [data, setData] = useState<RequestPage | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState("");
  const [decisionError, setDecisionError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void api.get<RequestPage>(ADMIN_PRIVACY_REQUESTS_URL, { params: { kind, status, page }, signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        setData(response.data);
        onPending(response.data.pending);
        setLoading(false);
      })
      .catch((loadError) => {
        if (controller.signal.aborted) return;
        setData(null);
        setError(getApiErrorMessage(loadError, "โหลดคำขอไม่สำเร็จ"));
        setLoading(false);
      });
    return () => controller.abort();
  }, [attempt, kind, onPending, page, status]);

  const decide = (request: AdminRequest, next: Decision["status"]) => {
    setReason("");
    setDecisionError("");
    setDecision({ request, status: next });
  };

  const submit = async () => {
    if (!decision || saving) return;
    const input = privacyReasonSchema.safeParse(reason);
    if (decision.status === "REJECTED" && !input.success) {
      setDecisionError("กรุณาระบุเหตุผล ไม่เกิน 500 ตัวอักษร");
      return;
    }
    setSaving(true);
    setDecisionError("");
    try {
      const { data: result } = await api.patch<{ filesPending: boolean }>(`${ADMIN_PRIVACY_REQUESTS_URL}/${kind}/${decision.request.id}`, {
        status: decision.status, ...(decision.status === "REJECTED" ? { reason: input.data } : {}),
      });
      setNotice(decision.status === "REJECTED" ? "แจ้งผลไม่อนุมัติแล้ว" : kind === "correction" ? "ปิดคำขอและแจ้งนักศึกษาแล้ว"
        : result.filesPending ? "ลบบัญชีแล้ว ระบบจะลบไฟล์ที่เหลือให้ภายหลัง" : "ลบข้อมูลแล้ว");
      setDecision(null);
      if (page === 1) setAttempt((value) => value + 1);
      else onQuery({ ...query, page: 1 });
    } catch (saveError) {
      setDecisionError(getApiErrorMessage(saveError, "บันทึกผลไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setSaving(false);
    }
  };

  const name = decision?.request.student?.name ?? "นักศึกษา";
  const dialog = decision?.status === "REJECTED"
    ? { title: "ไม่อนุมัติคำขอนี้?", description: `${name} จะเห็นเหตุผลในหน้าโปรไฟล์`, confirm: "ไม่อนุมัติ" }
    : kind === "correction"
      ? { title: "แก้ไขข้อมูลเรียบร้อยแล้ว?", description: `ปุ่มนี้แจ้ง ${name} ว่าดำเนินการแล้ว ส่วนตัวข้อมูลให้แก้ที่เมนูจัดการนักศึกษาก่อน`, confirm: "แจ้งว่าดำเนินการแล้ว" }
      : { title: "ลบข้อมูลถาวร?", description: `บัญชี ผลประเมิน และประวัติการดูแลของ ${name} จะถูกลบทั้งหมดและกู้คืนจากระบบไม่ได้`, confirm: "ลบข้อมูลถาวร" };

  return (
    <>
      <RosterTableCard toolbar={
        <RosterSelectFilter value={status} aria-label="กรองสถานะคำขอ"
          onChange={(value) => onQuery({ kind, status: value as PrivacyRequestStatus, page: 1 })}>
          {statuses.map((value) => <option key={value} value={value}>{privacyStatusLabel(kind, value)}</option>)}
        </RosterSelectFilter>
      }>
        {error ? (
          <div className="space-y-3 p-4">
            <InlineAlert>{error}</InlineAlert>
            <button type="button" className={UI_BUTTON_SECONDARY} onClick={() => setAttempt((value) => value + 1)}>ลองใหม่</button>
          </div>
        ) : !data ? <InlineLoader variant="table" flush label="กำลังโหลดคำขอ" /> : (
          <>
            <RecordTable
              label="คำขอข้อมูลส่วนบุคคล" items={data.requests} rowKey={({ id }) => id} busy={loading} actionsWidth="26%"
              emptyMessage={status === "PENDING" ? "ไม่มีคำขอที่รอดำเนินการ" : "ไม่มีคำขอในสถานะนี้"}
              columns={[
                { key: "student", label: "นักศึกษา", width: "24%", render: (request) => <RosterPersonCell name={request.student?.name ?? "ลบบัญชีแล้ว"} meta={request.student?.studentId ?? undefined} /> },
                { key: "reason", label: "รายละเอียด", width: "32%", render: (request) => (
                  <>
                    <p className="whitespace-pre-wrap">{request.reason || "-"}</p>
                    {request.reviewReason ? <p className="mt-1 whitespace-pre-wrap text-xs">เหตุผลที่ไม่อนุมัติ: {request.reviewReason}</p> : null}
                    {request.filesPending ? <p className="mt-1 text-xs">กำลังรอลบไฟล์รูปโปรไฟล์</p> : null}
                  </>
                ) },
                { key: "status", label: "สถานะ", width: "18%", render: (request) => (
                  <>
                    <span className={`${STATUS_BADGE_COMPACT} ${PRIVACY_STATUS_STYLES[request.status]}`}>{privacyStatusLabel(kind, request.status)}</span>
                    <p className="mt-1 text-xs text-slate-600">{request.reviewedAt ? `พิจารณา ${formatThaiDate(request.reviewedAt)}` : `ส่งเมื่อ ${formatThaiDate(request.createdAt)}`}</p>
                  </>
                ) },
              ]}
              actions={(request) => status !== "PENDING" ? null : (
                <>
                  <button type="button" className={UI_ACTION_SECONDARY_COMPACT} onClick={() => decide(request, "REJECTED")}>ไม่อนุมัติ</button>
                  <button type="button" className={kind === "erasure" ? UI_ACTION_DANGER_COMPACT : UI_ACTION_PRIMARY_COMPACT} onClick={() => decide(request, "APPROVED")}>
                    {kind === "erasure" ? "อนุมัติการลบ" : "ดำเนินการแล้ว"}
                  </button>
                </>
              )}
            />
            {data.total ? <ListPaginationFooter total={data.total} currentPage={data.page} pending={loading}
              rangeStart={(data.page - 1) * data.pageSize + 1} rangeEnd={(data.page - 1) * data.pageSize + data.requests.length}
              canGoPrev={data.page > 1} canGoNext={data.page * data.pageSize < data.total}
              onPrev={() => onQuery({ ...query, page: page - 1 })} onNext={() => onQuery({ ...query, page: page + 1 })} /> : null}
          </>
        )}
      </RosterTableCard>

      <ConfirmDialog open={!!decision} loading={saving} focusCancel={decision?.status === "APPROVED"} tone={decision?.status === "APPROVED" && kind === "correction" ? "primary" : "danger"}
        title={dialog.title} description={dialog.description} confirmLabel={dialog.confirm}
        onCancel={() => setDecision(null)} onConfirm={() => void submit()}>
        {decision?.status === "REJECTED" ? (
          <div className="space-y-1.5">
            <label htmlFor="privacy-review-reason" className="block text-sm font-semibold text-slate-900">เหตุผล</label>
            <textarea id="privacy-review-reason" rows={3} maxLength={500} required value={reason} disabled={saving} data-dialog-initial-focus=""
              className="w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900 focus:border-[#0057A8] focus:outline-none focus:ring-2 focus:ring-[#0057A8]/30"
              aria-invalid={!!decisionError} aria-describedby={decisionError ? "privacy-review-error" : undefined}
              onChange={(event) => { setReason(event.target.value); setDecisionError(""); }} />
          </div>
        ) : null}
        {decisionError ? <div id="privacy-review-error" className="mt-3"><InlineAlert>{decisionError}</InlineAlert></div> : null}
      </ConfirmDialog>
      <RoleToast open={!!notice} title={notice} onClose={() => setNotice("")} />
    </>
  );
}
