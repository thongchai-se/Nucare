import "./lib/env";
import { captureUnhandledError, initErrorMonitoring } from "./lib/monitoring";
import cors from "cors";
import cookieParser from "cookie-parser";
import express, { NextFunction, Request, Response } from "express";
import { readEnv } from "./lib/env";
import { checkDatabaseHealth } from "./lib/health";
import { logger } from "./lib/logger";
import { ensureFirstAdmin } from "./seed/admin-seed";
import { ensureGhq28Survey } from "./seed/ghq28-survey";
import { ensureRuntimeSettings } from "./lib/runtime-settings";
import { prisma } from "./lib/prisma";
import { resolveUnhandledHttpError } from "./lib/http-error-message";
import { resolveSiteMediaFile } from "./lib/site-media";
import { purgeExpiredAuditLogs } from "./lib/audit-log";
import { healthRetentionCutoff, purgeExpiredStudentHealthData, resolveHealthDataRetentionDays } from "./lib/health-data-retention";
import { purgeDecidedAccessRequests } from "./lib/access-request";
import { finishErasureProfileCleanup, purgeExpiredStudentAccounts } from "./lib/student-erasure";
import { purgeStaleStudentChatMemories } from "./lib/student-chat/memory";
import { materializeDueWaves } from "./lib/survey-auto-schedule";
import { ensureFollowUpSurveys } from "./seed/follow-up-surveys";
import { escalationHours } from "./lib/escalation-config";
import { scheduleEscalations } from "./lib/escalation-scheduler";
import { scheduleAppointmentRollover } from "./lib/appointment-lifecycle";
import { resolveAuthCookieSecure } from "./lib/auth-cookie";
import { assertRequiredConfiguration } from "./lib/startup-config";
import { isUnsafeMethodOriginAllowed, parseAllowedClientOrigins } from "./lib/request-origin";
import { flushTrafficLogs, isOpenConsultationApiPath, purgeExpiredTrafficLogs, sanitizeTrafficPath, trafficLogMiddleware } from "./lib/traffic-log";
import { purgeExpiredOpenConsultations } from "./lib/open-consultation";
import adminRoutes from "./routes/admin.routes";
import alertsRoutes from "./routes/alerts.routes";
import authRoutes from "./routes/auth.routes";
import consentRoutes from "./routes/consent.routes";
import advisorRoutes from "./routes/advisor.routes";
import executiveRoutes from "./routes/executive.routes";
import instructorRoutes from "./routes/instructor.routes";
import mentalHealthRoutes from "./routes/mental-health.routes";
import siteMediaRoutes from "./routes/site-media.routes";
import siteSettingsRoutes from "./routes/site-settings.routes";
import serviceEvaluationRoutes from "./routes/service-evaluation.routes";
import { maintenanceMiddleware } from "./middleware/maintenance.middleware";
import { requestIdMiddleware } from "./middleware/request-id.middleware";
import studentRoutes from "./routes/student.routes";
import studentDevelopmentRoutes from "./routes/student-development.routes";
import { apiRateLimit, apiWriteRateLimit } from "./middleware/rate-limit.middleware";

initErrorMonitoring();

const app = express();
const port = Number(readEnv("PORT")) || 5000;

const parseNonNegativeInt = (value: string | undefined, fallback: number): number => {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }

  return parsed;
};

const defaultTrustProxyHops = process.env.VERCEL ? 1 : 0;
const trustProxyHops = Math.max(
  0,
  parseNonNegativeInt(readEnv("TRUST_PROXY_HOPS"), defaultTrustProxyHops)
);
/**
 * รองรับอัปโหลดรูปสื่อแบบ data URL (ไฟล์จริงสูงสุด ~2MB)
 * base64 บวมประมาณ 4/3 จึงควรตั้งอย่างน้อย 4mb — ค่าใน .env ที่ต่ำกว่าจะทำให้อัปโหลดหลุดก่อนถึงตัวตรวจขนาดรูป
 */
