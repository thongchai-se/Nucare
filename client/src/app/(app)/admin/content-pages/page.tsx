"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { AdminPage } from "@/components/admin/admin-page";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ContentPageBody } from "@/components/content-page-body";
import { RoleToast } from "@/components/role-toast";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import {
  CONTENT_PAGES_URL, contentPageHref, contentPageSchema, emptyContentPage, PAGE_KINDS, type AdminContentPage, type ContentPageDraft, type ContentPageKind,
} from "@/lib/content-pages";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import {
  UI_ACTION_SECONDARY_COMPACT, UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY, UI_STATUS_DONE, UI_STATUS_NEUTRAL,
} from "@/lib/ui-classes";

const FIELD = "mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-[#0057A8] focus:outline-none focus:ring-2 focus:ring-[#0057A8]/30 disabled:bg-slate-50";
const LABEL = "block text-sm font-semibold text-slate-900";
const HINT = "mt-1.5 text-sm leading-6 text-slate-600";

export default function ContentPagesPage() {
  return (
    <AdminPage nav="content-pages" title="หน้าเว็บไซต์" description="เขียนหน้าหลักสูตรและหน้าข้อมูลที่ทุกคนเปิดอ่านได้โดยไม่ต้องเข้าสู่ระบบ">
      <ContentPages />
    </AdminPage>
  );
}

