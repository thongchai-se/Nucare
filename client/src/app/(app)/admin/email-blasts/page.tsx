"use client";

import { RecordTable } from "@/components/ui/record-table";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Send } from "lucide-react";
import { SETTINGS_INPUT, SETTINGS_LABEL, SettingsCard, SettingsField } from "@/components/admin/settings-card";
import { AdminPage } from "@/components/admin/admin-page";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RoleToast } from "@/components/role-toast";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader } from "@/components/ui/page-loader";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { useConsultationPolling } from "@/hooks/use-consultation-polling";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { EMAIL_AUDIENCES, EMAIL_BLASTS_URL, emailAudienceLabel, emailBlastBadge, emailBlastDraftSchema, type EmailBlastPage } from "@/lib/email-blasts";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY } from "@/lib/ui-classes";

const PROGRESS_POLL_MS = 3_000;
const emptyDraft = { audience: "", subject: "", body: "" };
const when = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short" });
const count = (value: number) => value.toLocaleString("th-TH");

export default function EmailBlastsPage() {
  return (
    <AdminPage nav="email-blasts" title="ส่งอีเมลประกาศ" description="ส่งข้อความเดียวกันถึงหลายคน แต่ละคนได้รับแยกฉบับและไม่เห็นอีเมลของกัน">
      <EmailBlasts />
    </AdminPage>
  );
}

