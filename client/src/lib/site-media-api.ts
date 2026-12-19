import type { SiteMediaArticle } from "./site-media-article";

export type SiteMediaSlot = "HOME_HERO" | "HOME_GALLERY" | "HOME_VIDEO" | "STUDENT_ACTIVITY";

export type SiteMediaItemDto = {
  id: string;
  slot: SiteMediaSlot;
  title: string;
  altText: string;
  imageUrl: string;
  href: string | null;
  ctaLabel: string | null;
  tag: string | null;
  summary: string | null;
  articleContent?: SiteMediaArticle | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

/** ดึงรายการสื่อสาธารณะ คืน null เมื่อโหลดไม่สำเร็จเพื่อให้หน้าใช้แคชได้ */
export async function fetchPublicSiteMedia(slot: SiteMediaSlot, homePreview = false): Promise<SiteMediaItemDto[] | null> {
  try {
    const response = await fetch(`/api/site-media?slot=${encodeURIComponent(slot)}${homePreview ? "&view=home" : ""}`, {
      cache: "no-store",
      credentials: "same-origin",
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      return null;
    }
    const data = (await response.json()) as { items?: SiteMediaItemDto[] };
    return Array.isArray(data.items) ? data.items : null;
  } catch {
    return null;
  }
}

/** อ่านไฟล์รูปเป็น data URL สำหรับส่งอัปโหลด */
export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
        return;
      }
      reject(new Error("อ่านไฟล์ไม่สำเร็จ"));
    };
    reader.onerror = () => reject(new Error("อ่านไฟล์ไม่สำเร็จ"));
    reader.readAsDataURL(file);
  });
}