const jsonBodyLimit = readEnv("JSON_BODY_LIMIT") || "4mb";
const allowedOrigins = parseAllowedClientOrigins(readEnv("CLIENT_ORIGIN"));
const allowedOriginSet = new Set(allowedOrigins);

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** ฐานข้อมูลใหม่ได้ผู้ดูแลหนึ่งคนกับ GHQ-28 ส่วนบัญชีอื่นผู้ดูแลเพิ่มเอง ไม่มีข้อมูลตัวอย่าง */
const prepareFirstRun = async (): Promise<void> => {
  // ชุดทดสอบสร้างบัญชีของตัวเองและนับจำนวนผู้ดูแล
  if (process.env.NODE_ENV === "test") return;
  try {
    if (!(await ensureFirstAdmin(prisma))) return;
    await ensureGhq28Survey(prisma);
    logger.info("seed.first_admin.created");
  } catch (error) {
    // ระบบเปิดได้แม้ยังไม่ตั้งรหัสผู้ดูแล จะลองใหม่เมื่อเริ่มระบบครั้งถัดไป
    logger.error("seed.first_admin.failed", { err: error });
  }
};

const initializeApplication = async (maxRetries: number): Promise<void> => {
  assertRequiredConfiguration();
  escalationHours();

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      await prepareFirstRun();
      await ensureRuntimeSettings();
      return;
    } catch (error) {
      lastError = error;
      logger.error("server.startup.attempt_failed", {
        attempt,
        maxRetries,
        err: error,
      });

      if (attempt < maxRetries) {
        await sleep(2000);
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Server startup failed");
};

let appReadyPromise: Promise<void> | null = null;

export const ensureAppReady = async (
  maxRetries = process.env.VERCEL ? 1 : 5
): Promise<void> => {
  if (!appReadyPromise) {
    appReadyPromise = initializeApplication(maxRetries);
  }

  try {
    await appReadyPromise;
  } catch (error) {
    appReadyPromise = null;
    throw error;
  }
};

app.disable("x-powered-by");
app.set("trust proxy", trustProxyHops);
app.use(requestIdMiddleware);

const authCookieSecure = resolveAuthCookieSecure();

app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  // COOP/HSTS ใช้ได้จริงบน HTTPS เท่านั้น — ข้ามตอน faculty HTTP เพื่อไม่สับสนใน console
  if (authCookieSecure) {
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  }
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");

  if (process.env.NODE_ENV === "production" && authCookieSecure) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }

  next();
});

app.use((req: Request, res: Response, next: NextFunction) => {
  if (
    isUnsafeMethodOriginAllowed({
      method: req.method,
      origin: req.get("origin") || undefined,
      secFetchSite: req.get("sec-fetch-site") || undefined,
      allowedOrigins: allowedOriginSet,
      isProduction: process.env.NODE_ENV === "production",
    })
  ) {
    next();
    return;
  }

  res.status(403).json({ message: "Invalid request origin" });
});

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOriginSet.has(origin)) {
        callback(null, true);
        return;
      }

      // อย่า throw — cors จะกลายเป็น HTTP 500; ปฏิเสธแบบไม่มี ACAO แทน
      callback(null, false);
    },
    credentials: true,
  })
);
app.use(express.json({ limit: jsonBodyLimit }));
app.use(cookieParser());
app.use(trafficLogMiddleware);

app.get("/", (_req: Request, res: Response) => {
  res.status(200).json({
    ok: true,
    message: "NuCare API root",
    health: "/api/health",
    ready: "/api/health/ready",
  });
});

/** liveness probe สาธารณะแบบเบาสำหรับ Docker healthcheck — ไม่รอฐานข้อมูล */
app.get("/api/health", (_req: Request, res: Response) => {
  res.status(200).json({ ok: true, status: "alive", message: "NuCare API is running" });
});

/** readiness probe สาธารณะ — ตรวจฐานข้อมูลด้วย timeout 2 วินาที */
app.get("/api/health/ready", async (_req: Request, res: Response) => {
  const dbHealth = await checkDatabaseHealth(() => prisma.$queryRaw`SELECT 1`);
  if (dbHealth.ok) {
    res.status(200).json({
      ok: true,
      status: "ready",
      database: { ok: true, latencyMs: dbHealth.latencyMs },
    });
    return;
  }
  res.status(503).json({
    ok: false,
    status: "not_ready",
    database: { ok: false, latencyMs: dbHealth.latencyMs },
  });
});

app.use(async (_req: Request, _res: Response, next: NextFunction) => {
  try {
    await ensureAppReady();
    next();
  } catch (error) {
    next(error instanceof Error ? error : new Error("Application startup failed"));
  }
});

