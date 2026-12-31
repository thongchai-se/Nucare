import type { Metadata } from "next";
import { createPageMetadata, defaultDescription, defaultTitle } from "@/lib/site-metadata";

/** หน้าสาธารณะที่ให้เครื่องมือค้นหาเก็บข้อมูล ตรงกับ SEO_PAGE_PATHS ของเซิร์ฟเวอร์ */
export const SEO_PAGES = [
  { path: "/", label: "หน้าแรก", title: defaultTitle, description: defaultDescription },
  { path: "/activities", label: "พื้นที่กิจกรรม", title: "พื้นที่กิจกรรม | NUCARE", description: "ภาพและเรื่องราวกิจกรรมดูแลสุขภาวะนักศึกษา คณะพยาบาลศาสตร์ มหาวิทยาลัยขอนแก่น" },
  { path: "/videos", label: "คลังวิดีโอ", title: "คลังวิดีโอ | NUCARE", description: "วิดีโอความรู้เรื่องสุขภาพใจและการดูแลตัวเองสำหรับนักศึกษาพยาบาล" },
  { path: "/course", label: "หลักสูตร", title: "หลักสูตร | NUCARE", description: "หลักสูตรของคณะพยาบาลศาสตร์ มหาวิทยาลัยขอนแก่น" },
] as const;

export type SeoPath = (typeof SEO_PAGES)[number]["path"];
export type SeoPages = Record<SeoPath, { title: string; description: string }>;

const FETCH_TIMEOUT_MS = 2_000;

/** ใช้ค่าที่แอดมินตั้งไว้ ช่องที่เว้นว่างใช้ค่าเริ่มต้นของหน้านั้น */
export function resolveSeoPage(path: SeoPath, saved?: Partial<SeoPages> | null) {
  const defaults = SEO_PAGES.find((page) => page.path === path)!;
  return {
    title: saved?.[path]?.title?.trim() || defaults.title,
    description: saved?.[path]?.description?.trim() || defaults.description,
  };
}

/** อ่านค่าจาก API ฝั่งเซิร์ฟเวอร์ API ล่มหรือยังไม่เปิดตอน build ต้องไม่ทำให้หน้าเว็บล่มตาม */
async function readSavedSeoPages(): Promise<Partial<SeoPages> | null> {
  const origin = (process.env.NUCARE_API_PROXY_URL || process.env.NEXT_PUBLIC_API_URL)?.trim().replace(/\/+$/, "");
  if (!origin) return null;
  try {
    const response = await fetch(`${origin}/api/site-settings/public`, {
      next: { revalidate: 60 }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    return response.ok ? ((await response.json()) as { seoPages?: Partial<SeoPages> }).seoPages ?? null : null;
  } catch {
    return null;
  }
}

/** Meta ของหน้าสาธารณะตามค่าที่แอดมินตั้ง */
export async function publicPageMetadata(path: SeoPath): Promise<Metadata> {
  const { title, description } = resolveSeoPage(path, await readSavedSeoPages());
  return { ...createPageMetadata({ title, description, path }), title: { absolute: title } };
}