function ContentPages() {
  const [pages, setPages] = useState<AdminContentPage[] | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<AdminContentPage | "new" | null>(null);
  const [removing, setRemoving] = useState<AdminContentPage | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const { data } = await api.get<{ pages: AdminContentPage[] }>(CONTENT_PAGES_URL, { signal });
      setPages(data.pages);
      setError("");
    } catch (loadError) {
      if (!signal?.aborted) setError(getApiErrorMessage(loadError, "โหลดรายการหน้าไม่สำเร็จ"));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const remove = async () => {
    if (!removing || busy) return;
    setBusy(true);
    try {
      await api.delete(`${CONTENT_PAGES_URL}/${encodeURIComponent(removing.id)}`);
      setNotice("ลบหน้าแล้ว");
    } catch (removeError) {
      setError(getApiErrorMessage(removeError, "ลบหน้าไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setBusy(false);
      setRemoving(null);
      await load();
    }
  };

  return (
    <>
      <section aria-label="รายการหน้า" className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-slate-950">หน้าทั้งหมด{pages?.length ? ` (${pages.length.toLocaleString("th-TH")})` : ""}</h2>
          <button type="button" onClick={() => setEditing("new")} className={UI_BUTTON_PRIMARY}><Plus className="size-4" aria-hidden />เพิ่มหน้า</button>
        </div>
        {error ? (
          <div className="space-y-3 p-5"><InlineAlert>{error}</InlineAlert><button type="button" className={UI_BUTTON_SECONDARY} onClick={() => void load()}>ลองใหม่</button></div>
        ) : null}
        {!pages ? error ? null : <InlineLoader variant="table" flush rows={3} label="กำลังโหลดรายการหน้า" /> : !pages.length ? (
          <p className="px-5 py-10 text-center text-sm text-slate-600">ยังไม่มีหน้า กด “เพิ่มหน้า” เพื่อเริ่มเขียน</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {pages.map((page) => (
              <li key={page.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 sm:px-6">
                <div className="min-w-0 flex-[1_1_16rem]">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-slate-950 [overflow-wrap:anywhere]">{page.title}</h3>
                    <span className={`${STATUS_BADGE_COMPACT} ${page.isPublished ? UI_STATUS_DONE : UI_STATUS_NEUTRAL}`}>{page.isPublished ? "เผยแพร่" : "ฉบับร่าง"}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600 [overflow-wrap:anywhere]">{PAGE_KINDS[page.kind].label} · {contentPageHref(page)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {page.isPublished ? (
                    <a href={contentPageHref(page)} target="_blank" rel="noreferrer" className={UI_ACTION_SECONDARY_COMPACT} aria-label={`เปิดดู ${page.title} ในแท็บใหม่`}><ExternalLink className="size-3.5" aria-hidden />เปิดดู</a>
                  ) : null}
                  <button type="button" onClick={() => setEditing(page)} className={UI_ACTION_SECONDARY_COMPACT} aria-label={`แก้ไข ${page.title}`}><Pencil className="size-3.5" aria-hidden />แก้ไข</button>
                  <button type="button" onClick={() => setRemoving(page)} className={UI_ACTION_SECONDARY_COMPACT} aria-label={`ลบ ${page.title}`}><Trash2 className="size-3.5" aria-hidden />ลบ</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {editing ? (
        <ContentPageDialog page={editing === "new" ? null : editing} onClose={() => setEditing(null)}
          onSaved={(message) => { setEditing(null); setNotice(message); void load(); }} />
      ) : null}
      <ConfirmDialog open={!!removing} loading={busy} title={`ลบ “${removing?.title ?? ""}”?`} description="ลิงก์ของหน้านี้จะเปิดไม่ได้ และกู้คืนไม่ได้" confirmLabel="ลบหน้า"
        onCancel={() => setRemoving(null)} onConfirm={() => void remove()} />
      <RoleToast open={!!notice} title={notice} onClose={() => setNotice("")} />
    </>
  );
}

function ContentPageDialog({ page, onClose, onSaved }: { page: AdminContentPage | null; onClose: () => void; onSaved: (message: string) => void }) {
  const id = useId();
  const [draft, setDraft] = useState<ContentPageDraft>(() => page ? {
    kind: page.kind, title: page.title, slug: page.slug, summary: page.summary, body: page.body, metaTitle: page.metaTitle,
    metaDescription: page.metaDescription, isPublished: page.isPublished, sortOrder: page.sortOrder,
  } : emptyContentPage());
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const update = (change: Partial<ContentPageDraft>) => {
    setError("");
    setDraft((current) => ({ ...current, ...change }));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const parsed = contentPageSchema.safeParse(draft);
    if (!parsed.success) {
      setError(parsed.error.issues[0]!.message);
      return;
    }
    setSaving(true);
    try {
      if (page) await api.put(`${CONTENT_PAGES_URL}/${encodeURIComponent(page.id)}`, { ...parsed.data, updatedAt: page.updatedAt });
      else await api.post(CONTENT_PAGES_URL, parsed.data);
      onSaved(parsed.data.isPublished ? "เผยแพร่หน้าแล้ว" : "บันทึกฉบับร่างแล้ว");
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ ข้อความยังอยู่ครบ กรุณาลองใหม่"));
      setSaving(false);
    }
  };

  return (
    <AppDialogShell labelledBy={`${id}-dialog`} onEscape={saving ? undefined : onClose} panelClassName="max-w-3xl">
      <AppDialogHeader titleId={`${id}-dialog`} title={page ? "แก้ไขหน้า" : "เพิ่มหน้า"} onClose={onClose} busy={saving} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <fieldset disabled={saving} className="min-h-0 min-w-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_12rem]">
            <div>
              <label htmlFor={`${id}-title`} className={LABEL}>ชื่อหน้า</label>
              <input id={`${id}-title`} value={draft.title} maxLength={120} onChange={(event) => update({ title: event.target.value })} className={FIELD} />
            </div>
            <div>
              <label htmlFor={`${id}-kind`} className={LABEL}>ประเภท</label>
              <select id={`${id}-kind`} value={draft.kind} onChange={(event) => update({ kind: event.target.value as ContentPageKind })} className={FIELD}>
                {Object.entries(PAGE_KINDS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor={`${id}-slug`} className={LABEL}>ลิงก์ของหน้า</label>
            <div className="mt-1.5 flex min-h-11 min-w-0 items-stretch rounded-xl border border-slate-300 bg-slate-50 focus-within:border-[#0057A8] focus-within:ring-2 focus-within:ring-[#0057A8]/30">
              <span className="flex shrink-0 items-center border-r border-slate-300 px-3 text-sm text-slate-700">{PAGE_KINDS[draft.kind].path}/</span>
              <input id={`${id}-slug`} value={draft.slug} maxLength={80} autoCapitalize="none" spellCheck={false} placeholder="nursing-4-years" aria-describedby={`${id}-slug-hint`}
                onChange={(event) => update({ slug: event.target.value.toLowerCase().replace(/[\s_]+/g, "-") })}
                className="min-w-0 flex-1 rounded-r-[0.6875rem] bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none" />
            </div>
            <p id={`${id}-slug-hint`} className={HINT}>{page?.isPublished ? "เปลี่ยนลิงก์แล้ว ลิงก์เดิมที่เคยส่งต่อจะเปิดไม่ได้" : "ใช้ a-z ตัวเลข และขีดกลาง"}</p>
          </div>
          <div>
            <label htmlFor={`${id}-summary`} className={LABEL}>คำอธิบายสั้น <span className="font-normal text-slate-600">(ไม่บังคับ)</span></label>
            <textarea id={`${id}-summary`} rows={2} value={draft.summary} maxLength={300} onChange={(event) => update({ summary: event.target.value })} className={FIELD} />
          </div>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={`${id}-body`} className={LABEL}>เนื้อหา</label>
              <button type="button" aria-pressed={preview} disabled={!draft.body.trim()} onClick={() => setPreview((value) => !value)} className={UI_ACTION_SECONDARY_COMPACT}>{preview ? "กลับไปเขียน" : "ดูตัวอย่าง"}</button>
            </div>
            {preview ? (
              <div className="mt-1.5 min-h-40 rounded-xl border border-slate-300 p-4"><ContentPageBody body={draft.body} /></div>
            ) : (
              <>
                <textarea id={`${id}-body`} rows={10} value={draft.body} maxLength={20_000} aria-describedby={`${id}-body-hint`} onChange={(event) => update({ body: event.target.value })} className={`${FIELD} leading-7`} />
                <p id={`${id}-body-hint`} className={HINT}>เว้นบรรทัดเพื่อขึ้นย่อหน้าใหม่ · ขึ้นต้นด้วย <b>## </b> เป็นหัวข้อ · ขึ้นต้นด้วย <b>- </b> เป็นรายการ</p>
              </>
            )}
          </div>
          <fieldset className="grid gap-4 border-t border-slate-200 pt-5">
            <legend className="float-left mb-1 w-full text-sm font-bold text-slate-900">ข้อความบน Google <span className="font-normal text-slate-600">(เว้นว่างไว้จะใช้ชื่อและคำอธิบายของหน้า)</span></legend>
            <div className="clear-both">
              <label htmlFor={`${id}-meta-title`} className={LABEL}>Meta Title</label>
              <input id={`${id}-meta-title`} value={draft.metaTitle} maxLength={70} placeholder={draft.title} onChange={(event) => update({ metaTitle: event.target.value })} className={FIELD} />
            </div>
            <div>
              <label htmlFor={`${id}-meta-description`} className={LABEL}>Meta Description</label>
              <textarea id={`${id}-meta-description`} rows={2} value={draft.metaDescription} maxLength={200} placeholder={draft.summary} onChange={(event) => update({ metaDescription: event.target.value })} className={FIELD} />
            </div>
          </fieldset>
          <div className="flex flex-wrap items-end justify-between gap-4 border-t border-slate-200 pt-5">
            <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-slate-900">
              <input type="checkbox" checked={draft.isPublished} onChange={(event) => update({ isPublished: event.target.checked })} className="size-5 accent-[#0057A8]" />
              เผยแพร่ให้ทุกคนเห็น
            </label>
            <div className="w-32">
              <label htmlFor={`${id}-order`} className={LABEL}>ลำดับที่แสดง</label>
              <input id={`${id}-order`} type="number" min={0} max={999} value={draft.sortOrder} onChange={(event) => update({ sortOrder: Math.min(999, Math.max(0, Math.trunc(Number(event.target.value)) || 0)) })} className={FIELD} />
            </div>
          </div>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </fieldset>
        <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
          <button type="button" onClick={onClose} disabled={saving} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
          <button type="submit" disabled={saving} className={UI_DIALOG_PRIMARY}><ConfirmSubmitLabel busy={saving}>{draft.isPublished ? "บันทึกและเผยแพร่" : "บันทึกฉบับร่าง"}</ConfirmSubmitLabel></button>
        </div>
      </form>
    </AppDialogShell>
  );
}