app.use("/api", apiRateLimit, apiWriteRateLimit);
app.use("/api", (_req: Request, _res: Response, next: NextFunction) => {
  void ensureRuntimeSettings().finally(next);
});
app.use(maintenanceMiddleware);

app.use("/api/auth", authRoutes);
app.use("/api/consent", consentRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/advisor", advisorRoutes);
app.use("/api/student", studentRoutes);
app.use("/api/student-development", studentDevelopmentRoutes);
app.use("/api/instructor", instructorRoutes);
app.use("/api/mental-health", mentalHealthRoutes);
app.use("/api/executive", executiveRoutes);
app.use("/api/alerts", alertsRoutes);
app.use("/api/site-media", siteMediaRoutes);
app.use("/api/site-settings", siteSettingsRoutes);
app.use("/api/service-evaluations", serviceEvaluationRoutes);

/** เสิร์ฟรูปสื่อที่แอดมินอัปโหลด — อนุญาตเฉพาะชื่อไฟล์ปลอดภัย */
app.get("/api/uploads/site-media/:fileName", (req: Request, res: Response) => {
  const raw = typeof req.params.fileName === "string" ? req.params.fileName : "";
  const file = resolveSiteMediaFile(raw);
  if (!file) {
    res.status(400).json({ message: "ชื่อไฟล์ไม่ถูกต้อง" });
    return;
  }

  res.sendFile(file, (error) => {
    if (error && !res.headersSent) {
      res.status(404).json({ message: "ไม่พบไฟล์" });
    }
  });
});

app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
  const openConsultation = isOpenConsultationApiPath(req.originalUrl);
  const resolved = resolveUnhandledHttpError(err);
  if (openConsultation) {
    logger.error("open-consultation.request_failed", { status: resolved.status });
  } else {
    logger.error("http.unhandled_error", {
      method: req.method,
      path: sanitizeTrafficPath(req.originalUrl || req.path || "/"),
      status: resolved.status,
      err,
    });
  }
  if (resolved.status >= 500) {
    captureUnhandledError(err, {
      requestId: req.requestId,
      method: req.method,
      path: sanitizeTrafficPath(req.originalUrl || req.path || "/"),
      status: resolved.status,
      isOpenConsultation: openConsultation,
    });
  }
  res.status(resolved.status).json({ message: resolved.message });
});

const LOG_MAINTENANCE_INTERVAL_MS = 24 * 60 * 60 * 1000;
let studentPrivacyMaintenanceRunning = false;

/** ล้างไฟล์ที่ค้าง ลบบัญชีนักศึกษาที่ปิดครบ 2 ปี และรันงานล้างข้อมูลสุขภาพตามนโยบายที่ตั้งไว้ */
const runStudentPrivacyMaintenance = async (days: number | null): Promise<void> => {
  if (studentPrivacyMaintenanceRunning) return;
  studentPrivacyMaintenanceRunning = true;
  try {
    const pending = await prisma.erasureRequest.findMany({
      where: { profileCleanupKey: { not: null } }, select: { id: true, profileCleanupKey: true },
      orderBy: { reviewedAt: "asc" }, take: 50,
    });
    for (const request of pending) {
      if (request.profileCleanupKey) await finishErasureProfileCleanup(prisma, request.id, request.profileCleanupKey);
    }
    const accounts = await purgeExpiredStudentAccounts(prisma);
    if (accounts) logger.info("account-retention.deleted", { accounts });
    if (days !== null) {
      const students = await purgeExpiredStudentHealthData(prisma, healthRetentionCutoff(days));
      if (students) logger.info("health-data-retention.purged", { students });
    }
  } catch {
    logger.error("student-privacy-maintenance.cleanup_failed");
  } finally {
    studentPrivacyMaintenanceRunning = false;
  }
};

const runChatMemoryMaintenance = async (): Promise<void> => {
  try {
    const deleted = await purgeStaleStudentChatMemories(prisma);
    if (deleted > 0) {
      logger.info("chat-memory.purged", { deleted });
    }
  } catch (error) {
    logger.error("chat-memory.purge_failed", { err: error });
  }
};

