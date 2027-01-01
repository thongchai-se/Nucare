"use client";

import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GripVertical, ImagePlus, Pencil, Trash2, Video } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RoleToast } from "@/components/role-toast";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { StaffModalOverlay } from "@/components/ui/staff-modal-overlay";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { SiteMediaArticleEditor } from "./site-media-article-editor";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/api-error";
import { getYoutubeEmbedId } from "@/lib/home-media";
import { listEditableMediaCategories } from "@/lib/media-category";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { UI_FILTER_CHIP, UI_PAGE_DESCRIPTION, UI_PAGE_TITLE, UI_STATUS_ACTIVE } from "@/lib/ui-classes";
import { invalidatePublicSiteMediaCache } from "@/hooks/use-public-site-media";
import {
  readSiteMediaArticle,
  validateMediaTitle,
  type SiteMediaArticle,
} from "@/lib/site-media-article";
import {
  readFileAsDataUrl,
  type SiteMediaItemDto,
  type SiteMediaSlot,
} from "@/lib/site-media-api";

export type SiteMediaSlotOption = {
  value: SiteMediaSlot;
  label: string;
  hint: string;
};

type FormState = {
  slot: SiteMediaSlot;
  title: string;
  altText: string;
  href: string;
  ctaLabel: string;
  tag: string;
  summary: string;
  articleContent: SiteMediaArticle | null;
  sortOrder: string;
  isActive: boolean;
  imageDataUrl: string;
  imagePreview: string;
};

const mediaItemNames: Record<SiteMediaSlot, string> = {
  HOME_HERO: "แบนเนอร์",
  HOME_GALLERY: "กิจกรรม",
  HOME_VIDEO: "คลิป",
  STUDENT_ACTIVITY: "กิจกรรมหน้านักศึกษา",
};

const emptyForm = (slot: SiteMediaSlot): FormState => ({
  slot,
  title: "",
  altText: "",
  href: "",
  ctaLabel: "",
  tag: "",
  summary: "",
  articleContent: null,
  sortOrder: "0",
  isActive: true,
  imageDataUrl: "",
  imagePreview: "",
});

type SiteMediaManagerProps = {
  apiBasePath: string;
  slots: SiteMediaSlotOption[];
  heading: string;
  description: string;
  /** บังคับช่องเดียว — ไม่แสดงตัวกรอง/ตัวเลือกช่อง */
  lockedSlot?: SiteMediaSlot;
  /** แสดงฟิลด์ลิงก์เมื่อกดภาพเสมอ (ใช้กับคารูเซลหน้านิสิต) */
  alwaysShowActivityFields?: boolean;
};

