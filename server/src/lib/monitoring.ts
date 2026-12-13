import * as Sentry from "@sentry/node";
import type { ErrorEvent } from "@sentry/node";
import { logger, redactLogData, scrubLogString } from "./logger";
import { getCurrentRequestId } from "./request-context";
import { isCriticalSecurityRedFlag } from "./security-red-flag";

const SENSITIVE_HEADER_NAMES = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
  "x-csrf-token",
]);

const DEFAULT_WEBHOOK_TIMEOUT_MS = 3000;

let sentryEnabled = false;

/** แปลง SENTRY_TRACES_SAMPLE_RATE เป็นค่าระหว่าง 0..1 (ค่าเริ่มต้น 0) */
export function parseTracesSampleRate(raw: string | undefined): number {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return 0;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 0;
  }
  return Math.min(1, parsed);
}

/**
 * ล้างข้อมูลอ่อนไหวก่อนส่งเหตุการณ์ไปยัง Sentry:
 * ลบ request body, cookies, auth headers, query string และอีเมลผู้ใช้
 */
export function scrubSentryEvent<T extends ErrorEvent>(event: T): T {
  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    delete event.request.query_string;

    if (typeof event.request.url === "string") {
      event.request.url = scrubLogString(event.request.url.split("?")[0]);
    }

    if (event.request.headers && typeof event.request.headers === "object") {
      const cleanedHeaders: Record<string, string> = {};
      for (const [key, value] of Object.entries(event.request.headers)) {
        if (SENSITIVE_HEADER_NAMES.has(key.toLowerCase())) {
          continue;
        }
        cleanedHeaders[key] = typeof value === "string" ? scrubLogString(value) : String(value);
      }
      event.request.headers = cleanedHeaders;
    }
  }

  if (event.user) {
    delete event.user.email;
    delete event.user.ip_address;
    delete event.user.username;
    if (Object.keys(event.user).length === 0) {
      delete event.user;
    }
  }

  if (event.extra && typeof event.extra === "object") {
    event.extra = redactLogData(event.extra) as Record<string, unknown>;
  }

  if (typeof event.message === "string") {
    event.message = scrubLogString(event.message);
  }

  if (event.exception?.values) {
    for (const item of event.exception.values) {
      if (typeof item.value === "string") {
        item.value = scrubLogString(item.value);
      }
    }
  }

  if (Array.isArray(event.breadcrumbs)) {
    for (const crumb of event.breadcrumbs) {
      if (typeof crumb.message === "string") {
        crumb.message = scrubLogString(crumb.message);
      }
      if (crumb.data && typeof crumb.data === "object") {
        crumb.data = redactLogData(crumb.data) as Record<string, unknown>;
      }
    }
  }

  return event;
}

/** เริ่มต้น Sentry เฉพาะเมื่อตั้งค่า SENTRY_DSN — ถ้าไม่ตั้งจะปิดเงียบโดยไม่เกิด error */
export function initErrorMonitoring(env: NodeJS.ProcessEnv = process.env): boolean {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn) {
    sentryEnabled = false;
    return false;
  }

  const environment = env.SENTRY_ENVIRONMENT?.trim() || env.NODE_ENV || "development";
  const tracesSampleRate = parseTracesSampleRate(env.SENTRY_TRACES_SAMPLE_RATE);

  Sentry.init({
    dsn,
    environment,
    tracesSampleRate,
    beforeSend(event) {
      return scrubSentryEvent(event);
    },
  });

  sentryEnabled = true;
  logger.info("monitoring.sentry.enabled", { environment, tracesSampleRate });
  return true;
}

/** คืนสถานะว่าเปิด Sentry monitoring อยู่หรือไม่ */
export function isErrorMonitoringEnabled(): boolean {
  return sentryEnabled;
}

