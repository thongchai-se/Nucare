import { SEO_PAGES } from "@/lib/seo-pages";

export const COOKIE_PREFERENCES_KEY = "nucare_cookie_preferences_v1";
/** ส่งเมื่อผู้ใช้บันทึกตัวเลือกคุกกี้ เพื่อให้เริ่มหรือหยุดเก็บสถิติทันที */
export const COOKIE_PREFERENCES_EVENT = "nucare:cookie-preferences";

/** อ่านคำตอบเรื่องคุกกี้สถิติ ค่าที่อ่านไม่ได้หรือยังไม่ตอบถือว่าไม่ยินยอม */
export function hasAnalyticsConsent(raw: string | null): boolean {
  if (!raw) return false;
  try {
    return (JSON.parse(raw) as { analytics?: unknown } | null)?.analytics === true;
  } catch {
    return false;
  }
}

/** นับเฉพาะหน้าสาธารณะ เส้นทางหลังเข้าสู่ระบบอาจบอกได้ว่าใครกำลังรับการดูแล */
export const isAnalyticsPath = (path: string): boolean => SEO_PAGES.some((page) => page.path === path);

/** ชื่อคุกกี้ของ Google Analytics ที่ต้องลบเมื่อถอนความยินยอม */
export const analyticsCookieNames = (cookies: string): string[] =>
  cookies.split(";").map((cookie) => cookie.trim().split("=", 1)[0]).filter((name) => /^_ga(_|$)/.test(name));
