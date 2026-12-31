"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { AdminPage } from "@/components/admin/admin-page";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RoleToast } from "@/components/role-toast";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader } from "@/components/ui/page-loader";
import { RosterSelectFilter, RosterTableCard } from "@/components/ui/roster-table";
import {
  ACCESS_ROLES, accessApprovalSchema, accessRequestCode, ADMIN_ACCESS_REQUESTS_URL, studentIdFromRequest,
  type AccessRequest, type AccessRequestStatus, type AccessRole,
} from "@/lib/access-requests";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { PRIVACY_STATUS_STYLES, privacyReasonSchema } from "@/lib/privacy-requests";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { formatThaiDate } from "@/lib/student-dashboard";
import { formatStudentIdInput } from "@/lib/student-id";
import { STUDY_YEAR_OPTIONS } from "@/lib/study-year";
import {
  UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_BUTTON_SECONDARY, UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY,
} from "@/lib/ui-classes";

type RequestPage = { pending: number; total: number; page: number; pageSize: number; requests: AccessRequest[] };
type Query = { status: AccessRequestStatus; page: number };

const STATUS_LABELS: Record<AccessRequestStatus, string> = { PENDING: "รออนุมัติ", APPROVED: "อนุมัติแล้ว", REJECTED: "ไม่อนุมัติ" };
const statuses = Object.keys(STATUS_LABELS) as AccessRequestStatus[];
const fieldClass = "mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0057A8] focus:outline-none focus:ring-2 focus:ring-[#0057A8]/30";
const labelClass = "block text-sm font-semibold text-slate-900";
const requestName = (request: AccessRequest) => request.name ?? request.email ?? accessRequestCode(request) ?? "ไม่ทราบชื่อ";

