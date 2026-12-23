import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import nodemailer from "nodemailer";
import { logger } from "../logger";
import { assertRequiredConfiguration } from "../startup-config";
import {
  assertEmailReadyForEnvironment,
  createEmailProvider,
  parseSmtpPort,
  parseSmtpSecure,
  resetEmailProviderCache,
  resolveEmailProviderKind,
  sendAppEmail,
} from "./index";
import {
  ConsoleEmailProvider,
  DisabledEmailProvider,
  HttpApiEmailProvider,
  SmtpEmailProvider,
} from "./providers";

describe("email provider factory & SMTP configuration", () => {
  it("defaults to disabled when SMTP is not configured in both dev and production", () => {
    assert.equal(resolveEmailProviderKind({ NODE_ENV: "development" }), "disabled");
    assert.equal(resolveEmailProviderKind({ NODE_ENV: "production" }), "disabled");
  });

  it("auto-selects smtp when SMTP_HOST, SMTP_USER, and SMTP_PASSWORD or SMTP_PASSWORD_FILE are configured", (t) => {
    assert.equal(
      resolveEmailProviderKind({
        NODE_ENV: "production",
        SMTP_HOST: "smtp.kku.ac.th",
        SMTP_USER: "nucare@kku.ac.th",
        SMTP_PASSWORD: "secret-password",
      }),
      "smtp"
    );

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nucare-smtp-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const passFile = path.join(dir, "smtp_password.txt");
    fs.writeFileSync(passFile, "file-secret-password\n", "utf8");

    assert.equal(
      resolveEmailProviderKind({
        NODE_ENV: "production",
        SMTP_HOST: "smtp.kku.ac.th",
        SMTP_USER: "nucare@kku.ac.th",
        SMTP_PASSWORD_FILE: passFile,
      }),
      "smtp"
    );

    // ขาด SMTP_HOST -> ห้าม fallback ไป smtp.gmail.com ต้องปิดการส่ง
    assert.equal(
      resolveEmailProviderKind({
        NODE_ENV: "production",
        SMTP_USER: "nucare@kku.ac.th",
        SMTP_PASSWORD: "secret-password",
      }),
      "disabled"
    );
  });

  it("allows console provider only when explicitly set or ALLOW_CONSOLE_EMAIL=true in non-production", () => {
    assert.equal(resolveEmailProviderKind({ NODE_ENV: "development", EMAIL_PROVIDER: "console" }), "console");
    assert.equal(resolveEmailProviderKind({ NODE_ENV: "development", ALLOW_CONSOLE_EMAIL: "true" }), "console");
    assert.equal(resolveEmailProviderKind({ NODE_ENV: "production", EMAIL_PROVIDER: "console" }), "disabled");
    assert.equal(resolveEmailProviderKind({ NODE_ENV: "production", ALLOW_CONSOLE_EMAIL: "true" }), "disabled");
  });

  it("parses SMTP_SECURE strictly (true/false/1/0/yes/no) and defaults by port when unset", () => {
    assert.equal(parseSmtpSecure(undefined, 587), false);
    assert.equal(parseSmtpSecure("", 587), false);
    assert.equal(parseSmtpSecure(undefined, 465), true);
    assert.equal(parseSmtpSecure("   ", 465), true);

    for (const truthy of ["true", "TRUE", "1", "yes", " Yes "]) {
      assert.equal(parseSmtpSecure(truthy, 587), true);
    }
    for (const falsy of ["false", "FALSE", "0", "no", " No "]) {
      assert.equal(parseSmtpSecure(falsy, 465), false);
    }
    for (const invalid of ["maybe", "on", "off", "2", "tru"]) {
      assert.throws(() => parseSmtpSecure(invalid, 587), /Invalid SMTP_SECURE/);
    }

    assert.equal(parseSmtpPort(undefined), 587);
    assert.equal(parseSmtpPort("465"), 465);
    assert.throws(() => parseSmtpPort("0"), /Invalid SMTP_PORT/);
    assert.throws(() => parseSmtpPort("587abc"), /Invalid SMTP_PORT/);
  });

  it("warns once and does not crash production startup when email is unconfigured", (t) => {
    resetEmailProviderCache();
    const warn = t.mock.method(logger, "warn", () => undefined);

    assert.doesNotThrow(() => assertEmailReadyForEnvironment({ NODE_ENV: "production" }));
    assert.doesNotThrow(() => assertEmailReadyForEnvironment({ NODE_ENV: "production" }));
    assert.equal(warn.mock.callCount(), 1);
  });

  it("requires explicit SMTP_HOST, credentials, valid port, and valid SMTP_SECURE when EMAIL_PROVIDER=smtp in production", () => {
    assert.throws(
      () =>
        assertEmailReadyForEnvironment({
          NODE_ENV: "production",
          EMAIL_PROVIDER: "smtp",
          SMTP_USER: "mail@example.com",
          SMTP_PASSWORD: "secret",
        }),
      /SMTP_HOST/
    );

    assert.throws(
      () =>
        assertEmailReadyForEnvironment({
          NODE_ENV: "production",
          EMAIL_PROVIDER: "smtp",
          SMTP_HOST: "smtp.example.com",
          SMTP_USER: "mail@example.com",
          SMTP_PASSWORD: "secret",
          SMTP_SECURE: "maybe",
        }),
      /Invalid SMTP_SECURE/
    );

    assert.doesNotThrow(() =>
      assertEmailReadyForEnvironment({
        NODE_ENV: "production",
        EMAIL_PROVIDER: "smtp",
        SMTP_HOST: "smtp.example.com",
        SMTP_USER: "mail@example.com",
        SMTP_PASSWORD: "secret",
        SMTP_FROM: "NUCARE <mail@example.com>",
      })
    );
  });

  it("creates providers by kind", () => {
    assert.ok(createEmailProvider("disabled") instanceof DisabledEmailProvider);
    assert.ok(createEmailProvider("console") instanceof ConsoleEmailProvider);
    assert.ok(createEmailProvider("smtp") instanceof SmtpEmailProvider);
    assert.ok(createEmailProvider("http") instanceof HttpApiEmailProvider);
  });

  it("disabled provider skips delivery, logs at info without leaking recipient, and never claims success", async (t) => {
    const previous = process.env;
    t.after(() => {
      process.env = previous;
      resetEmailProviderCache();
    });
    process.env = { NODE_ENV: "production" };
    resetEmailProviderCache();

    const infoCalls: Array<{ msg: string; fields: unknown }> = [];
    t.mock.method(logger, "info", (msg: string, fields?: unknown) => {
      infoCalls.push({ msg, fields });
    });

    const result = await sendAppEmail({
      to: "student.test@nucare.local",
      subject: "เตือนทำแบบประเมิน",
      text: "กรุณาเข้าสู่ระบบ NuCare",
    });

    assert.deepEqual(result, { ok: false, provider: "disabled", skipped: true });
    assert.equal(infoCalls.length, 1);
    assert.equal(infoCalls[0].msg, "email.skipped");
    assert.doesNotMatch(JSON.stringify(infoCalls[0]), /student\.test@nucare\.local|เตือนทำแบบประเมิน/);
  });

  it("skips invalid recipients without throwing", async (t) => {
    const previous = process.env;
    t.after(() => {
      process.env = previous;
      resetEmailProviderCache();
    });
    process.env = { NODE_ENV: "development", EMAIL_PROVIDER: "console" };
    resetEmailProviderCache();

    const result = await sendAppEmail({
      to: "not-an-email",
      subject: "ทดสอบ",
      text: "ข้อความ",
    });
    assert.equal(result.ok, false);
    assert.equal(result.skipped, true);
  });

  it("console skips delivery and does not log recipient or message in non-production", async (t) => {
    const previous = process.env;
    t.after(() => {
      process.env = previous;
      resetEmailProviderCache();
    });
    process.env = { NODE_ENV: "development", EMAIL_PROVIDER: "console" };
    resetEmailProviderCache();
    const log = t.mock.method(console, "info", () => undefined);
    const result = await sendAppEmail({
      to: "student.test@nucare.local",
      subject: "เตือนทำแบบประเมิน",
      text: "กรุณาเข้าสู่ระบบ NuCare",
    });
    assert.deepEqual(result, { ok: false, provider: "console", skipped: true });
    assert.equal(log.mock.callCount(), 0);
  });

  it("adds the login link once and leaves messages that already link to NUCare alone", async (t) => {
    const previous = process.env;
    t.after(() => {
      process.env = previous;
      resetEmailProviderCache();
    });
    process.env = {
      NODE_ENV: "development",
      EMAIL_PROVIDER: "http",
      EMAIL_HTTP_URL: "https://mail.example.invalid/send",
      CLIENT_ORIGIN: "https://nucare.example.invalid,https://spare.example.invalid",
    };
    resetEmailProviderCache();
    const sent: { text: string; html: string | null }[] = [];
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 202 });
    });
    const send = (message: { text: string; html?: string }) =>
      sendAppEmail({ to: "staff@test.invalid", subject: "Fixture", ...message });
    const link = "https://nucare.example.invalid/?auth=login";
    const linked = "เปิดให้ทำแล้ว https://nucare.example.invalid/student/assessment";

    await send({ text: "มีเรื่องรอตอบ" });
    await send({ text: "มีเรื่องรอตอบ", html: "<p>มีเรื่องรอตอบ</p>" });
    await send({ text: linked, html: `<p>${linked}</p>` });

    assert.deepEqual(sent.map(({ text, html }) => [text, html]), [
      [`มีเรื่องรอตอบ\n\nเข้าสู่ระบบ: ${link}`, null],
      [`มีเรื่องรอตอบ\n\nเข้าสู่ระบบ: ${link}`, `<p>มีเรื่องรอตอบ</p><p><a href="${link}">เข้าสู่ระบบ</a></p>`],
      [linked, `<p>${linked}</p>`],
    ]);
  });

  it("requires explicit SMTP_HOST (never falls back to smtp.gmail.com) and counts SMTP only when accepted", async (t) => {
    const previous = process.env;
    t.after(() => {
      process.env = previous;
    });

    // ขาด SMTP_HOST -> skip ทันที
    process.env = { NODE_ENV: "production", SMTP_USER: "fixture", SMTP_PASSWORD: "fixture" };
    const provider = new SmtpEmailProvider();
    const message = { to: "student@test.invalid", subject: "Fixture", text: "Fixture" };
    const missingHost = await provider.send(message);
    assert.equal(missingHost.ok, false);
    assert.equal(missingHost.skipped, true);

    // ตั้ง SMTP_HOST + พอร์ต 587 (SMTP_SECURE ว่าง -> false + requireTLS: true ใน prod)
    process.env = {
      NODE_ENV: "production",
      SMTP_HOST: "smtp.faculty.test",
      SMTP_PORT: "587",
      SMTP_USER: "fixture",
      SMTP_PASSWORD: "fixture",
    };
    let accepted: string[] = [];
    t.mock.method(
      nodemailer,
      "createTransport",
      (options: { host: string; port: number; secure: boolean; requireTLS: boolean }) => {
        assert.equal(options.host, "smtp.faculty.test");
        assert.equal(options.port, 587);
        assert.equal(options.secure, false);
        assert.equal(options.requireTLS, true);
        return { sendMail: async () => ({ accepted }) };
      }
    );
    assert.equal((await provider.send(message)).ok, false);
    accepted = [message.to];
    assert.equal((await provider.send(message)).ok, true);
  });

  it("validates explicitly selected real providers in startup configuration", (t) => {
    const previous = process.env;
    t.after(() => {
      process.env = previous;
      resetEmailProviderCache();
    });
    process.env = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://fixture@127.0.0.1:1/nucare_test",
      JWT_ACCESS_SECRET: "access-fixture".repeat(3),
      JWT_REFRESH_SECRET: "refresh-fixture".repeat(3),
      FIELD_ENCRYPTION_KEYS: `fixture:${randomBytes(32).toString("base64")}`,
      EMAIL_PROVIDER: "smtp",
      CHAT_PROVIDER: "kku",
      STUDENT_AI_CHAT_ENABLED: "true",
      ALLOW_MOCK_CHAT: "true",
    };
    assert.throws(assertRequiredConfiguration, /SMTP_HOST/);
    process.env.SMTP_HOST = "smtp.example.test";
    process.env.SMTP_USER = "fixture";
    process.env.SMTP_PASSWORD = "fixture";
    process.env.SMTP_PORT = "0";
    assert.throws(assertRequiredConfiguration, /SMTP_PORT/);
    process.env.SMTP_PORT = "587";
    assert.throws(assertRequiredConfiguration, /AI_API_KEY/);
    process.env.AI_API_KEY = "fixture";
    assert.doesNotThrow(assertRequiredConfiguration);
    delete process.env.AI_API_KEY;
    process.env.STUDENT_AI_CHAT_ENABLED = "false";
    assert.doesNotThrow(assertRequiredConfiguration);
  });

  it("http provider skips when EMAIL_HTTP_URL missing", async (t) => {
    const previous = process.env.EMAIL_HTTP_URL;
    t.after(() => {
      process.env.EMAIL_HTTP_URL = previous;
    });
    delete process.env.EMAIL_HTTP_URL;
    const provider = new HttpApiEmailProvider();
    const result = await provider.send({
      to: "a@b.com",
      subject: "x",
      text: "y",
    });
    assert.equal(result.ok, false);
    assert.equal(result.skipped, true);
  });
});
