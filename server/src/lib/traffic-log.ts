import type { Prisma } from "@prisma/client";
import type { Request, Response } from "express";
import { prisma } from "./prisma";
import { getRequestIpAddress } from "./audit-log";
import { logger } from "./logger";
import {
  resolveLogRetentionCutoff,
  resolveLogRetentionDays,
} from "./log-retention";

const USER_AGENT_MAX_LENGTH = 300;
const PATH_MAX_LENGTH = 500;

const SKIP_TRAFFIC_LOG_PATHS = new Set(["/api/health", "/api/health/ready", "/", "/api/auth/session"]);

/** ตรวจเส้นทางสนทนาเพื่อไม่เก็บร่องรอยเฉพาะห้องหรือบัญชีที่เข้าคิว */
export const isOpenConsultationApiPath = (path: string): boolean =>
  /^\/api\/(?:student|mental-health)\/consultation-room(?:\/|$)/i.test(sanitizeTrafficPath(path));

/** ตรวจว่า path นี้ควรข้ามการเขียน traffic log หรือไม่ */
export const shouldSkipTrafficLogPath = (path: string): boolean =>
  SKIP_TRAFFIC_LOG_PATHS.has(sanitizeTrafficPath(path)) || isOpenConsultationApiPath(path);

type WriteTrafficLogInput = {
  method: string;
  path: string;
  statusCode: number;
  durationMs?: number | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  actorUserId?: string | null;
  protocol?: string | null;
};

/** ตัด query string และจำกัดความยาว path สำหรับ traffic log */
export const sanitizeTrafficPath = (rawPath: string): string => {
  const withoutQuery = rawPath.split("?")[0] || "/";
  const normalized = withoutQuery.replace(/\/{2,}/g, "/");
  if (normalized.length <= PATH_MAX_LENGTH) {
    return normalized || "/";
  }
  return `${normalized.slice(0, PATH_MAX_LENGTH - 1)}…`;
};

/** ตัด User-Agent ให้สั้นพอสำหรับเก็บเป็น traffic metadata */
export const sanitizeUserAgent = (raw: string | undefined): string | null => {
  const value = raw?.trim();
  if (!value) {
    return null;
  }
  if (value.length <= USER_AGENT_MAX_LENGTH) {
    return value;
  }
  return `${value.slice(0, USER_AGENT_MAX_LENGTH - 1)}…`;
};

/** เขียน traffic log หลังตอบ API โดยเรียงลำดับกับธุรกรรมลบบัญชี */
export const writeTrafficLog = async (
  input: WriteTrafficLogInput,
  db: Pick<typeof prisma, "$transaction" | "trafficLog"> = prisma,
): Promise<void> => {
  const actorUserId = input.actorUserId || null;
  const data = {
    method: input.method.toUpperCase().slice(0, 16),
    path: sanitizeTrafficPath(input.path),
    statusCode: input.statusCode,
    durationMs: input.durationMs ?? null,
    ipAddress: input.ipAddress || null,
    userAgent: input.userAgent || null,
    actorUserId,
    protocol: input.protocol || null,
  } satisfies Prisma.TrafficLogCreateInput;

  try {
    if (!actorUserId) {
      await db.trafficLog.create({ data });
      return;
    }
    await db.$transaction(async (tx) => {
      const [actor] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "User" WHERE "id" = ${actorUserId} FOR KEY SHARE
      `;
      if (actor) await tx.trafficLog.create({ data });
    });
  } catch (error) {
    logger.error("traffic-log write failed", { err: error });
  }
};

/** ลบ TrafficLog ที่เก่าเกินระยะเก็บรักษา (ขั้นต่ำ 90 วัน) */
export const purgeExpiredTrafficLogs = async (
  retentionDays = resolveLogRetentionDays("TRAFFIC_LOG_RETENTION_DAYS")
): Promise<number> => {
  const cutoff = resolveLogRetentionCutoff(retentionDays);
  const result = await prisma.trafficLog.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });
  return result.count;
};

/** middleware บันทึกการจราจร HTTP หลัง response จบ (ไม่เก็บ body) */
export const trafficLogMiddleware = (req: Request, res: Response, next: () => void): void => {
  const startedAt = Date.now();

  res.on("finish", () => {
    const path = sanitizeTrafficPath(req.originalUrl || req.url || req.path || "/");
    if (shouldSkipTrafficLogPath(path)) {
      return;
    }

    const durationMs = Date.now() - startedAt;
    logger.info("http.request", {
      requestId: req.requestId,
      method: req.method,
      path,
      statusCode: res.statusCode,
      durationMs,
    });

    void writeTrafficLog({
      method: req.method,
      path,
      statusCode: res.statusCode,
      durationMs,
      ipAddress: getRequestIpAddress(req),
      userAgent: sanitizeUserAgent(req.get("user-agent") || undefined),
      actorUserId: req.user?.userId || null,
      protocol: req.protocol || null,
    });
  });

  next();
};
