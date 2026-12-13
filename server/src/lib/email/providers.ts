import nodemailer from "nodemailer";
import type { EmailMessage, EmailProvider, EmailSendResult } from "./types";

const readEnv = (key: string): string | undefined => {
  const value = process.env[key];
  return value && value.trim() ? value.trim() : undefined;
};

/** โหมดจำลอง ไม่ส่งอีเมลและไม่บันทึกข้อมูลผู้รับหรือเนื้อหา */
export class ConsoleEmailProvider implements EmailProvider {
  readonly name = "console";

  async send(): Promise<EmailSendResult> {
    return { ok: false, provider: this.name, skipped: true };
  }
}

/** ส่งผ่าน SMTP มาตรฐาน (Gmail / Office365 / เมลคณะ) */
export class SmtpEmailProvider implements EmailProvider {
  readonly name = "smtp";

  async send(message: EmailMessage): Promise<EmailSendResult> {
    const host = readEnv("SMTP_HOST") || "smtp.gmail.com";
    const port = Number(readEnv("SMTP_PORT") || "587");
    const secure = `${readEnv("SMTP_SECURE") || "false"}`.toLowerCase() !== "false";
    const user = readEnv("SMTP_USER");
    const pass = readEnv("SMTP_PASS");
    const from = readEnv("SMTP_FROM") || user;

    if (!user || !pass || !from) {
      return {
        ok: false,
        provider: this.name,
        skipped: true,
        error: "SMTP_USER / SMTP_PASS / SMTP_FROM is not configured",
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
    const url = readEnv("EMAIL_HTTP_URL");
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
    const token = readEnv("EMAIL_HTTP_TOKEN");
    const authHeader = readEnv("EMAIL_HTTP_AUTH_HEADER") || "Authorization";
    if (token) {
      headers[authHeader] = token.startsWith("Bearer ") ? token : `Bearer ${token}`;
    }

    const toKey = readEnv("EMAIL_HTTP_FIELD_TO") || "to";
    const subjectKey = readEnv("EMAIL_HTTP_FIELD_SUBJECT") || "subject";
    const textKey = readEnv("EMAIL_HTTP_FIELD_TEXT") || "text";
    const htmlKey = readEnv("EMAIL_HTTP_FIELD_HTML") || "html";
    const fromKey = readEnv("EMAIL_HTTP_FIELD_FROM") || "from";
    const fromValue = readEnv("EMAIL_HTTP_FROM") || readEnv("SMTP_FROM");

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
