import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ErrorEvent } from "@sentry/node";
import {
  initErrorMonitoring,
  isErrorMonitoringEnabled,
  parseTracesSampleRate,
  reportCriticalSecurityEvent,
  scrubSentryEvent,
  sendSecurityAlertWebhook,
} from "./monitoring";

describe("error monitoring & Sentry scrubbing (offline)", () => {
  it("stays disabled without errors when SENTRY_DSN is unset", () => {
    assert.equal(initErrorMonitoring({}), false);
    assert.equal(isErrorMonitoringEnabled(), false);
  });

  it("parses SENTRY_TRACES_SAMPLE_RATE safely with default 0", () => {
    assert.equal(parseTracesSampleRate(undefined), 0);
    assert.equal(parseTracesSampleRate(""), 0);
    assert.equal(parseTracesSampleRate("invalid"), 0);
    assert.equal(parseTracesSampleRate("-0.5"), 0);
    assert.equal(parseTracesSampleRate("0.25"), 0.25);
    assert.equal(parseTracesSampleRate("5"), 1);
  });

  it("scrubs request bodies, cookies, auth headers, query strings, and user emails in beforeSend", () => {
    const event: ErrorEvent = {
      type: undefined,
      message: "Auth failed for student@kku.ac.th Bearer tok_secret_123",
      request: {
        url: "https://nucare.example/api/auth/login?token=secret123",
        query_string: "token=secret123",
        data: { password: "my-password", healthNote: "sensitive" },
        cookies: { accessToken: "cookie-secret", refreshToken: "refresh-secret" },
        headers: {
          Authorization: "Bearer header-secret",
          Cookie: "accessToken=abc",
          "Set-Cookie": "refreshToken=xyz",
          "X-Api-Key": "kku-secret",
          "User-Agent": "Mozilla/5.0",
          "X-Request-Id": "11111111-2222-3333-4444-555555555555",
        },
      },
      user: {
        id: "user-123",
        email: "student@kku.ac.th",
        ip_address: "203.0.113.10",
        username: "student1",
      },
      extra: {
        password: "hidden",
        body: "chat content",
        safeKey: "ok",
      },
      exception: {
        values: [
          {
            type: "Error",
            value: "Connection failed for postgresql://user:pw@db:5432/nucare",
          },
        ],
      },
      breadcrumbs: [
        {
          message: "Sent email to user@example.org",
          data: { authorization: "Bearer abc", body: "secret body", status: 500 },
        },
      ],
    };

    const scrubbed = scrubSentryEvent(event);

    assert.equal(scrubbed.request?.data, undefined);
    assert.equal(scrubbed.request?.cookies, undefined);
    assert.equal(scrubbed.request?.query_string, undefined);
    assert.equal(scrubbed.request?.url, "https://nucare.example/api/auth/login");
    assert.equal(scrubbed.request?.headers?.Authorization, undefined);
    assert.equal(scrubbed.request?.headers?.Cookie, undefined);
    assert.equal(scrubbed.request?.headers?.["Set-Cookie"], undefined);
    assert.equal(scrubbed.request?.headers?.["X-Api-Key"], undefined);
    assert.equal(scrubbed.request?.headers?.["User-Agent"], "Mozilla/5.0");

    assert.equal(scrubbed.user?.id, "user-123");
    assert.equal(scrubbed.user?.email, undefined);
    assert.equal(scrubbed.user?.ip_address, undefined);
    assert.equal(scrubbed.user?.username, undefined);

    assert.equal(scrubbed.extra?.password, "[REDACTED]");
    assert.equal(scrubbed.extra?.body, "[REDACTED]");
    assert.equal(scrubbed.extra?.safeKey, "ok");

    assert.doesNotMatch(scrubbed.message ?? "", /student@kku\.ac\.th|tok_secret_123/);
    assert.doesNotMatch(scrubbed.exception?.values?.[0]?.value ?? "", /user:pw/);
    assert.doesNotMatch(scrubbed.breadcrumbs?.[0]?.message ?? "", /user@example\.org/);
    assert.equal(scrubbed.breadcrumbs?.[0]?.data?.authorization, "[REDACTED]");
    assert.equal(scrubbed.breadcrumbs?.[0]?.data?.body, "[REDACTED]");
    assert.equal(scrubbed.breadcrumbs?.[0]?.data?.status, 500);
  });

  it("handles ALERT_WEBHOOK_URL cleanly: disabled when unset, posts JSON on CRITICAL, never throws on failure", async () => {
    let called = 0;
    const mockFetch: typeof fetch = async () => {
      called += 1;
      return new Response(null, { status: 200 });
    };

    // unset => no-op
    const unsetOk = await sendSecurityAlertWebhook(
      { action: "auth.refresh.reuse-detected" },
      { webhookUrl: "", fetchImpl: mockFetch }
    );
    assert.equal(unsetOk, false);
    assert.equal(called, 0);

    // non-CRITICAL => skipped
    await reportCriticalSecurityEvent(
      { action: "auth.login.failed" },
      { webhookUrl: "https://alerts.example.invalid/hook", fetchImpl: mockFetch }
    );
    assert.equal(called, 0);

    // CRITICAL => posts sanitized JSON
    let receivedBody: Record<string, unknown> | null = null;
    await reportCriticalSecurityEvent(
      {
        action: "security.privilege-probe",
        actorUserId: "u-1",
        requestId: "11111111-2222-3333-4444-555555555555",
        metadata: { email: "leak@example.com", path: "/api/admin/users" },
      },
      {
        webhookUrl: "https://alerts.example.invalid/hook",
        environment: "production",
        fetchImpl: async (_url, init) => {
          receivedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return new Response(null, { status: 204 });
        },
      }
    );

    assert.ok(receivedBody);
    assert.equal((receivedBody as Record<string, unknown>).severity, "CRITICAL");
    assert.equal((receivedBody as Record<string, unknown>).action, "security.privilege-probe");
    assert.equal((receivedBody as Record<string, unknown>).requestId, "11111111-2222-3333-4444-555555555555");
    assert.deepEqual((receivedBody as Record<string, unknown>).metadata, {
      email: "[REDACTED]",
      path: "/api/admin/users",
    });

    // failure => logged, not thrown
    const failedOk = await sendSecurityAlertWebhook(
      { action: "auth.refresh.reuse-detected" },
      {
        webhookUrl: "https://alerts.example.invalid/hook",
        fetchImpl: async () => {
          throw new Error("network down");
        },
      }
    );
    assert.equal(failedOk, false);
  });
});
