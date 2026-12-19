"use client";

import { InlineLoader } from "@/components/ui/page-loader";
import { useEffect, useId, useRef, useState, type ClipboardEvent, type RefObject } from "react";
import { ImagePlus } from "lucide-react";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { readFileAsDataUrl } from "@/lib/site-media-api";
import {
  appendUnlinkedPhotoImages,
  createArticleFragment,
  getSiteMediaArticlePhotoIds,
  readSiteMediaArticle,
  validatePendingArticlePhotos,
  type SiteMediaArticle,
} from "@/lib/site-media-article";
import styles from "./site-media-article.module.css";

const tools = [
  { label: "ตัวหนา", command: "bold", className: "font-bold" },
  { label: "ตัวเอียง", command: "italic", className: "italic" },
  { label: "ขีดเส้นใต้", command: "underline", className: "underline" },
  { label: "ชิดซ้าย", command: "justifyLeft" },
  { label: "กึ่งกลาง", command: "justifyCenter" },
  { label: "ชิดขวา", command: "justifyRight" },
  { label: "เต็มบรรทัด", command: "justifyFull" },
  { label: "รายการหัวข้อย่อย", command: "insertUnorderedList" },
  { label: "รายการลำดับเลข", command: "insertOrderedList" },
  { label: "ลดการเยื้อง", command: "outdent" },
  { label: "เพิ่มการเยื้อง", command: "indent" },
];

/** ห่อรูปในตัวแก้ไขด้วยปุ่มลบที่ไม่ถูกบันทึกเป็นเนื้อหาบทความ */
function wrapArticleImage(image: HTMLImageElement): HTMLSpanElement {
  const parent = image.parentNode;
  const wrapper = document.createElement("span");
  wrapper.dataset.articleImageWrapper = "true";
  wrapper.className = styles.articleImageWrapper;

  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.contentEditable = "false";
  removeButton.dataset.articleImageRemove = "true";
  removeButton.className = styles.articleImageRemove;
  removeButton.setAttribute("aria-label", "ลบรูปนี้ออกจากเนื้อหา");
  removeButton.title = "ลบรูปนี้ออกจากเนื้อหา";

  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("width", "16");
  icon.setAttribute("height", "16");
  icon.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M18 6 6 18M6 6l12 12");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "2");
  path.setAttribute("stroke-linecap", "round");
  icon.append(path);

  if (parent) parent.insertBefore(wrapper, image);
  removeButton.append(icon);
  wrapper.append(image, removeButton);
  return wrapper;
}

function addArticleImageControls(root: ParentNode): void {
  for (const image of root.querySelectorAll("img")) {
    if (image.closest("[data-article-image-wrapper]")) continue;
    wrapArticleImage(image);
  }
}

