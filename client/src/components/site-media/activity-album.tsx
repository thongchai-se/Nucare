"use client";

import { ImageFileInput } from "@/components/ui/image-file-input";
import { useCallback, useEffect, useId, useState } from "react";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/api-error";
import { readFileAsDataUrl } from "@/lib/site-media-api";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { InlineLoader } from "@/components/ui/page-loader";

type Photo = { id: number; caption: string };

export function ActivityAlbum({
  activityId,
  onClose,
  protectedPhotoIds = [],
}: {
  activityId: string;
  onClose?: () => void;
  protectedPhotoIds?: number[];
}) {
  const admin = Boolean(onClose);
  const protectedIds = new Set(protectedPhotoIds);
  const base = `/api/${admin ? "admin/" : ""}site-media/${encodeURIComponent(activityId)}/photos`;
  const heading = useId();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await api.get<{ photos: Photo[] }>(base, { signal });
    if (!signal?.aborted) setPhotos(response.data.photos);
  }, [base]);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch(err => {
      if (!controller.signal.aborted) setError(getApiErrorMessage(err, "โหลดภาพกิจกรรมไม่สำเร็จ"));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [load]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try { await action(); }
    catch (err) { setError(getApiErrorMessage(err, "บันทึกภาพไม่สำเร็จ")); }
    finally {
      try { await load(); } catch { setError("โหลดรายการภาพไม่สำเร็จ กรุณาเปิดกิจกรรมอีกครั้ง"); }
      setBusy(false);
    }
  };
  const upload = async (files: File[]) => {
    for (const [index, file] of files.entries()) {
      setNotice(`กำลังเพิ่มภาพ ${index + 1} จาก ${files.length}`);
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
        throw new Error(`${file.name} ต้องเป็น JPEG, PNG หรือ WebP ขนาดไม่เกิน 2 MB`);
      }
      await api.post(base, { imageDataUrl: await readFileAsDataUrl(file) });
    }
    setNotice("บันทึกภาพแล้ว");
  };

  const content = <>
    {admin && <div className="mb-4 space-y-2 text-sm font-medium text-slate-800">
      <p>เพิ่มภาพตามลำดับที่เลือก (JPEG, PNG หรือ WebP ไม่เกิน 2 MB ต่อภาพ)</p>
      <ImageFileInput multiple label="เลือกภาพเพื่อเพิ่มในอัลบั้ม" disabled={busy || loading} onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) void run(() => upload(files));
        }} />
    </div>}
    {notice && !error && <p role="status" className="mb-2 text-sm text-slate-600">{notice}</p>}
    {error && <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>}
    {loading && <InlineLoader variant="media" label="กำลังโหลดภาพกิจกรรม" />}
    {photos.filter((photo) => admin || !protectedIds.has(photo.id)).map((photo, index) => (
      <figure key={photo.id} className={admin ? "space-y-2 border-t border-slate-200 py-4" : "mx-auto mb-6 max-w-3xl"}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`${base}/${photo.id}`} loading="lazy" alt={photo.caption || `ภาพกิจกรรมที่ ${index + 1}`}
          className={admin ? "h-32 max-w-full rounded object-contain" : "mx-auto h-auto max-w-full"} />
        {admin ? <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
          event.preventDefault();
          const caption = String(new FormData(event.currentTarget).get("caption") || "");
          void run(async () => {
            await api.patch(`${base}/${photo.id}`, { caption });
            setNotice("บันทึกคำบรรยายแล้ว");
          });
        }}>
          <label className="min-w-0 flex-1 text-sm">คำบรรยายภาพ {index + 1}
            <input name="caption" defaultValue={photo.caption} maxLength={200} disabled={busy}
              className="mt-1 block w-full rounded border border-slate-300 px-3 py-2" />
          </label>
          <button disabled={busy} className="rounded border border-slate-300 px-3 py-2 text-sm">บันทึกคำบรรยาย</button>
          {protectedIds.has(photo.id) ? (
            <span className="text-xs text-slate-600">ภาพนี้อยู่ในเนื้อหากิจกรรม</span>
          ) : (
            <button type="button" disabled={busy} className="rounded px-3 py-2 text-sm text-red-700"
              onClick={() => { if (window.confirm(`ลบภาพที่ ${index + 1} ออกจากกิจกรรมนี้?`)) void run(async () => {
                await api.delete(`${base}/${photo.id}`);
                setNotice("ลบภาพแล้ว");
              }); }}>ลบภาพ</button>
          )}
        </form> : photo.caption && <figcaption className="mt-2 break-words text-center text-sm text-slate-600">{photo.caption}</figcaption>}
      </figure>
    ))}
  </>;
  if (!onClose) return <div className="px-4 sm:px-6">{content}</div>;
  return <AppDialogShell labelledBy={heading} onEscape={busy ? undefined : onClose} panelClassName="max-w-2xl">
    <AppDialogHeader titleId={heading} title="ภาพประกอบกิจกรรม" onClose={onClose} busy={busy} />
    <div className="min-h-0 overflow-y-auto p-4 sm:p-6">{content}</div>
  </AppDialogShell>;
}
