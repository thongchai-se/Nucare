import fs from "node:fs";
import nodemailer from "nodemailer";
import { logger } from "../logger";
import type { EmailMessage, EmailProvider, EmailSendResult } from "./types";

const readEnvFrom = (env: NodeJS.ProcessEnv, key: string): string | undefined => {
  const value = env[key];
  return value && value.trim() ? value.trim() : undefined;
};

const readSecretFile = (filePath: string | undefined): string | undefined => {
  if (!filePath) {
    return undefined;
  }
  try {
    const content = fs.readFileSync(filePath, "utf8").trim();
    return content || undefined;
  } catch {
    return undefined;
  }
};

/**
 * อ่านรหัสผ่าน SMTP รองรับ SMTP_PASSWORD / SMTP_PASSWORD_FILE
 * และคงความเข้ากันได้กับชื่อเดิม SMTP_PASS / SMTP_PASS_FILE
 */
export function readSmtpPassword(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return (
    readEnvFrom(env, "SMTP_PASSWORD") ??
    readEnvFrom(env, "SMTP_PASS") ??
    readSecretFile(readEnvFrom(env, "SMTP_PASSWORD_FILE")) ??
    readSecretFile(readEnvFrom(env, "SMTP_PASS_FILE"))
  );
}

/** แปลง SMTP_PORT อย่างเข้มงวด (ค่าเริ่มต้น 587) */
export function parseSmtpPort(raw: string | undefined): number {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return 587;
  }
  if (!/^\d+$/.test(trimmed)) {
    throw new Error("Invalid SMTP_PORT: expected an integer between 1 and 65535");
  }
  const port = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Invalid SMTP_PORT: expected an integer between 1 and 65535");
  }
  return port;
}

/**
 * แปลง SMTP_SECURE อย่างเข้มงวด: รับเฉพาะ true/false/1/0/yes/no
 * ถ้าไม่ตั้งค่า: พอร์ต 465 เป็น true และพอร์ต 587 (หรืออื่น ๆ) เป็น false
 */
export function parseSmtpSecure(raw: string | undefined, port: number): boolean {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return port === 465;
  }
  const normalized = trimmed.toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") {
    return true;
  }
  if (normalized === "false" || normalized === "0" || normalized === "no") {
    return false;
  }
  throw new Error("Invalid SMTP_SECURE: expected true, false, 1, 0, yes, or no");
}

/** ตรวจว่ามีการตั้งค่า SMTP ครบ (SMTP_HOST + SMTP_USER + รหัสผ่าน) หรือไม่ */
export function isSmtpConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(
    readEnvFrom(env, "SMTP_HOST") &&
      readEnvFrom(env, "SMTP_USER") &&
      readSmtpPassword(env)
  );
}

/** โหมดปิดการส่งอีเมล — ข้ามการส่ง บันทึก log ระดับ info โดยไม่รั่วผู้รับ/เนื้อหา และไม่รายงานว่าส่งสำเร็จ */
export class DisabledEmailProvider implements EmailProvider {
  readonly name = "disabled";

  async send(): Promise<EmailSendResult> {
    logger.info("email.skipped", { provider: this.name, reason: "email_disabled" });
    return { ok: false, provider: this.name, skipped: true };
  }
}

/** โหมดจำลองสำหรับสภาพแวดล้อมพัฒนาเท่านั้น — ไม่ส่งอีเมลและไม่บันทึกข้อมูลผู้รับหรือเนื้อหา */
export class ConsoleEmailProvider implements EmailProvider {
  readonly name = "console";

  async send(): Promise<EmailSendResult> {
    return { ok: false, provider: this.name, skipped: true };
  }
}

/** ส่งผ่าน SMTP มาตรฐาน (ต้องระบุ SMTP_HOST ชัดเจน ไม่ fallback ไป smtp.gmail.com) */
export class SmtpEmailProvider implements EmailProvider {
  readonly name = "smtp";

