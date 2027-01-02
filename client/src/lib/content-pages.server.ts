import type { Metadata } from "next";
import { contentPageHref, type ContentPageKind, type PublicContentPage, type PublicPageLink } from "@/lib/content-pages";
import { createPageMetadata, defaultDescription, siteName } from "@/lib/site-metadata";

const FETCH_TIMEOUT_MS = 3_000;

/**
 * อ่านจาก API ฝั่งเซิร์ฟเวอร์ คืน null เมื่อไม่พบ และ throw เมื่อ API มีปัญหา เพื่อไม่ให้หน้าที่มีจริงกลายเป็น 404
 * ห้ามใช้ revalidate เพราะ Next เก็บเฉพาะคำตอบ 200 หน้าที่ลบหรือเลิกเผยแพร่จึงแสดงฉบับเก่าต่อไปไม่มีวันหมด
 */
async function readApi<T>(path: string): Promise<T | null> {
  const origin = (process.env.NUCARE_API_PROXY_URL || process.env.NEXT_PUBLIC_API_URL)?.trim().replace(/\/+$/, "");
  if (!origin) return null;
  const response = await fetch(`${origin}/api/site-settings/${path}`, {
    cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("โหลดหน้าเว็บไม่สำเร็จ");
  return (await response.json()) as T;
}

export const readContentPage = async (kind: ContentPageKind, slug: string): Promise<PublicContentPage | null> =>
  (await readApi<{ page: PublicContentPage }>(`pages/${kind}/${encodeURIComponent(slug)}`))?.page ?? null;

/** API ล่มหรือยังไม่เปิดตอน build ให้ได้รายการว่าง */
export async function readContentPageLinks(): Promise<PublicPageLink[]> {
  try {
    return (await readApi<{ pages: PublicPageLink[] }>("pages"))?.pages ?? [];
  } catch {
    return [];
  }
}

/** Meta ของหน้าที่แอดมินเขียน ช่องที่เว้นว่างใช้ชื่อและคำอธิบายของหน้า */
export async function contentPageMetadata(kind: ContentPageKind, slug: string): Promise<Metadata> {
  const page = await readContentPage(kind, slug);
  if (!page) return { title: "ไม่พบหน้านี้", robots: { index: false, follow: false } };
  const title = page.metaTitle || `${page.title} | ${siteName}`;
  return {
    ...createPageMetadata({ title, description: page.metaDescription || page.summary || defaultDescription, path: contentPageHref(page) }),
    title: { absolute: title },
  };
}