function EmailBlasts() {
  const nameOrYou = useNameOrYou();
  const [draft, setDraft] = useState(emptyDraft);
  const [recipients, setRecipients] = useState<{ audience: string; recipients: number; withoutEmail: number } | null>(null);
  const [formError, setFormError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [page, setPage] = useState(1);
  const [history, setHistory] = useState<EmailBlastPage | null>(null);
  const [historyError, setHistoryError] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const { data } = await api.get<EmailBlastPage>(EMAIL_BLASTS_URL, { params: { page }, signal });
      if (signal?.aborted) return false;
      setHistory(data);
      setHistoryError("");
      return true;
    } catch (error) {
      if (!signal?.aborted) setHistoryError(getApiErrorMessage(error, "โหลดประวัติการส่งไม่สำเร็จ"));
      return false;
    }
  }, [page]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
  useConsultationPolling(load, history?.blasts.some(({ status }) => status === "SENDING") ? PROGRESS_POLL_MS : null);

  const { audience } = draft;
  useEffect(() => {
    if (!audience) return;
    const controller = new AbortController();
    void api.get<{ recipients: number; withoutEmail: number }>(`${EMAIL_BLASTS_URL}/recipients`, { params: { audience }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setRecipients({ audience, ...data }); })
      .catch((error) => { if (!controller.signal.aborted) setFormError(getApiErrorMessage(error, "นับผู้รับไม่สำเร็จ กรุณาเลือกใหม่")); });
    return () => controller.abort();
  }, [audience]);

  const update = (change: Partial<typeof emptyDraft>) => {
    setFormError("");
    setDraft((current) => ({ ...current, ...change }));
  };
  const ready = recipients?.audience === audience ? recipients : null;
  const disabled = history?.emailEnabled === false;

  const review = () => {
    const input = emailBlastDraftSchema.safeParse(draft);
    if (!input.success) setFormError(input.error.issues[0].message);
    else if (!ready) setFormError("กำลังนับผู้รับ กรุณารอสักครู่");
    else if (!ready.recipients) setFormError("กลุ่มนี้ไม่มีผู้รับที่มีอีเมล");
    else setConfirming(true);
  };

  const send = async () => {
    if (sending) return;
    setSending(true);
    try {
      const { data } = await api.post<{ recipientCount: number }>(EMAIL_BLASTS_URL, emailBlastDraftSchema.parse(draft));
      setNotice(`เริ่มส่งถึง ${count(data.recipientCount)} คนแล้ว`);
      setDraft(emptyDraft);
      setRecipients(null);
      if (page === 1) await load();
      else setPage(1);
    } catch (error) {
      setFormError(getApiErrorMessage(error, "ส่งอีเมลไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setSending(false);
      setConfirming(false);
    }
  };

  return (
    <>
      <SettingsCard id="email-blast" title="เขียนอีเมล" error={formError} onSubmit={review}
        footer={<button type="submit" disabled={disabled || sending} className={`${UI_BUTTON_PRIMARY} w-full sm:w-auto`}><Send className="size-4" aria-hidden />ตรวจและส่ง</button>}>
        {disabled ? (
          <InlineAlert tone="warning" className="mb-5">
            ยังส่งไม่ได้เพราะยังไม่ได้ตั้งค่าอีเมล <Link href="/admin?view=settings&tab=email" className="font-semibold underline underline-offset-2">ไปตั้งค่าอีเมล</Link>
          </InlineAlert>
        ) : null}
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-x-8">
          <div>
            <label htmlFor="blast-audience" className={SETTINGS_LABEL}>ผู้รับ</label>
            <select id="blast-audience" value={audience} onChange={(event) => update({ audience: event.target.value })} aria-describedby="blast-audience-count" className={SETTINGS_INPUT}>
              <option value="" disabled>เลือกกลุ่มผู้รับ</option>
              {EMAIL_AUDIENCES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <p id="blast-audience-count" aria-live="polite" className="mt-1 text-sm leading-6 text-slate-700">
              {ready ? `ส่งได้ ${count(ready.recipients)} คน${ready.withoutEmail ? ` · อีก ${count(ready.withoutEmail)} คนไม่มีอีเมลในระบบ` : ""}` : "เลือกแล้วระบบจะนับจำนวนผู้รับให้"}
            </p>
          </div>
          <div className="space-y-5">
            <SettingsField id="blast-subject" label="หัวข้อ" value={draft.subject} maxLength={150} autoComplete="off" onChange={(subject) => update({ subject })} />
            <div>
              <label htmlFor="blast-body" className={SETTINGS_LABEL}>ข้อความ</label>
              <textarea id="blast-body" value={draft.body} maxLength={5000} rows={9} aria-describedby="blast-body-hint" className={`${SETTINGS_INPUT} leading-6`} onChange={(event) => update({ body: event.target.value })} />
              <p id="blast-body-hint" className="mt-1 text-sm leading-6 text-slate-600">ระบบต่อท้ายลิงก์เข้าสู่ระบบให้ ไม่ควรใส่ข้อมูลสุขภาพหรือชื่อนักศึกษา</p>
            </div>
          </div>
        </div>
      </SettingsCard>

      <section aria-labelledby="blast-history" className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <h2 id="blast-history" className="border-b border-slate-200 px-5 py-4 text-base font-semibold text-slate-950 sm:px-6">ประวัติการส่ง</h2>
        {historyError ? (
          <div className="space-y-3 p-5"><InlineAlert>{historyError}</InlineAlert><button type="button" className={UI_BUTTON_SECONDARY} onClick={() => void load()}>ลองใหม่</button></div>
        ) : null}
        {!history ? historyError ? null : <InlineLoader variant="table" flush rows={3} label="กำลังโหลดประวัติการส่ง" /> : (
          <RecordTable
            label="ประวัติการส่งอีเมล" items={history.blasts} rowKey={({ id }) => id} emptyMessage="ยังไม่เคยส่งอีเมลประกาศ"
            columns={[
              { key: "subject", label: "หัวข้อ", width: "44%", render: (blast) => (
                <>
                  <p className="font-medium text-slate-900">{blast.subject}</p>
                  <details className="mt-1 text-sm">
                    <summary className="w-fit cursor-pointer rounded text-xs font-semibold text-[#0057A8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0057A8]">ดูข้อความ</summary>
                    <p className="mt-2 max-w-[70ch] whitespace-pre-wrap leading-6 text-slate-800">{blast.body}</p>
                  </details>
                </>
              ) },
              { key: "audience", label: "ผู้รับ", width: "22%", render: (blast) => <>{emailAudienceLabel(blast.audience)}<p className="mt-1 text-xs text-slate-600">ส่งแล้ว {count(blast.sentCount)} จาก {count(blast.recipientCount)} คน{blast.failedCount ? ` · ไม่สำเร็จ ${count(blast.failedCount)}` : ""}</p></> },
              { key: "status", label: "สถานะ", width: "14%", render: (blast) => { const badge = emailBlastBadge(blast); return <span className={`${STATUS_BADGE_COMPACT} ${badge.className}`}>{badge.label}</span>; } },
              { key: "when", label: "วันเวลาที่ส่ง", width: "20%", render: (blast) => <>{when.format(new Date(blast.createdAt))}{blast.actorName ? <p className="mt-1 text-xs text-slate-600">โดย {nameOrYou(blast.actorName)}</p> : null}</> },
            ]}
          />
        )}
        {history?.total ? (
          <ListPaginationFooter total={history.total} currentPage={history.page}
            rangeStart={(history.page - 1) * history.pageSize + 1} rangeEnd={(history.page - 1) * history.pageSize + history.blasts.length}
            canGoPrev={history.page > 1} canGoNext={history.page * history.pageSize < history.total}
            onPrev={() => setPage(history.page - 1)} onNext={() => setPage(history.page + 1)} />
        ) : null}
      </section>

      <ConfirmDialog open={confirming} loading={sending} tone="primary" title={`ส่งถึง ${count(ready?.recipients ?? 0)} คน?`}
        description="เมื่อเริ่มส่งแล้วเรียกคืนไม่ได้" confirmLabel="ส่งอีเมล" onCancel={() => setConfirming(false)} onConfirm={() => void send()}>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-y border-slate-200 py-3 text-sm">
          <dt className="text-slate-600">ผู้รับ</dt><dd className="font-medium text-slate-900">{emailAudienceLabel(audience)}</dd>
          <dt className="text-slate-600">หัวข้อ</dt><dd className="font-medium text-slate-900 [overflow-wrap:anywhere]">{draft.subject.trim()}</dd>
        </dl>
      </ConfirmDialog>
      <RoleToast open={!!notice} title={notice} onClose={() => setNotice("")} />
    </>
  );
}