const runDatabaseRetentionMaintenance = async (): Promise<void> => {
  try {
    const [trafficDeleted, auditDeleted, expiredSessions, , accessRequestsDeleted] = await Promise.all([
      purgeExpiredTrafficLogs(),
      purgeExpiredAuditLogs(),
      prisma.refreshToken.deleteMany({ where: { expiresAt: { lte: new Date() } } }),
      purgeExpiredOpenConsultations(),
      purgeDecidedAccessRequests(prisma),
    ]);
    if (accessRequestsDeleted > 0) {
      logger.info("access-request.purged", { deleted: accessRequestsDeleted });
    }
    if (trafficDeleted > 0) {
      logger.info("traffic-log.purged", { deleted: trafficDeleted });
    }
    if (auditDeleted > 0) {
      logger.info("audit-log.purged", { deleted: auditDeleted });
    }
    if (expiredSessions.count > 0) {
      logger.info("auth-session.purged", { deleted: expiredSessions.count });
    }
  } catch (error) {
    logger.error("database-retention.purge_failed", { err: error });
  }
};

/** ช่วงเวลา tick งานสร้างรอบแบบประเมินอัตโนมัติ (ค่าเริ่มต้น 10 นาที, ขั้นต่ำ 1 นาที) */
const surveyScheduleIntervalMs = Math.max(
  60 * 1000,
  parseNonNegativeInt(readEnv("SURVEY_SCHEDULE_INTERVAL_MS"), 10 * 60 * 1000)
);
let surveyScheduleRunning = false;

/** รันงานปิดรอบที่หมดเวลาและสร้าง/เปิดรอบตามความถี่ของแบบประเมิน; ข้ามถ้า tick ก่อนหน้ายังไม่จบ */
const runSurveyScheduleTick = async (): Promise<void> => {
  if (surveyScheduleRunning) {
    return;
  }
  surveyScheduleRunning = true;
  try {
    const result = await materializeDueWaves();
    if (result.closed > 0 || result.created > 0 || result.opened > 0 || result.notified > 0) {
      logger.info("survey-schedule.tick", {
        closed: result.closed,
        created: result.created,
        opened: result.opened,
        notified: result.notified,
      });
    }
  } catch (error) {
    logger.error("survey-schedule.tick_failed", { err: error });
  } finally {
    surveyScheduleRunning = false;
  }
};

/** เพิ่ม ST-5, 2Q, 9Q, 8Q ให้ระบบที่ติดตั้งไว้ก่อนมีแบบเหล่านี้ ถ้าไม่สำเร็จระบบอื่นยังใช้ได้ */
const installFollowUpSurveys = async (): Promise<void> => {
  try {
    const added = await ensureFollowUpSurveys(prisma);
    if (added.length) logger.info("survey-follow-up.installed", { instruments: added.join(",") });
  } catch (error) {
    logger.error("survey-follow-up.install_failed", { err: error });
  }
};

const startServer = async (): Promise<void> => {
  const healthRetentionDays = resolveHealthDataRetentionDays(readEnv("HEALTH_DATA_RETENTION_DAYS"));
  if (healthRetentionDays === null && process.env.NODE_ENV === "production") {
    logger.warn("health-data-retention.disabled", { reason: "HEALTH_DATA_RETENTION_DAYS is unset" });
  }
  await ensureAppReady(5);
  await runChatMemoryMaintenance();
  await runDatabaseRetentionMaintenance();
  await installFollowUpSurveys();
  await runSurveyScheduleTick();
  scheduleAppointmentRollover();
  scheduleEscalations();
  setInterval(() => {
    void runChatMemoryMaintenance();
    void runDatabaseRetentionMaintenance();
    void runStudentPrivacyMaintenance(healthRetentionDays);
  }, LOG_MAINTENANCE_INTERVAL_MS);
  void runStudentPrivacyMaintenance(healthRetentionDays);
  setInterval(() => {
    void runSurveyScheduleTick();
  }, surveyScheduleIntervalMs);

  app.listen(port, () => {
    logger.info("server.listening", { port, authCookieSecure });
  });
};

const isExecutedDirectly = (): boolean => {
  return typeof require !== "undefined" && typeof module !== "undefined" && require.main === module;
};

const registerShutdownHandlers = (): void => {
  const shutdown = async () => {
    await flushTrafficLogs();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
};

if (isExecutedDirectly()) {
  registerShutdownHandlers();
  void startServer().catch((error) => {
    logger.error("server.startup.failed", { err: error });
    process.exit(1);
  });
}

export default app;