export function SiteMediaArticleEditor({
  apiBasePath,
  editorRef,
  initialContent,
  activityId,
  disabled,
  onBusyChange,
  onPhotoLoadErrorChange,
}: {
  apiBasePath: string;
  editorRef: RefObject<HTMLDivElement>;
  initialContent: SiteMediaArticle | null;
  activityId?: string;
  disabled: boolean;
  onBusyChange?: (busy: boolean) => void;
  onPhotoLoadErrorChange?: (hasError: boolean) => void;
}) {
  const labelId = useId();
  const helpId = useId();
  const savedRange = useRef<Range>();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pasteError, setPasteError] = useState("");
  const [imageError, setImageError] = useState("");
  const [imageNotice, setImageNotice] = useState("");
  const [preparingPhotos, setPreparingPhotos] = useState(false);
  const [loadingExistingPhotos, setLoadingExistingPhotos] = useState(Boolean(activityId));
  const [photoLoadError, setPhotoLoadError] = useState("");
  const [photoLoadAttempt, setPhotoLoadAttempt] = useState(0);
  const activityPhotosUrl = activityId
    ? `${apiBasePath}/${encodeURIComponent(activityId)}/photos`
    : null;

  useEffect(() => {
    let cancelled = false;
    const renderArticle = (article: SiteMediaArticle | null) => {
      const fragment = createArticleFragment(
        article,
        (photoId) => `${activityPhotosUrl ?? ""}/${photoId}`,
      );
      addArticleImageControls(fragment);
      editorRef.current?.replaceChildren(fragment);
    };

    const loadArticle = async () => {
      setPhotoLoadError("");
      setImageNotice("");
      if (!activityPhotosUrl) {
        renderArticle(initialContent);
        setLoadingExistingPhotos(false);
        return;
      }

      setLoadingExistingPhotos(true);
      try {
        const { data } = await api.get<{ photos: Array<{ id: number; caption: string }> }>(activityPhotosUrl);
        if (cancelled) return;
        const existingIds = new Set(getSiteMediaArticlePhotoIds(initialContent));
        const article = appendUnlinkedPhotoImages(initialContent, data.photos);
        const addedPhotos = getSiteMediaArticlePhotoIds(article).filter((id) => !existingIds.has(id)).length;
        renderArticle(article);
        if (addedPhotos > 0) {
          setImageNotice(`เพิ่มรูปเดิมจากอัลบั้ม ${addedPhotos} รูปไว้ท้ายเนื้อหา กดบันทึกเพื่อย้ายเข้าเนื้อหา`);
        }
      } catch (error) {
        if (cancelled) return;
        renderArticle(initialContent);
        setPhotoLoadError(getApiErrorMessage(error, "โหลดภาพเดิมของกิจกรรมไม่สำเร็จ"));
      } finally {
        if (!cancelled) setLoadingExistingPhotos(false);
      }
    };

    void loadArticle();
    return () => {
      cancelled = true;
    };
  }, [activityPhotosUrl, editorRef, initialContent, photoLoadAttempt]);

  useEffect(() => {
    onBusyChange?.(preparingPhotos || loadingExistingPhotos);
  }, [loadingExistingPhotos, onBusyChange, preparingPhotos]);

  useEffect(() => {
    onPhotoLoadErrorChange?.(Boolean(photoLoadError));
  }, [onPhotoLoadErrorChange, photoLoadError]);

  useEffect(() => {
    editorRef.current?.querySelectorAll<HTMLButtonElement>("[data-article-image-remove]")
      .forEach((button) => {
        button.disabled = disabled || preparingPhotos || loadingExistingPhotos || Boolean(photoLoadError);
      });
  }, [disabled, editorRef, loadingExistingPhotos, photoLoadError, preparingPhotos]);

  const rememberSelection = () => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (editor && selection?.rangeCount && selection.anchorNode && editor.contains(selection.anchorNode)) {
      savedRange.current = selection.getRangeAt(0).cloneRange();
    }
  };

  const insertImageAtCaret = (node: Node) => {
    const editor = editorRef.current;
    if (!editor) return;

    editor.focus();
    const selection = window.getSelection();
    let range = savedRange.current;
    if (!range || !editor.contains(range.commonAncestorContainer)) {
      range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
    } else {
      range = range.cloneRange();
    }

    range.deleteContents();
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(range);
    savedRange.current = range.cloneRange();
  };

  const insertPendingPhoto = async (file: File) => {
    const image = document.createElement("img");
    const objectUrl = URL.createObjectURL(file);
    image.src = objectUrl;
    image.alt = "ภาพประกอบกิจกรรม";
    image.tabIndex = 0;
    const wrapper = wrapArticleImage(image);
    insertImageAtCaret(wrapper);
    try {
      const imageDataUrl = await readFileAsDataUrl(file);
      image.dataset.pendingImageDataUrl = imageDataUrl;
      image.src = imageDataUrl;
    } catch (error) {
      wrapper.remove();
      throw error;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const insertSelectedPhotos = async (files: File[]) => {
    if (!activityPhotosUrl || !files.length) return;
    const pending = editorRef.current?.querySelectorAll<HTMLImageElement>("img[data-pending-image-data-url]");
    let existingLength = 0;
    pending?.forEach((image) => { existingLength += image.dataset.pendingImageDataUrl?.length ?? 0; });
    const issue = validatePendingArticlePhotos(existingLength, files);
    if (issue) {
      setImageNotice("");
      setImageError(issue);
      return;
    }

    setImageError("");
    setImageNotice("");
    setPreparingPhotos(true);
    try {
      for (const [index, file] of files.entries()) {
        setImageNotice(`กำลังเตรียมภาพ ${index + 1} จาก ${files.length}`);
        await insertPendingPhoto(file);
      }
      setImageNotice("แทรกรูปในเนื้อหาแล้ว กดบันทึกเพื่อจัดเก็บ");
    } catch (error) {
      setImageError(getApiErrorMessage(error, "เพิ่มรูปในเนื้อหาไม่สำเร็จ"));
      setImageNotice("");
    } finally {
      setPreparingPhotos(false);
    }
  };

  const removeArticleImage = (control: HTMLElement) => {
    const editor = editorRef.current;
    const wrapper = control.closest<HTMLElement>("[data-article-image-wrapper]");
    if (!editor || !wrapper || !editor.contains(wrapper)) return;

    editor.focus();
    const range = document.createRange();
    range.setStartBefore(wrapper);
    range.collapse(true);
    wrapper.remove();
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    savedRange.current = range.cloneRange();
  };

  const choosePhotos = (files: FileList | null) => {
    if (!files?.length) return;
    rememberSelection();
    void insertSelectedPhotos(Array.from(files));
  };

  const applyFormat = (command: string, value?: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    const alreadyFocused = document.activeElement === editor;
    editor.focus();
    const selection = window.getSelection();
    const range = savedRange.current;
    if (!alreadyFocused && range && editor.contains(range.commonAncestorContainer)) {
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    // คำสั่งแก้ไขของเบราว์เซอร์เก็บการเปลี่ยนรูปแบบในประวัติ Undo
    document.execCommand(command, false, value);
    if (selection?.rangeCount) savedRange.current = selection.getRangeAt(0).cloneRange();
  };

  const pasteArticle = (event: ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    setPasteError("");
    const plainText = event.clipboardData.getData("text/plain");
    const html = event.clipboardData.getData("text/html");
    try {
      if (plainText.length > 50_000 || html.length > 1_000_000) {
        throw new Error("ข้อความที่วางยาวเกินไป กรุณาแบ่งข้อความแล้วลองอีกครั้ง");
      }
      if (html) {
        const template = document.createElement("template");
        template.innerHTML = html;
        const article = readSiteMediaArticle(template.content);
        if (article) {
          const safe = document.createElement("div");
          const fragment = createArticleFragment(
            article,
            (photoId) => `${activityPhotosUrl ?? ""}/${photoId}`,
          );
          addArticleImageControls(fragment);
          safe.append(fragment);
          document.execCommand("insertHTML", false, safe.innerHTML);
          return;
        }
      }
      if (plainText) document.execCommand("insertText", false, plainText);
    } catch (error) {
      setPasteError(error instanceof Error ? error.message : "วางข้อความไม่สำเร็จ");
    }
  };

  return (
    <div>
      <p id={labelId} className="mb-1 text-sm font-bold text-slate-700">เนื้อหากิจกรรม (ไม่บังคับ)</p>
      <p id={helpId} className="mb-2 text-xs leading-relaxed text-slate-600">
        พิมพ์หรือวางข้อความ แล้วเลือกรูปเพื่อแทรกตรงตำแหน่งเคอร์เซอร์
      </p>
      <div className="overflow-hidden rounded-xl border border-slate-300 bg-white">
        <div role="group" aria-label="จัดรูปแบบบทความ" className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50 p-2">
          <select
            aria-label="ชนิดย่อหน้า"
            value=""
            disabled={disabled || preparingPhotos || loadingExistingPhotos || Boolean(photoLoadError)}
            onChange={(event) => applyFormat("formatBlock", event.target.value)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 focus-visible:outline-blue-700"
          >
            <option value="" disabled>ชนิดย่อหน้า</option>
            <option value="p">ข้อความปกติ</option>
            <option value="h2">หัวข้อใหญ่</option>
            <option value="h3">หัวข้อย่อย</option>
            <option value="h4">หัวข้อระดับสาม</option>
          </select>
          {tools.map(({ label, command, className }) => (
            <button
              key={command}
              type="button"
              disabled={disabled || preparingPhotos || loadingExistingPhotos || Boolean(photoLoadError)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => applyFormat(command)}
              className={`rounded-md px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-200 focus-visible:outline-blue-700 disabled:opacity-50 ${className ?? ""}`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            disabled={
              disabled || preparingPhotos || loadingExistingPhotos || Boolean(photoLoadError) || !activityPhotosUrl
            }
            onMouseDown={(event) => {
              event.preventDefault();
              rememberSelection();
            }}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 focus-visible:outline-blue-700 disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            แทรกรูป
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            disabled={
              disabled || preparingPhotos || loadingExistingPhotos || Boolean(photoLoadError) || !activityPhotosUrl
            }
            onChange={(event) => {
              choosePhotos(event.currentTarget.files);
              event.currentTarget.value = "";
            }}
            className="sr-only"
            aria-label="เลือกรูปเพื่อแทรกในเนื้อหากิจกรรม"
          />
        </div>
        {!activityPhotosUrl ? (
          <p className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            บันทึกกิจกรรมก่อน แล้วเปิดแก้ไขเพื่อแทรกรูปในเนื้อหา
          </p>
        ) : null}
        <div
          ref={editorRef}
          contentEditable={!disabled && !preparingPhotos && !loadingExistingPhotos && !photoLoadError}
          role="textbox"
          aria-multiline="true"
          aria-labelledby={labelId}
          aria-describedby={helpId}
          aria-readonly={disabled || loadingExistingPhotos || Boolean(photoLoadError)}
          onBlur={(event) => {
            const selection = window.getSelection();
            if (selection?.rangeCount && event.currentTarget.contains(selection.anchorNode)) {
              savedRange.current = selection.getRangeAt(0).cloneRange();
            }
          }}
          onMouseDown={(event) => {
            const target = event.target;
            if (target instanceof Element && target.closest("[data-article-image-remove]")) {
              event.preventDefault();
              return;
            }
            savedRange.current = undefined;
          }}
          onInput={() => {
            savedRange.current = undefined;
          }}
          onClick={(event) => {
            const target = event.target;
            if (target instanceof Element) {
              const removeControl = target.closest<HTMLElement>("[data-article-image-remove]");
              if (removeControl && event.currentTarget.contains(removeControl)) {
                event.preventDefault();
                event.stopPropagation();
                if (!disabled && !preparingPhotos && !loadingExistingPhotos && !photoLoadError) {
                  removeArticleImage(removeControl);
                }
              }
            }
          }}
          onPaste={pasteArticle}
          onDrop={(event) => event.preventDefault()}
          className={`${styles.article} max-h-[55dvh] min-h-48 overflow-auto px-4 py-3 focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-blue-700`}
        />
      </div>
      {loadingExistingPhotos ? (
        <InlineLoader variant="text" label="กำลังโหลดรูปเดิมของกิจกรรม" className="mt-3" />
      ) : imageNotice ? <p role="status" className="mt-2 text-xs text-slate-600">{imageNotice}</p> : null}
      {imageError ? <p role="alert" className="mt-2 text-xs text-rose-700">{imageError}</p> : null}
      {photoLoadError ? (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-xs text-rose-700">
          <span>โหลดรูปเดิมไม่สำเร็จ: {photoLoadError}</span>
          <button
            type="button"
            disabled={disabled || loadingExistingPhotos}
            onClick={() => setPhotoLoadAttempt((attempt) => attempt + 1)}
            className="font-bold underline underline-offset-2 disabled:opacity-50"
          >
            ลองโหลดอีกครั้ง
          </button>
        </div>
      ) : null}
      {pasteError ? <p role="alert" className="mt-2 text-xs text-rose-700">{pasteError}</p> : null}
    </div>
  );
}