  async send(message: EmailMessage): Promise<EmailSendResult> {
    const host = readEnvFrom(process.env, "SMTP_HOST");
    const user = readEnvFrom(process.env, "SMTP_USER");
    const pass = readSmtpPassword(process.env);
    const from = readEnvFrom(process.env, "SMTP_FROM") || user;

    if (!host || !user || !pass || !from) {
      return {
        ok: false,
        provider: this.name,
        skipped: true,
        error: "SMTP_HOST / SMTP_USER / SMTP_PASSWORD / SMTP_FROM is not configured",
      };
    }

    let port: number;
    let secure: boolean;
    try {
      port = parseSmtpPort(readEnvFrom(process.env, "SMTP_PORT"));
      secure = parseSmtpSecure(readEnvFrom(process.env, "SMTP_SECURE"), port);
    } catch (error) {
      return {
        ok: false,
        provider: this.name,
        error: error instanceof Error ? error.message : "Invalid SMTP configuration",
      };
    }

    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        requireTLS: process.env.NODE_ENV === "production" && !secure,
        auth: { user, pass },
      });
      const delivery = await transporter.sendMail({
        from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      return delivery.accepted.length > 0
        ? { ok: true, provider: this.name }
        : { ok: false, provider: this.name, error: "SMTP did not accept the recipient" };
    } catch {
      return {
        ok: false,
        provider: this.name,
        error: "SMTP send failed",
      };
    }
  }
}

/**
 * ส่งผ่าน HTTP API ของมหาวิทยาลัย / เกตเวย์ภายนอก
 * ตั้ง EMAIL_HTTP_URL + optional EMAIL_HTTP_TOKEN / EMAIL_HTTP_AUTH_HEADER
 * Body มาตรฐาน: { to, subject, text, html, from? } — ปรับชื่อฟิลด์ได้ด้วย EMAIL_HTTP_FIELD_*
 */
export class HttpApiEmailProvider implements EmailProvider {
  readonly name = "http";

  async send(message: EmailMessage): Promise<EmailSendResult> {
    const url = readEnvFrom(process.env, "EMAIL_HTTP_URL");
    if (!url) {
      return {
        ok: false,
        provider: this.name,
        skipped: true,
        error: "EMAIL_HTTP_URL is not configured",
      };
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    const token = readEnvFrom(process.env, "EMAIL_HTTP_TOKEN");
    const authHeader = readEnvFrom(process.env, "EMAIL_HTTP_AUTH_HEADER") || "Authorization";
    if (token) {
      headers[authHeader] = token.startsWith("Bearer ") ? token : `Bearer ${token}`;
    }

    const toKey = readEnvFrom(process.env, "EMAIL_HTTP_FIELD_TO") || "to";
    const subjectKey = readEnvFrom(process.env, "EMAIL_HTTP_FIELD_SUBJECT") || "subject";
    const textKey = readEnvFrom(process.env, "EMAIL_HTTP_FIELD_TEXT") || "text";
    const htmlKey = readEnvFrom(process.env, "EMAIL_HTTP_FIELD_HTML") || "html";
    const fromKey = readEnvFrom(process.env, "EMAIL_HTTP_FIELD_FROM") || "from";
    const fromValue = readEnvFrom(process.env, "EMAIL_HTTP_FROM") || readEnvFrom(process.env, "SMTP_FROM");

    const payload: Record<string, string | null> = {
      [toKey]: message.to,
      [subjectKey]: message.subject,
      [textKey]: message.text,
      [htmlKey]: message.html ?? null,
    };
    if (fromValue) {
      payload[fromKey] = fromValue;
    }

    try {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {
        return {
          ok: false,
          provider: this.name,
          error: `Email gateway returned HTTP ${response.status}`,
        };
      }

      return { ok: true, provider: this.name };
    } catch {
      return {
        ok: false,
        provider: this.name,
        error: "HTTP email send failed",
      };
    }
  }
}