/** ส่ง unhandled error จาก Express error handler ไปยัง Sentry เมื่อเปิดใช้งาน */
export function captureUnhandledError(
  error: unknown,
  context?: {
    requestId?: string;
    method?: string;
    path?: string;
    status?: number;
    isOpenConsultation?: boolean;
  }
): void {
  if (!sentryEnabled) {
    return;
  }

  const requestId = context?.requestId ?? getCurrentRequestId();
  Sentry.withScope((scope) => {
    if (requestId) {
      scope.setTag("requestId", requestId);
    }
    if (context?.isOpenConsultation) {
      scope.setTag("area", "open-consultation");
      Sentry.captureException(new Error("[open-consultation] request failed"));
      return;
    }
    if (context?.method) {
      scope.setTag("http.method", context.method);
    }
    if (typeof context?.status === "number") {
      scope.setTag("http.status", String(context.status));
    }
    if (context?.path) {
      scope.setExtra("path", context.path.split("?")[0]);
    }
    Sentry.captureException(error);
  });
}

export type CriticalSecurityEventInput = {
  action: string;
  actorUserId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  ipAddress?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
};

export type AlertWebhookOptions = {
  webhookUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  environment?: string;
};

/** ส่งแจ้งเตือน JSON POST ไปยัง ALERT_WEBHOOK_URL แบบ timeout สั้น (ล้มเหลวให้ log ไม่ throw) */
export async function sendSecurityAlertWebhook(
  input: CriticalSecurityEventInput,
  options: AlertWebhookOptions = {}
): Promise<boolean> {
  const url = (options.webhookUrl ?? process.env.ALERT_WEBHOOK_URL)?.trim();
  if (!url) {
    return false;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      logger.warn("security.alert.webhook_invalid_url", { action: input.action });
      return false;
    }
  } catch {
    logger.warn("security.alert.webhook_invalid_url", { action: input.action });
    return false;
  }

  const requestId = input.requestId ?? getCurrentRequestId() ?? null;
  const payload = {
    event: "security.critical",
    severity: "CRITICAL",
    action: input.action,
    entityType: input.entityType ?? null,
    entityId: input.entityId ?? null,
    actorUserId: input.actorUserId ?? null,
    ipAddress: input.ipAddress ?? null,
    requestId,
    environment: options.environment ?? process.env.SENTRY_ENVIRONMENT?.trim() ?? process.env.NODE_ENV ?? "development",
    timestamp: new Date().toISOString(),
    metadata: input.metadata ? redactLogData(input.metadata) : undefined,
  };

  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_WEBHOOK_TIMEOUT_MS;

  try {
    const response = await fetchFn(parsedUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      logger.warn("security.alert.webhook_http_error", {
        action: input.action,
        status: response.status,
      });
      return false;
    }
    return true;
  } catch (error) {
    logger.warn("security.alert.webhook_failed", {
      action: input.action,
      err: error,
    });
    return false;
  }
}

/** ส่งต่อเหตุการณ์ความปลอดภัยระดับ CRITICAL ไปยัง Sentry และ ALERT_WEBHOOK_URL เมื่อเปิดใช้งาน */
export async function reportCriticalSecurityEvent(
  input: CriticalSecurityEventInput,
  options: AlertWebhookOptions = {}
): Promise<void> {
  if (!isCriticalSecurityRedFlag(input.action)) {
    return;
  }

  const requestId = input.requestId ?? getCurrentRequestId() ?? null;

  if (sentryEnabled) {
    Sentry.withScope((scope) => {
      scope.setLevel("error");
      scope.setTag("security.severity", "CRITICAL");
      scope.setTag("security.action", input.action);
      if (requestId) {
        scope.setTag("requestId", requestId);
      }
      scope.setExtras(
        redactLogData({
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
          actorUserId: input.actorUserId ?? null,
          ipAddress: input.ipAddress ?? null,
          ...(input.metadata ?? {}),
        }) as Record<string, unknown>
      );
      Sentry.captureMessage(`CRITICAL security event: ${input.action}`, "error");
    });
  }

  await sendSecurityAlertWebhook({ ...input, requestId }, options);
}
