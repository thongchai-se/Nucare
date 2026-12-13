import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import nodemailer from "nodemailer";
import {
  assertEmailReadyForEnvironment,
  createEmailProvider,
  resetEmailProviderCache,
  resolveEmailProviderKind,
  sendAppEmail,
} from "./index";
import { ConsoleEmailProvider, HttpApiEmailProvider, SmtpEmailProvider } from "./providers";
import { assertRequiredConfiguration } from "../startup-config";

describe("email provider factory", () => {
  it("defaults to console provider kind", () => {
    const previous = process.env.EMAIL_PROVIDER;
    delete process.env.EMAIL_PROVIDER;
    assert.equal(resolveEmailProviderKind(), "console");
    process.env.EMAIL_PROVIDER = previous;
  });

  it("blocks console email in production unless explicitly allowed", () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousProvider = process.env.EMAIL_PROVIDER;
    const previousAllow = process.env.ALLOW_CONSOLE_EMAIL;
    process.env.NODE_ENV = "production";
    process.env.EMAIL_PROVIDER = "console";
    delete process.env.ALLOW_CONSOLE_EMAIL;
    assert.throws(() => assertEmailReadyForEnvironment(), /EMAIL_PROVIDER/);
    process.env.ALLOW_CONSOLE_EMAIL = "true";
    assert.doesNotThrow(() => assertEmailReadyForEnvironment());
    process.env.NODE_ENV = previousNodeEnv;
    process.env.EMAIL_PROVIDER = previousProvider;
    process.env.ALLOW_CONSOLE_EMAIL = previousAllow;
  });

  it("requires SMTP credentials when EMAIL_PROVIDER=smtp in production", () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousProvider = process.env.EMAIL_PROVIDER;
    const previousAllow = process.env.ALLOW_CONSOLE_EMAIL;
    const previousUser = process.env.SMTP_USER;
    const previousPass = process.env.SMTP_PASS;
    const previousFrom = process.env.SMTP_FROM;
    process.env.NODE_ENV = "production";
    process.env.EMAIL_PROVIDER = "smtp";
    delete process.env.ALLOW_CONSOLE_EMAIL;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.SMTP_FROM;
    assert.throws(() => assertEmailReadyForEnvironment(), /SMTP_USER/);
    process.env.SMTP_USER = "mail@example.com";
    process.env.SMTP_PASS = "secret";
    process.env.SMTP_FROM = "NUCARE <mail@example.com>";
    assert.doesNotThrow(() => assertEmailReadyForEnvironment());
    process.env.NODE_ENV = previousNodeEnv;
    process.env.EMAIL_PROVIDER = previousProvider;
    process.env.ALLOW_CONSOLE_EMAIL = previousAllow;
    process.env.SMTP_USER = previousUser;
    process.env.SMTP_PASS = previousPass;
    process.env.SMTP_FROM = previousFrom;
  });

  it("creates providers by kind", () => {
    assert.ok(createEmailProvider("console") instanceof ConsoleEmailProvider);
    assert.ok(createEmailProvider("smtp") instanceof SmtpEmailProvider);
    assert.ok(createEmailProvider("http") instanceof HttpApiEmailProvider);
  });

  it("skips invalid recipients without throwing", async () => {
    resetEmailProviderCache();
    process.env.EMAIL_PROVIDER = "console";
    const result = await sendAppEmail({
      to: "not-an-email",
      subject: "ทดสอบ",
      text: "ข้อความ",
    });
    assert.equal(result.ok, false);
    assert.equal(result.skipped, true);
  });

  it("console skips delivery and does not log recipient or message", async (t) => {
    resetEmailProviderCache();
    process.env.EMAIL_PROVIDER = "console";
    const log = t.mock.method(console, "info", () => undefined);
    const result = await sendAppEmail({
      to: "student.test@nucare.local",
      subject: "เตือนทำแบบประเมิน",
      text: "กรุณาเข้าสู่ระบบ NuCare",
    });
    assert.deepEqual(result, { ok: false, provider: "console", skipped: true });
    assert.equal(log.mock.callCount(), 0);
  });

  it("counts SMTP only when the provider accepted a recipient", async (t) => {
    const previous = process.env;
    process.env = { ...previous, NODE_ENV: "production", SMTP_USER: "fixture", SMTP_PASS: "fixture", SMTP_SECURE: "false" };
    t.after(() => { process.env = previous; });
    let accepted: string[] = [];
    t.mock.method(nodemailer, "createTransport", (options: { requireTLS: boolean }) => {
      assert.equal(options.requireTLS, true);
      return { sendMail: async () => ({ accepted }) };
    });
    const provider = new SmtpEmailProvider();
    const message = { to: "student@test.invalid", subject: "Fixture", text: "Fixture" };
    assert.equal((await provider.send(message)).ok, false);
    accepted = [message.to];
    assert.equal((await provider.send(message)).ok, true);
  });

  it("validates the selected real providers even when simulation was allowed", (t) => {
    const previous = process.env;
    t.after(() => { process.env = previous; });
    process.env = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://fixture@127.0.0.1:1/nucare_test",
      JWT_ACCESS_SECRET: "access-fixture".repeat(3),
      JWT_REFRESH_SECRET: "refresh-fixture".repeat(3),
      FIELD_ENCRYPTION_KEYS: `fixture:${randomBytes(32).toString("base64")}`,
      EMAIL_PROVIDER: "smtp",
      ALLOW_CONSOLE_EMAIL: "true",
      CHAT_PROVIDER: "kku",
      STUDENT_AI_CHAT_ENABLED: "true",
      ALLOW_MOCK_CHAT: "true",
    };
    assert.throws(assertRequiredConfiguration, /SMTP_USER/);
    process.env.SMTP_USER = "fixture";
    process.env.SMTP_PASS = "fixture";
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

  it("smtp provider skips when credentials missing", async () => {
    const provider = new SmtpEmailProvider();
    const previousUser = process.env.SMTP_USER;
    const previousPass = process.env.SMTP_PASS;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    const result = await provider.send({
      to: "a@b.com",
      subject: "x",
      text: "y",
    });
    assert.equal(result.ok, false);
    assert.equal(result.skipped, true);
    process.env.SMTP_USER = previousUser;
    process.env.SMTP_PASS = previousPass;
  });

  it("http provider skips when EMAIL_HTTP_URL missing", async () => {
    const provider = new HttpApiEmailProvider();
    const previous = process.env.EMAIL_HTTP_URL;
    delete process.env.EMAIL_HTTP_URL;
    const result = await provider.send({
      to: "a@b.com",
      subject: "x",
      text: "y",
    });
    assert.equal(result.ok, false);
    assert.equal(result.skipped, true);
    process.env.EMAIL_HTTP_URL = previous;
  });
});