export default function AccessRequestsPage() {
  const [query, setQuery] = useState<Query>({ status: "PENDING", page: 1 });
  const [data, setData] = useState<RequestPage | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [approving, setApproving] = useState<AccessRequest | null>(null);
  const [rejecting, setRejecting] = useState<AccessRequest | null>(null);
  const [notice, setNotice] = useState("");
  const { status, page } = query;

  return (
    <AdminPage nav="access-requests" title="คำขอเข้าใช้ระบบ" description="คนที่เข้าด้วย KKU SSO แล้วแต่ยังไม่มีบัญชีใน NU CARE" pendingRequests={data?.pending}>
      <RequestLoader query={query} attempt={attempt} onLoading={setLoading} onError={setError} onData={setData} />
      <RosterTableCard toolbar={
        <RosterSelectFilter value={status} aria-label="กรองสถานะคำขอ" onChange={(value) => setQuery({ status: value as AccessRequestStatus, page: 1 })}>
          {statuses.map((value) => <option key={value} value={value}>{STATUS_LABELS[value]}</option>)}
        </RosterSelectFilter>
      }>
        {error ? (
          <div className="space-y-3 p-4">
            <InlineAlert>{error}</InlineAlert>
            <button type="button" className={UI_BUTTON_SECONDARY} onClick={() => setAttempt((value) => value + 1)}>ลองใหม่</button>
          </div>
        ) : !data ? <InlineLoader variant="table" flush label="กำลังโหลดคำขอ" /> : !data.requests.length ? (
          <p className="px-4 py-12 text-center text-sm text-slate-600">{status === "PENDING" ? "ไม่มีคนรออนุมัติ" : "ไม่มีคำขอในสถานะนี้"}</p>
        ) : (
          <>
            <ul className={`divide-y divide-slate-100 transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
              {data.requests.map((request) => (
                <li key={request.id} className="grid gap-x-6 gap-y-3 px-4 py-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] xl:px-6">
                  <div className="min-w-0">
                    <h2 className="font-semibold text-slate-950 [overflow-wrap:anywhere]">{requestName(request)}</h2>
                    <p className="mt-0.5 text-sm text-slate-600">ขอเมื่อ {formatThaiDate(request.createdAt)}</p>
                  </div>
                  <div className="min-w-0 space-y-0.5 text-sm leading-6 text-slate-800">
                    {accessRequestCode(request) ? <p className="tabular-nums">รหัส {accessRequestCode(request)}</p> : null}
                    {request.email ? <p className="[overflow-wrap:anywhere]">{request.email}</p> : null}
                    {request.reviewReason ? <p className="text-slate-700 [overflow-wrap:anywhere]">เหตุผลที่ไม่อนุมัติ: {request.reviewReason}</p> : null}
                  </div>
                  <div className="flex flex-nowrap items-center gap-2 self-start lg:justify-end">
                    {request.status === "PENDING" ? (
                      <button type="button" className={`${UI_ACTION_SECONDARY_COMPACT} min-h-10`} onClick={() => setRejecting(request)}>ไม่อนุมัติ</button>
                    ) : (
                      <div className="text-sm text-slate-600 lg:text-right">
                        <span className={`${STATUS_BADGE_COMPACT} ${PRIVACY_STATUS_STYLES[request.status]}`}>{STATUS_LABELS[request.status]}</span>
                        {request.reviewedAt ? <p className="mt-1">{formatThaiDate(request.reviewedAt)}</p> : null}
                      </div>
                    )}
                    {request.status !== "APPROVED" ? (
                      <button type="button" className={`${request.status === "PENDING" ? UI_ACTION_PRIMARY_COMPACT : UI_ACTION_SECONDARY_COMPACT} min-h-10`} onClick={() => setApproving(request)}>
                        {request.status === "PENDING" ? "อนุมัติ" : "เปลี่ยนเป็นอนุมัติ"}
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
            <ListPaginationFooter total={data.total} currentPage={data.page} pending={loading}
              rangeStart={(data.page - 1) * data.pageSize + 1} rangeEnd={(data.page - 1) * data.pageSize + data.requests.length}
              canGoPrev={data.page > 1} canGoNext={data.page * data.pageSize < data.total}
              onPrev={() => setQuery({ status, page: page - 1 })} onNext={() => setQuery({ status, page: page + 1 })} />
          </>
        )}
      </RosterTableCard>

      {approving ? <ApproveDialog request={approving} onClose={() => setApproving(null)} onDone={() => {
        setApproving(null);
        setNotice("อนุมัติและสร้างบัญชีแล้ว");
        setQuery({ status, page: 1 });
        setAttempt((value) => value + 1);
      }} /> : null}
      {rejecting ? <RejectDialog request={rejecting} onClose={() => setRejecting(null)} onDone={() => {
        setRejecting(null);
        setNotice("บันทึกว่าไม่อนุมัติแล้ว");
        setQuery({ status, page: 1 });
        setAttempt((value) => value + 1);
      }} /> : null}
      <RoleToast open={!!notice} title={notice} onClose={() => setNotice("")} />
    </AdminPage>
  );
}

/** อยู่ใต้ AdminPage จึงเรียก API หลังตรวจสิทธิ์แล้วเท่านั้น */
function RequestLoader({ query: { status, page }, attempt, onLoading, onError, onData }: {
  query: Query; attempt: number; onLoading: (loading: boolean) => void; onError: (message: string) => void; onData: (data: RequestPage | null) => void;
}) {
  useEffect(() => {
    const controller = new AbortController();
    onLoading(true);
    onError("");
    void api.get<RequestPage>(ADMIN_ACCESS_REQUESTS_URL, { params: { status, page }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) onData(data); })
      .catch((loadError: unknown) => {
        if (controller.signal.aborted) return;
        onData(null);
        onError(getApiErrorMessage(loadError, "โหลดคำขอไม่สำเร็จ"));
      })
      .finally(() => { if (!controller.signal.aborted) onLoading(false); });
    return () => controller.abort();
  }, [attempt, onData, onError, onLoading, page, status]);
  return null;
}

type DecisionProps = { request: AccessRequest; onClose: () => void; onDone: () => void };

/** ส่งผลการพิจารณา คืนข้อความผิดพลาดเมื่อบันทึกไม่ได้ */
function useDecision(request: AccessRequest, onDone: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const submit = useCallback(async (body: Record<string, unknown>) => {
    setSaving(true);
    setError("");
    try {
      await api.patch(`${ADMIN_ACCESS_REQUESTS_URL}/${request.id}`, body);
      onDone();
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกผลไม่สำเร็จ กรุณาลองใหม่"));
      setSaving(false);
    }
  }, [onDone, request.id]);
  return { saving, error, setError, submit };
}

function ApproveDialog({ request, onClose, onDone }: DecisionProps) {
  const id = useId();
  const knownStudentId = studentIdFromRequest(request);
  const [form, setForm] = useState({
    role: (knownStudentId ? "STUDENT" : "") as AccessRole | "", name: request.name ?? "", studentId: knownStudentId, studyYear: "", section: "",
  });
  const { saving, error, setError, submit } = useDecision(request, onDone);
  const update = (change: Partial<typeof form>) => { setError(""); setForm((current) => ({ ...current, ...change })); };

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (!form.role) {
      setError("กรุณาเลือกบทบาท");
      return;
    }
    const input = accessApprovalSchema.safeParse(form);
    if (!input.success) {
      const issue = input.error.issues[0];
      // union คืนข้อผิดพลาดของทุกแบบ ใช้เฉพาะแบบที่ตรงกับบทบาทที่เลือก
      const nested = issue.code === "invalid_union" ? issue.errors.find((issues) => !issues.some(({ path }) => path[0] === "role"))?.[0] : issue;
      setError(nested?.message ?? "กรุณาตรวจข้อมูลที่กรอก");
      return;
    }
    void submit({ status: "APPROVED", ...input.data });
  };

  return (
    <AppDialogShell labelledBy={`${id}-title`} panelClassName="max-w-lg" onEscape={saving ? undefined : onClose}>
      <AppDialogHeader titleId={`${id}-title`} title="อนุมัติและสร้างบัญชี" subtitle={[accessRequestCode(request), request.email].filter(Boolean).join(" · ")} onClose={onClose} busy={saving} />
      <form noValidate onSubmit={save} className="flex min-h-0 flex-1 flex-col">
        <fieldset disabled={saving} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          <div>
            <label htmlFor={`${id}-role`} className={labelClass}>บทบาท</label>
            <select id={`${id}-role`} className={fieldClass} value={form.role} data-dialog-initial-focus="" onChange={(event) => update({ role: event.target.value as AccessRole })}>
              <option value="" disabled>เลือกบทบาท</option>
              {ACCESS_ROLES.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-name`} className={labelClass}>ชื่อ-นามสกุล</label>
            <input id={`${id}-name`} className={fieldClass} value={form.name} maxLength={120} autoComplete="off" onChange={(event) => update({ name: event.target.value })} />
          </div>
          {form.role === "STUDENT" ? (
            <>
              <div>
                <label htmlFor={`${id}-student-id`} className={labelClass}>รหัสนักศึกษา</label>
                <input id={`${id}-student-id`} className={fieldClass} value={form.studentId} inputMode="numeric" autoComplete="off" placeholder="เช่น 663380595-6"
                  onChange={(event) => update({ studentId: formatStudentIdInput(event.target.value) })} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor={`${id}-year`} className={labelClass}>ชั้นปี</label>
                  <select id={`${id}-year`} className={fieldClass} value={form.studyYear} onChange={(event) => update({ studyYear: event.target.value })}>
                    <option value="" disabled>เลือกชั้นปี</option>
                    {STUDY_YEAR_OPTIONS.map((year) => <option key={year} value={year}>ปี {year}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor={`${id}-section`} className={labelClass}>เซค</label>
                  <input id={`${id}-section`} className={fieldClass} value={form.section} maxLength={50} autoComplete="off" onChange={(event) => update({ section: event.target.value })} />
                </div>
              </div>
            </>
          ) : null}
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </fieldset>
        <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-200 bg-slate-50 p-5 sm:flex-row">
          <button type="button" className={UI_DIALOG_CANCEL} disabled={saving} onClick={onClose}>ยกเลิก</button>
          <button type="submit" className={UI_DIALOG_PRIMARY} disabled={saving}><ConfirmSubmitLabel busy={saving}>อนุมัติ</ConfirmSubmitLabel></button>
        </div>
      </form>
    </AppDialogShell>
  );
}

function RejectDialog({ request, onClose, onDone }: DecisionProps) {
  const id = useId();
  const [reason, setReason] = useState("");
  const { saving, error, setError, submit } = useDecision(request, onDone);

  const confirm = () => {
    const input = privacyReasonSchema.safeParse(reason);
    if (input.success) void submit({ status: "REJECTED", reason: input.data });
    else setError("กรุณาระบุเหตุผล ไม่เกิน 500 ตัวอักษร");
  };

  return (
    <ConfirmDialog open loading={saving} title="ไม่อนุมัติคำขอนี้?" confirmLabel="ไม่อนุมัติ" onCancel={onClose} onConfirm={confirm}
      description={`${requestName(request)} จะเข้าระบบไม่ได้ คุณเปลี่ยนเป็นอนุมัติภายหลังได้`}>
      <label htmlFor={`${id}-reason`} className={labelClass}>เหตุผล (เห็นเฉพาะผู้ดูแลระบบ)</label>
      <textarea id={`${id}-reason`} rows={3} maxLength={500} value={reason} disabled={saving} data-dialog-initial-focus=""
        className={`${fieldClass} py-3`} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => { setReason(event.target.value); setError(""); }} />
      {error ? <div id={`${id}-error`} className="mt-3"><InlineAlert>{error}</InlineAlert></div> : null}
    </ConfirmDialog>
  );
}