/** เพิ่ม แก้ไข ลบ และจัดลำดับสื่อประชาสัมพันธ์ */
export function SiteMediaManager({
  apiBasePath,
  slots,
  heading,
  description,
  lockedSlot,
  alwaysShowActivityFields = false,
}: SiteMediaManagerProps) {
  const defaultSlot = lockedSlot ?? slots[0]?.value ?? "STUDENT_ACTIVITY";
  const [slotFilter, setSlotFilter] = useState<SiteMediaSlot | "ALL">(lockedSlot ?? "ALL");
  const [items, setItems] = useState<SiteMediaItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedQuery, setLoadedQuery] = useState("");
  const [settledQuery, setSettledQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [imageError, setImageError] = useState("");
  const [articlePending, setArticlePending] = useState(false);
  const [articlePhotoLoadError, setArticlePhotoLoadError] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{
    tone: "success" | "error";
    title: string;
    description?: string;
  } | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [addingCategory, setAddingCategory] = useState(false);
  const articleEditorRef = useRef<HTMLDivElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm(defaultSlot));
  const [deleteTarget, setDeleteTarget] = useState<SiteMediaItemDto | null>(null);
  const [reorderMode, setReorderMode] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const itemsRef = useRef<SiteMediaItemDto[]>(items);
  const itemsBeforeDragRef = useRef<SiteMediaItemDto[] | null>(null);
  const dropCommittedRef = useRef(false);
  const listRequest = useRef<AbortController | null>(null);
  itemsRef.current = items;

  const activeSlotForReorder: SiteMediaSlot | null = lockedSlot ?? (slotFilter === "ALL" ? null : slotFilter);
  const query = activeSlotForReorder ? `${apiBasePath}?includeInactive=1&slot=${activeSlotForReorder}` : `${apiBasePath}?includeInactive=1`;
  const activeQuery = useRef(query);
  activeQuery.current = query;
  const showMediaPreview = settledQuery !== query && loadedQuery !== query;

  const loadItems = useCallback(async () => {
    if (activeQuery.current !== query) return;
    listRequest.current?.abort();
    const request = new AbortController();
    listRequest.current = request;
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get<{ items: SiteMediaItemDto[] }>(query, { signal: request.signal });
      if (request.signal.aborted) return;
      setItems(Array.isArray(data.items) ? data.items : []);
      setLoadedQuery(query);
    } catch (err) {
      if (!request.signal.aborted) setError(getApiErrorMessage(err, "โหลดรายการสื่อไม่สำเร็จ"));
    } finally {
      if (!request.signal.aborted) {
        setSettledQuery(query);
        setLoading(false);
      }
    }
  }, [query]);

  useEffect(() => {
    void loadItems();
    return () => listRequest.current?.abort();
  }, [loadItems]);

  useEffect(() => {
    setReorderMode(false);
  }, [activeSlotForReorder]);

  const groupedHint = useMemo(() => {
    if (lockedSlot) {
      return slots.find((entry) => entry.value === lockedSlot)?.hint ?? description;
    }
    const option = slots.find((entry) => entry.value === slotFilter);
    return option?.hint ?? description;
  }, [description, lockedSlot, slotFilter, slots]);

  const showActivityFields =
    alwaysShowActivityFields ||
    form.slot === "STUDENT_ACTIVITY" ||
    Boolean(editingId && items.find((entry) => entry.id === editingId)?.slot === "STUDENT_ACTIVITY");

  const isVideoSlot =
    form.slot === "HOME_VIDEO" ||
    Boolean(editingId && items.find((entry) => entry.id === editingId)?.slot === "HOME_VIDEO");
  const isGallerySlot = form.slot === "HOME_GALLERY";
  const canEditGallery = lockedSlot ? lockedSlot === "HOME_GALLERY" : slots.some(({ value }) => value === "HOME_GALLERY");
  const requiresTitle = form.slot === "STUDENT_ACTIVITY";
  const categoryOptions = useMemo(
    () => listEditableMediaCategories(items, form.slot, addingCategory ? "" : form.tag),
    [addingCategory, form.slot, form.tag, items],
  );
  const featuredVideoId = activeSlotForReorder === "HOME_VIDEO" && !loading && !error
    ? items.find((item) => item.slot === "HOME_VIDEO" && item.isActive)?.id
    : undefined;

  const youtubePreviewId = isVideoSlot ? getYoutubeEmbedId(form.href) : null;
  const youtubePreviewPoster = youtubePreviewId
    ? `https://i.ytimg.com/vi/${youtubePreviewId}/hqdefault.jpg`
    : null;

  const openCreate = () => {
    setImageError("");
    setAddingCategory(false);
    setSaveError("");
    const slot = lockedSlot ?? (slotFilter === "ALL" ? defaultSlot : slotFilter);
    setArticlePending(false);
    setArticlePhotoLoadError(false);
    setEditingId(null);
    setForm(emptyForm(slot));
    setEditorOpen(true);
  };

  const openEdit = (item: SiteMediaItemDto) => {
    setImageError("");
    setAddingCategory(false);
    setSaveError("");
    setArticlePending(item.slot === "HOME_GALLERY");
    setArticlePhotoLoadError(false);
    setEditingId(item.id);
    setForm({
      slot: item.slot,
      title: item.title,
      altText: item.altText,
      href: item.href ?? "",
      ctaLabel: item.ctaLabel ?? "",
      tag: item.tag ?? "",
      summary: item.summary ?? "",
      articleContent: item.articleContent ?? null,
      sortOrder: String(item.sortOrder),
      isActive: item.isActive,
      imageDataUrl: "",
      imagePreview: item.imageUrl,
    });
    setEditorOpen(true);
  };

  const onPickImage = async (file: File | null) => {
    setImageError("");
    if (!file) {
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setImageError("เลือกไฟล์รูปชนิด JPEG, PNG หรือ WebP");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setImageError("รูปนี้มีขนาดเกิน 2 MB กรุณาเลือกรูปที่เล็กกว่า");
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setForm((current) => ({
        ...current,
        imageDataUrl: dataUrl,
        imagePreview: dataUrl,
      }));
    } catch {
      setImageError("เปิดไฟล์รูปนี้ไม่ได้ กรุณาเลือกไฟล์ใหม่");
    }
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || articlePending || articlePhotoLoadError) return;
    setSaveError("");
    const title = validateMediaTitle(form.title, requiresTitle);
    if (!title.success) {
      setSaveError(title.error.issues[0].message);
      return;
    }
    if (isVideoSlot) {
      if (!form.href.trim() || !getYoutubeEmbedId(form.href)) {
        setSaveError("กรุณาใส่ลิงก์วิดีโอจาก YouTube หรือ youtu.be");
        return;
      }
    } else if (!editingId && !form.imageDataUrl) {
      setSaveError(isGallerySlot ? "กรุณาเลือกรูปปกกิจกรรมก่อนบันทึก" : "กรุณาเลือกรูปก่อนบันทึก");
      return;
    }

    setSaving(true);
    try {
      const slot = lockedSlot ?? form.slot;
      const payload = {
        title: title.data,
        altText: form.altText.trim(),
        ...(!isGallerySlot ? { href: form.href.trim() || null, ctaLabel: form.ctaLabel.trim() || null } : {}),
        tag: form.tag.trim() || null,
        ...(!isGallerySlot ? { summary: form.summary.trim() || null } : {}),
        ...(isGallerySlot && articleEditorRef.current
          ? { articleContent: readSiteMediaArticle(articleEditorRef.current) }
          : {}),
        isActive: form.isActive,
        ...(!isVideoSlot && form.imageDataUrl ? { imageDataUrl: form.imageDataUrl } : {}),
      };

      if (editingId) {
        const { data } = await api.put<{ item: SiteMediaItemDto }>(`${apiBasePath}/${editingId}`, payload);
        setItems((current) => current.map((item) => item.id === editingId ? data.item : item));
      } else {
        await api.post(apiBasePath, { slot, ...payload });
      }
      invalidatePublicSiteMediaCache(slot);
      setToast({
        tone: "success",
        title: `${editingId ? "บันทึก" : "เพิ่ม"}${mediaItemNames[slot]}แล้ว`,
        description: form.isActive ? undefined : "ยังไม่แสดงบนเว็บ เปิดการแสดงได้เมื่อพร้อม",
      });
      setEditorOpen(false);
      setArticlePhotoLoadError(false);
      await loadItems();
    } catch (err) {
      setSaveError(getApiErrorMessage(err, "กรุณาลองบันทึกอีกครั้ง"));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    try {
      await api.delete(`${apiBasePath}/${deleteTarget.id}`);
      invalidatePublicSiteMediaCache(deleteTarget.slot);
      setToast({
        tone: "success",
        title: `ลบ${mediaItemNames[deleteTarget.slot]}แล้ว`,
      });
      setDeleteTarget(null);
      await loadItems();
    } catch (err) {
      setToast({
        tone: "error",
        title: `ลบ${mediaItemNames[deleteTarget.slot]}ไม่สำเร็จ`,
        description: getApiErrorMessage(err, "กรุณาลองใหม่"),
      });
    }
  };

  const persistReorder = async (
    nextItems: SiteMediaItemDto[],
    previousItems: SiteMediaItemDto[],
    featureVideo = false,
  ) => {
    if (!activeSlotForReorder) {
      return;
    }
    const sameOrder =
      nextItems.length === previousItems.length &&
      nextItems.every((entry, index) => entry.id === previousItems[index]?.id);
    if (sameOrder) {
      return;
    }

    setReordering(true);
    try {
      const { data } = await api.put<{ items: SiteMediaItemDto[] }>(`${apiBasePath}/reorder`, {
        slot: activeSlotForReorder,
        orderedIds: nextItems.map((entry) => entry.id),
      });
      if (Array.isArray(data.items)) {
        setItems(data.items);
      }
      invalidatePublicSiteMediaCache(activeSlotForReorder);
      setToast({
        tone: "success",
        title: featureVideo ? "เปลี่ยนคลิปหน้าแรกแล้ว" : "บันทึกลำดับการแสดงแล้ว",
      });
    } catch (err) {
      setItems(previousItems);
      setToast({
        tone: "error",
        title: featureVideo ? "เปลี่ยนคลิปหน้าแรกไม่สำเร็จ" : "บันทึกลำดับการแสดงไม่สำเร็จ",
        description: getApiErrorMessage(err, "กรุณาลองอีกครั้ง"),
      });
    } finally {
      setReordering(false);
      setDraggingId(null);
      itemsBeforeDragRef.current = null;
      dropCommittedRef.current = false;
    }
  };

  /** เลื่อนการ์ดตามนิ้วตอนลาก (ฝั่ง UI อย่างเดียว ยังไม่ยิง API) */
  const previewMoveToIndex = (toIndex: number) => {
    if (!draggingId || reordering) {
      return;
    }
    setItems((current) => {
      const fromIndex = current.findIndex((entry) => entry.id === draggingId);
      if (fromIndex < 0 || fromIndex === toIndex) {
        return current;
      }
      const next = [...current];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <div className="ui-split-row flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className={UI_PAGE_TITLE}>{heading}</h1>
          <p className={UI_PAGE_DESCRIPTION}>{groupedHint}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!activeSlotForReorder || loadedQuery !== query || items.length < 2 || reordering || loading}
            onClick={() => setReorderMode((value) => !value)}
            className={`inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              reorderMode
                ? "border-rose-300 bg-rose-600 text-white hover:bg-rose-700"
                : "border-slate-200 bg-white text-slate-700 hover:border-blue-200 hover:text-blue-700"
            }`}
            title={
              activeSlotForReorder
                ? "เปิดโหมดลากจัดเรียงในช่องที่เลือก"
                : "เลือกช่องสื่อก่อน แล้วค่อยเปิดโหมดจัดเรียง"
            }
          >
            <GripVertical className="h-4 w-4" />
            {reorderMode ? "ปิดโหมดลาก" : "โหมดลากจัดเรียง"}
          </button>
          <button
            type="button"
            onClick={openCreate}
            disabled={reorderMode}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {(lockedSlot ?? slotFilter) === "HOME_VIDEO" ? (
              <Video className="h-4 w-4" />
            ) : (
              <ImagePlus className="h-4 w-4" />
            )}
            {(lockedSlot ?? slotFilter) === "HOME_VIDEO" ? "เพิ่มคลิป" : "เพิ่มภาพ"}
          </button>
        </div>
      </div>

      {reorderMode ? (
        <InlineAlert tone="warning">
          โหมดลากจัดเรียงเปิดอยู่ — ลากการ์ดในช่องนี้เพื่อเปลี่ยนลำดับ ระบบจะบันทึกเมื่อวางเท่านั้น
        </InlineAlert>
      ) : null}

      {!lockedSlot && slots.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          <FilterChip active={slotFilter === "ALL"} label="ทั้งหมด" disabled={reordering} onClick={() => setSlotFilter("ALL")} />
          {slots.map((option) => (
            <FilterChip
              key={option.value}
              active={slotFilter === option.value}
              label={option.label}
              disabled={reordering}
              onClick={() => setSlotFilter(option.value)}
            />
          ))}
        </div>
      ) : null}

      {settledQuery === query && error ? <InlineAlert>{error}</InlineAlert> : null}
      {loading && !showMediaPreview && <LoadingStatus />}

      {showMediaPreview ? (
        <InlineLoader variant="media" label="กำลังโหลดรายการ..." />
      ) : loadedQuery !== query ? null : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="text-sm font-bold text-slate-700">
            {(lockedSlot ?? slotFilter) === "HOME_VIDEO" ? "ยังไม่มีคลิปในช่องนี้" : "ยังไม่มีภาพในช่องนี้"}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {(lockedSlot ?? slotFilter) === "HOME_VIDEO"
              ? "กดเพิ่มคลิปแล้วแปะลิงก์ YouTube เพื่อแสดงบนหน้าแรก"
              : "กดเพิ่มภาพเพื่อแสดงบนหน้าเว็บ — ถ้ายังว่าง ระบบจะใช้ช่องว่างเดิม"}
          </p>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((item, index) => (
            <li
              key={item.id}
              draggable={reorderMode && !reordering}
              onDragStart={(event) => {
                if (!reorderMode) return;
                dropCommittedRef.current = false;
                itemsBeforeDragRef.current = items;
                setDraggingId(item.id);
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", item.id);
              }}
              onDragOver={(event) => {
                if (!reorderMode || !draggingId || reordering) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                previewMoveToIndex(index);
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (!reorderMode || reordering) return;
                dropCommittedRef.current = true;
                const previous = itemsBeforeDragRef.current ?? itemsRef.current;
                void persistReorder(itemsRef.current, previous);
              }}
              onDragEnd={() => {
                if (!dropCommittedRef.current && itemsBeforeDragRef.current) {
                  setItems(itemsBeforeDragRef.current);
                }
                setDraggingId(null);
                itemsBeforeDragRef.current = null;
                dropCommittedRef.current = false;
              }}
              className={`overflow-hidden rounded-2xl border bg-white shadow-sm transition-transform duration-150 ${
                reorderMode
                  ? "cursor-grab border-amber-300 ring-1 ring-amber-200 active:cursor-grabbing"
                  : "border-slate-200"
              } ${
                draggingId === item.id
                  ? "z-10 scale-[1.02] opacity-80 shadow-lg ring-2 ring-amber-400"
                  : ""
              }`}
            >
              <div className="relative aspect-[16/10] bg-slate-100">
                {item.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.imageUrl}
                    alt={item.altText || item.title}
                    className="h-full w-full object-cover"
                    draggable={false}
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-slate-600">
                    <Video className="h-10 w-10" />
                  </div>
                )}
                {reorderMode ? (
                  <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white">
                    <GripVertical className="h-3.5 w-3.5" />
                    ลากได้
                  </span>
                ) : null}
                {item.id === featuredVideoId ? (
                  <span className={`absolute right-3 top-3 ${STATUS_BADGE_COMPACT} ${UI_STATUS_ACTIVE}`}>
                    แสดงบนหน้าแรก
                  </span>
                ) : null}
                {!item.isActive ? (
                  <span
                    className={`absolute top-3 rounded-full bg-slate-900/80 px-2.5 py-1 text-[11px] font-bold text-white ${
                      reorderMode ? "left-24" : "left-3"
                    }`}
                  >
                    ปิดแสดง
                  </span>
                ) : null}
              </div>
              <div className="space-y-3 p-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-blue-700">
                    {slots.find((entry) => entry.value === item.slot)?.label ?? item.slot}
                  </p>
                  {item.title || item.slot === "HOME_VIDEO" ? (
                    <h3 className="mt-1 line-clamp-2 text-sm font-bold text-slate-800">
                      {item.title || `คลิปไม่มีชื่อ (ลำดับ ${index + 1})`}
                    </h3>
                  ) : null}
                  {item.slot === "HOME_VIDEO" && item.tag ? <p className="mt-1 text-xs text-slate-600">{item.tag}</p> : null}
                  <p className="mt-1 text-xs text-slate-600">
                    {item.slot === "HOME_GALLERY" && !reorderMode
                      ? `เพิ่มเมื่อ ${new Date(item.createdAt).toLocaleDateString("th-TH")}`
                      : `ลำดับแสดง ${index + 1}`}
                  </p>
                  {item.href && item.slot !== "HOME_VIDEO" ? (
                    <p className="mt-1 truncate text-xs font-medium text-blue-700" title={item.href}>
                      ลิงก์: {item.href}
                    </p>
                  ) : null}
                </div>
                {featuredVideoId && item.slot === "HOME_VIDEO" && item.isActive &&
                  item.id !== featuredVideoId && !reorderMode ? (
                  <button
                    type="button"
                    disabled={reordering}
                    onClick={() => void persistReorder([item, ...items.filter((entry) => entry.id !== item.id)], items, true)}
                    className="w-full rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-60"
                  >
                    แสดงคลิปนี้บนหน้าแรก
                  </button>
                ) : null}
                {!reorderMode ? (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:border-blue-200 hover:text-blue-700"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      แก้ไข
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(item)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      ลบ
                    </button>
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {editorOpen ? (
        <StaffModalOverlay
          panelClassName={isGallerySlot ? "max-w-3xl" : "max-w-lg"}
          onEscape={() => {
            if (!saving && !articlePending) {
              setEditorOpen(false);
              setArticlePhotoLoadError(false);
            }
          }}
        >
          <form
            onSubmit={onSubmit}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-label={
              editingId
                ? isVideoSlot
                  ? "แก้ไขคลิป"
                  : "แก้ไขภาพ"
                : isVideoSlot
                  ? "เพิ่มคลิป"
                  : "เพิ่มภาพ"
            }
          >
            <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
              <h3 className="text-lg font-bold text-slate-900">
                {editingId
                  ? isVideoSlot
                    ? "แก้ไขคลิป"
                    : "แก้ไขภาพ"
                  : isVideoSlot
                    ? "เพิ่มคลิป"
                    : "เพิ่มภาพ"}
              </h3>
              <div className="mt-4 space-y-3">
              {!editingId && !lockedSlot && slots.length > 1 ? (
                <label className="block text-sm">
                  <span className="mb-1 block font-bold text-slate-700">ช่องแสดง</span>
                  <select
                    value={form.slot}
                    onChange={(event) => {
                      setAddingCategory(false);
                      setForm((current) => ({
                        ...current,
                        slot: event.target.value as SiteMediaSlot,
                        tag: "",
                        imageDataUrl: event.target.value === "HOME_VIDEO" ? "" : current.imageDataUrl,
                        imagePreview: event.target.value === "HOME_VIDEO" ? "" : current.imagePreview,
                      }));
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
                  >
                    {slots.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <label className="block text-sm">
                <span className="mb-1 block font-bold text-slate-700">
                  {isVideoSlot ? "ชื่อคลิป" : "ชื่อภาพ"}{requiresTitle ? "" : " (ไม่บังคับ)"}
                </span>
                <input
                  value={form.title}
                  onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
                  maxLength={120}
                  required={requiresTitle}
                />
              </label>

              {!isVideoSlot ? (
                <label className="block text-sm">
                  <span className="mb-1 block font-bold text-slate-700">คำอธิบายภาพ (alt)</span>
                  <input
                    value={form.altText}
                    onChange={(event) => setForm((current) => ({ ...current, altText: event.target.value }))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
                    maxLength={200}
                  />
                </label>
              ) : null}

              {isVideoSlot ? (
                <label className="block text-sm">
                  <span className="mb-1 block font-bold text-slate-700">ลิงก์ YouTube</span>
                  <input
                    value={form.href}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, href: event.target.value }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
                    placeholder="https://www.youtube.com/watch?v=... หรือ https://youtu.be/..."
                    maxLength={500}
                    inputMode="url"
                    autoComplete="url"
                    required
                  />
                  <span className="mt-1 block text-xs text-slate-600">
                    คลิปที่เปิดแสดงจะอยู่ในคลังวิดีโอสาธารณะ
                  </span>
                </label>
              ) : (
                <label className="block text-sm">
                  <span className="mb-1 block font-bold text-slate-700">
                    ไฟล์รูป {editingId ? "(เว้นว่างถ้าไม่เปลี่ยน)" : ""}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) => void onPickImage(event.target.files?.[0] ?? null)}
                    className="w-full text-sm"
                  />
                  {imageError ? <p role="alert" className="mt-2 text-sm text-red-700">{imageError}</p> : null}
                </label>
              )}

              {(isVideoSlot || isGallerySlot) && (
                <div className="space-y-2 text-sm text-slate-700">
                  <label className="block font-semibold">
                    {isVideoSlot ? "หมวดวิดีโอ" : "หมวดกิจกรรม"} (ไม่บังคับ)
                    <select
                      value={addingCategory ? "new" : form.tag ? `category:${form.tag}` : ""}
                      disabled={saving}
                      onChange={(event) => {
                        const choice = event.target.value;
                        setAddingCategory(choice === "new");
                        setForm((current) => ({ ...current, tag: choice.startsWith("category:") ? choice.slice("category:".length) : "" }));
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                    >
                      <option value="">ไม่ระบุหมวด</option>
                      {categoryOptions.map((tag) => <option key={tag} value={`category:${tag}`}>{tag}</option>)}
                      <option value="new">เพิ่มหมวดใหม่…</option>
                    </select>
                  </label>
                  {addingCategory ? (
                    <label className="block font-semibold">
                      ชื่อหมวดใหม่
                      <input
                        value={form.tag}
                        maxLength={40}
                        required
                        pattern=".*\S.*"
                        disabled={saving}
                        onChange={(event) => setForm((current) => ({ ...current, tag: event.target.value }))}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5"
                      />
                    </label>
                  ) : null}
                </div>
              )}

              {isVideoSlot && youtubePreviewPoster ? (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={youtubePreviewPoster}
                    alt="ตัวอย่างปกคลิป"
                    className="max-h-48 w-full object-contain"
                  />
                </div>
              ) : null}

              {!isVideoSlot && form.imagePreview ? (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={form.imagePreview} alt="ตัวอย่าง" className="max-h-48 w-full object-contain" />
                </div>
              ) : null}

              {canEditGallery && (!editingId || isGallerySlot) ? (
                <div hidden={!isGallerySlot}>
                  <SiteMediaArticleEditor
                    apiBasePath={apiBasePath}
                    editorRef={articleEditorRef}
                    initialContent={form.articleContent}
                    activityId={isGallerySlot ? editingId ?? undefined : undefined}
                    disabled={saving}
                    onBusyChange={setArticlePending}
                    onPhotoLoadErrorChange={setArticlePhotoLoadError}
                  />
                </div>
              ) : null}

              {!isVideoSlot && showActivityFields ? (
                <label className="block text-sm">
                  <span className="mb-1 block font-bold text-slate-700">ลิงก์เมื่อกดภาพ</span>
                  <input
                    value={form.href}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, href: event.target.value }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
                    placeholder="https://... หรือ /student/advisor"
                    maxLength={500}
                    inputMode="url"
                    autoComplete="url"
                  />
                  <span className="mt-1 block text-xs text-slate-600">
                    นักศึกษากดภาพแล้วจะเปิดลิงก์นี้ — ว่างไว้ได้ถ้าไม่ต้องการให้กดได้
                  </span>
                </label>
              ) : null}

              <div className="space-y-3">
                {!editingId ? (
                  <p className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
                    {isGallerySlot
                      ? "บันทึกกิจกรรมก่อน แล้วเปิดแก้ไขเพื่อแทรกรูปสลับกับข้อความในเนื้อหา"
                      : "รายการใหม่จะอยู่ท้ายช่องสื่อนี้"}
                  </p>
                ) : null}
                <label className="flex items-center gap-2 text-sm font-bold text-slate-700">
                  <AnimatedCheckbox
                    checked={form.isActive}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, isActive: event.target.checked }))
                    }
                  />
                  เปิดแสดงบนเว็บ
                </label>
              </div>
            </div>

            </div>
            {saveError ? <div className="px-5 pt-2 sm:px-6"><InlineAlert>บันทึกไม่สำเร็จ · {saveError}</InlineAlert></div> : null}
            <div className="flex shrink-0 justify-center gap-2 border-t border-slate-100 px-5 py-4 sm:px-6">
              <button
                type="button"
                disabled={saving || articlePending}
                onClick={() => {
                  setEditorOpen(false);
                  setArticlePhotoLoadError(false);
                }}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={saving || articlePending || articlePhotoLoadError}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                <ConfirmSubmitLabel busy={saving}>
                  {articlePhotoLoadError
                    ? "โหลดรูปเดิมไม่สำเร็จ"
                    : articlePending
                      ? "กำลังเตรียมรูป..."
                      : saving
                        ? "กำลังบันทึก..."
                        : "บันทึก"}
                </ConfirmSubmitLabel>
              </button>
            </div>
          </form>
        </StaffModalOverlay>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget ? `ลบ${mediaItemNames[deleteTarget.slot]}นี้?` : ""}
        description={
          deleteTarget
            ? `ลบ ${deleteTarget.title ? `“${deleteTarget.title}”` : "รายการนี้"} ออกจาก${slots.find((entry) => entry.value === deleteTarget.slot)?.label ?? "เว็บ"}`
            : ""
        }
        confirmLabel="ลบ"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />

      <RoleToast
        open={Boolean(toast)}
        title={toast?.title ?? ""}
        description={toast?.description}
        tone={toast?.tone ?? "success"}
        onClose={() => setToast(null)}
      />
    </div>
  );
}

function FilterChip({
  active,
  label,
  disabled,
  onClick,
}: {
  active: boolean;
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`${UI_FILTER_CHIP.base} ${active ? UI_FILTER_CHIP.active : UI_FILTER_CHIP.inactive}`}
    >
      {label}
    </button>
  );
}
