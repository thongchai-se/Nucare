import { logger } from "../logger";
import { getPrimaryClientOrigin } from "../request-origin";
import { runtimeEnv } from "../runtime-settings";
import {
  ConsoleEmailProvider,
  DisabledEmailProvider,
  HttpApiEmailProvider,
  SmtpEmailProvider,
  isSmtpConfigured,
  parseSmtpPort,
  parseSmtpSecure,
  readSmtpPassword,
} from "./providers";
import type { EmailMessage, EmailProvider, EmailProviderKind, EmailSendResult } from "./types";

export type { EmailMessage, EmailProvider, EmailProviderKind, EmailSendResult };
export { isSmtpConfigured, parseSmtpPort, parseSmtpSecure, readSmtpPassword };

const ALLOWED_EMAIL_PROVIDERS = new Set(["smtp", "http", "console", "disabled", "none", "off"]);

let cachedProvider: EmailProvider | null = null;
let loggedDisabledStartupWarning = false;

/**
 * เลือกผู้ให้บริการอีเมลตาม env:
 * - ถ้าตั้งค่า SMTP ครบ (SMTP_HOST + SMTP_USER + SMTP_PASSWORD/SMTP_PASS) ใช้ smtp
 * - โหมด console ใช้ได้เฉพาะเมื่อ NODE_ENV != production และตั้ง EMAIL_PROVIDER=console หรือ ALLOW_CONSOLE_EMAIL=true
 * - กรณีอื่นทั้งหมดปิดการส่งอีเมล (disabled) เพื่อไม่ให้แสร้งว่าส่งสำเร็จ
 */
export function resolveEmailProviderKind(env: NodeJS.ProcessEnv = runtimeEnv()): EmailProviderKind {
  const isProd = env.NODE_ENV === "production";
  const raw = env.EMAIL_PROVIDER?.trim().toLowerCase();

  if (raw === "disabled" || raw === "none" || raw === "off") {
    return "disabled";
  }
  if (raw === "smtp") {
    return "smtp";
  }
  if (raw === "http") {
    return "http";
  }
  if (raw === "console") {
    return isProd ? "disabled" : "console";
  }

  if (!raw) {
    if (isSmtpConfigured(env)) {
      return "smtp";
    }
    if (!isProd && env.ALLOW_CONSOLE_EMAIL?.trim().toLowerCase() === "true") {
      return "console";
    }
  }

  return "disabled";
}

/**
 * ตรวจความพร้อมการส่งอีเมลตอนเริ่มระบบ:
 * - ถ้ายูนิเวอร์ซิตี SMTP ยังไม่ตั้งค่า จะไม่ล้มโปรเซส แต่เตือนครั้งเดียวตอนเริ่มระบบและปิดการส่ง
 * - ถ้าเลือก smtp/http อย่างชัดเจนหรือตั้งค่า SMTP ไว้แต่พารามิเตอร์ผิด จะ throw เพื่อแจ้งปัญหาทันที
 */
export function assertEmailReadyForEnvironment(env: NodeJS.ProcessEnv = process.env): void {
  const configured = env.EMAIL_PROVIDER?.trim().toLowerCase();
  if (configured && !ALLOWED_EMAIL_PROVIDERS.has(configured)) {
    throw new Error("Invalid EMAIL_PROVIDER: expected smtp, http, disabled, or console");
  }

  const kind = resolveEmailProviderKind(env);

  if (kind === "disabled") {
    if (!loggedDisabledStartupWarning) {
      loggedDisabledStartupWarning = true;
      const reason =
        env.NODE_ENV === "production" && configured === "console"
          ? "console_not_allowed_in_production"
          : "smtp_not_configured";
      logger.warn("email.disabled", {
        reason,
        message: "Email delivery is disabled; outgoing email notifications will be skipped",
      });
    }
    return;
  }

  if (env.NODE_ENV !== "production") {
    return;
  }

  if (kind === "smtp") {
    const host = env.SMTP_HOST?.trim();
    const user = env.SMTP_USER?.trim();
    const pass = readSmtpPassword(env);
    const from = (env.SMTP_FROM || env.SMTP_USER || "").trim();
    if (!host || !user || !pass || !from) {
      throw new Error(
        "Production SMTP requires SMTP_HOST, SMTP_USER, SMTP_PASSWORD (or SMTP_PASS), and SMTP_FROM (or SMTP_USER as from)"
      );
    }
    const port = parseSmtpPort(env.SMTP_PORT);
    parseSmtpSecure(env.SMTP_SECURE, port);
  }

  if (kind === "http") {
    const url = (env.EMAIL_HTTP_URL || "").trim();
    if (!url) {
      throw new Error("Production HTTP email requires EMAIL_HTTP_URL");
    }
  }
}

/** สร้างผู้ให้บริการส่งอีเมลตามชนิดที่เลือก */
export function createEmailProvider(kind: EmailProviderKind = resolveEmailProviderKind()): EmailProvider {
  if (kind === "smtp") {
    return new SmtpEmailProvider();
  }
  if (kind === "http") {
    return new HttpApiEmailProvider();
  }
  if (kind === "console") {
    return new ConsoleEmailProvider();
  }
  return new DisabledEmailProvider();
}

/** คืน provider เดิมจนกว่าผู้ดูแลจะเปลี่ยนวิธีส่ง */
export function getEmailProvider(): EmailProvider {
  const kind = resolveEmailProviderKind();
  if (cachedProvider?.name !== kind) {
    cachedProvider = createEmailProvider(kind);
  }
  return cachedProvider!;
}

/** ใช้ในเทสเท่านั้น — รีเซ็ต cache ของ provider และสถานะคำเตือนตอนเริ่มระบบ */
export function resetEmailProviderCache(): void {
  cachedProvider = null;
  loggedDisabledStartupWarning = false;
}

/** ต่อท้ายลิงก์เข้าสู่ระบบให้อีเมลที่ยังไม่มีลิงก์ของ NUCare ผู้รับจึงเปิดหน้าทำงานของตัวเองได้จากอีเมล */
function withLoginLink({ text, html }: Pick<EmailMessage, "text" | "html">): Pick<EmailMessage, "text" | "html"> {
  const origin = getPrimaryClientOrigin();
  const link = `${origin}/?auth=login`;
  return {
    text: text.includes(origin) ? text : `${text}\n\nเข้าสู่ระบบ: ${link}`,
    html: !html || html.includes(origin) ? html : `${html}<p><a href="${link}">เข้าสู่ระบบ</a></p>`,
  };
}

/** ส่งอีเมลธุรกรรมผ่าน provider ที่ตั้งค่าไว้ */
export async function sendAppEmail(message: EmailMessage): Promise<EmailSendResult> {
  const to = message.to.trim();
  if (!to || !to.includes("@")) {
    return { ok: false, provider: getEmailProvider().name, skipped: true, error: "Invalid recipient email" };
  }

  return getEmailProvider().send({
    ...message,
    to,
    subject: message.subject.trim(),
    ...withLoginLink({ text: message.text.trim(), html: message.html?.trim() || undefined }),
  });
}
