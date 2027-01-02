import { readEnv } from "./env";
import { logger } from "./logger";
import { prisma } from "./prisma";

/**
 * ค่าที่ผู้ดูแลตั้งจากหน้าเว็บได้ ชื่อตรงกับตัวแปรสภาพแวดล้อมเดิม
 * ค่าในฐานข้อมูลมาก่อน ค่าที่ยังไม่เคยตั้งใช้จากไฟล์ตั้งค่าของเซิร์ฟเวอร์
 */
export const RUNTIME_SETTING_KEYS = [
  "AUTH_LOGIN_MODE",
  "OIDC_ISSUER_URL", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET", "OIDC_SCOPES", "OIDC_EMAIL_CLAIM", "OIDC_STUDENT_ID_CLAIM",
  "OIDC_EMPLOYEE_ID_CLAIM", "OIDC_ALLOWED_EMAIL_DOMAINS", "OIDC_TRUST_EMAIL",
  "EMAIL_PROVIDER", "SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM",
  "EMAIL_HTTP_URL", "EMAIL_HTTP_TOKEN", "EMAIL_HTTP_FROM",
  "STUDENT_AI_CHAT_ENABLED", "CHAT_PROVIDER", "AI_API_KEY", "KKU_GEN_BASE_URL", "KKU_GEN_CHAT_MODEL",
] as const;
export type RuntimeSettingKey = (typeof RUNTIME_SETTING_KEYS)[number];

/** เซิร์ฟเวอร์ที่มีหลายตัวเห็นค่าที่เพิ่งบันทึกภายในเวลานี้ */
const REFRESH_MS = 15_000;
const known = new Set<string>(RUNTIME_SETTING_KEYS);
let stored: ReadonlyMap<string, string> = new Map();
let loadedAt: number | null = null;
let loading: Promise<void> | null = null;

/** อ่านค่าที่ใช้จริง ค่าว่างที่ผู้ดูแลบันทึกไว้หมายถึงไม่ใช้ ไม่ย้อนกลับไปใช้ค่าของเซิร์ฟเวอร์ */
export const readSetting = (name: RuntimeSettingKey): string | undefined =>
  stored.has(name) ? stored.get(name)!.trim() || undefined : readEnv(name);

/** ตัวแปรสภาพแวดล้อมที่รวมค่าจากหน้าเว็บแล้ว สำหรับโค้ดที่รับ env ทั้งชุด */
export function runtimeEnv(): NodeJS.ProcessEnv {
  return stored.size ? { ...process.env, ...Object.fromEntries(stored) } : process.env;
}

/** ใช้ค่าชุดใหม่ทันที เรียกหลังบันทึกและในเทสต์ */
export function applyRuntimeSettings(rows: readonly { key: string; value: string }[], now = Date.now()): void {
  stored = new Map(rows.filter(({ key }) => known.has(key)).map(({ key, value }) => [key, value]));
  loadedAt = now;
}

export async function reloadRuntimeSettings(): Promise<void> {
  applyRuntimeSettings(await prisma.integrationSetting.findMany({ select: { key: true, value: true } }));
}

/** โหลดค่าก่อนตอบคำขอแรก หลังจากนั้นโหลดซ้ำเบื้องหลัง อ่านไม่ได้ให้ใช้ค่าล่าสุดต่อ */
export async function ensureRuntimeSettings(now = Date.now()): Promise<void> {
  if (loadedAt !== null && now - loadedAt < REFRESH_MS) return;
  const first = loadedAt === null;
  loading ??= reloadRuntimeSettings()
    .catch((error: unknown) => {
      loadedAt = now;
      logger.error("runtime_settings.load_failed", { err: error });
    })
    .finally(() => { loading = null; });
  if (first) await loading;
}
