import { Prisma } from "@prisma/client";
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
const FLUSH_INTERVAL_MS = 1_000;
const FLUSH_SIZE = 200;
/** ตอนเครื่องแน่นให้ log รอได้นานกว่าค่าเริ่มต้น 5 วินาที เพราะไม่มีผู้ใช้รอผลอยู่ */
const WRITE_TIMEOUT_MS = 30_000;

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
  /** เวลาที่ตอบคำขอ ค่าเริ่มต้นคือเวลาที่เขียน */
  createdAt?: Date;
};

type TrafficLogDb = Pick<typeof prisma, "$transaction" | "trafficLog">;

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

const toTrafficLogRow = (input: WriteTrafficLogInput) => ({
  method: input.method.toUpperCase().slice(0, 16),
  path: sanitizeTrafficPath(input.path),
  statusCode: input.statusCode,
  durationMs: input.durationMs ?? null,
  ipAddress: input.ipAddress || null,
  userAgent: input.userAgent || null,
  actorUserId: input.actorUserId || null,
  protocol: input.protocol || null,
  createdAt: input.createdAt,
}) satisfies Prisma.TrafficLogCreateManyInput;

/** เขียน traffic log เป็นชุด โดยเรียงลำดับกับธุรกรรมลบบัญชี และข้ามแถวของบัญชีที่ถูกลบไปแล้ว */
export const writeTrafficLogs = async (inputs: WriteTrafficLogInput[], db: TrafficLogDb = prisma): Promise<void> => {
  const rows = inputs.map(toTrafficLogRow);
  // เรียงรหัสก่อนล็อก ชุดที่เขียนพร้อมกันจึงไม่ล็อกสวนกัน
  const actorIds = [...new Set(rows.flatMap(({ actorUserId }) => actorUserId ?? []))].sort();
  try {
    if (actorIds.length === 0) {
      if (rows.length > 0) await db.trafficLog.createMany({ data: rows });
      return;
    }
    await db.$transaction(async (tx) => {
      const actors = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "User" WHERE "id" IN (${Prisma.join(actorIds)}) ORDER BY "id" FOR KEY SHARE
      `;
      const existing = new Set(actors.map(({ id }) => id));
      const data = rows.filter(({ actorUserId }) => !actorUserId || existing.has(actorUserId));
      if (data.length > 0) await tx.trafficLog.createMany({ data });
    }, { maxWait: WRITE_TIMEOUT_MS, timeout: WRITE_TIMEOUT_MS });
  } catch (error) {
    if (inputs.length > 1) {
      // แถวเดียวที่มีปัญหาต้องไม่ทำให้ log ของคนอื่นในชุดหาย
      for (const input of inputs) await writeTrafficLogs([input], db);
      return;
    }
    logger.error("traffic-log write failed", { err: error });
  }
};

export const writeTrafficLog = (input: WriteTrafficLogInput, db?: TrafficLogDb): Promise<void> => writeTrafficLogs([input], db);

/** รวม log ที่เกิดในหนึ่งวินาทีแล้วเขียนครั้งเดียว เดิมเปิดธุรกรรมทุกคำขอจนฐานข้อมูลช้าเมื่อคนใช้พร้อมกันมาก */
export const createTrafficLogQueue = (write: (inputs: WriteTrafficLogInput[]) => Promise<void> = writeTrafficLogs) => {
  let pending: WriteTrafficLogInput[] = [];
  let timer: NodeJS.Timeout | undefined;
  let writing: Promise<void> | undefined;

  /** เขียนทีละชุด รายการที่เข้ามาระหว่างเขียนรวมไปชุดถัดไป log จึงใช้การเชื่อมต่อฐานข้อมูลไม่เกินหนึ่งเส้น */
  const drain = async () => {
    while (pending.length > 0) {
      const batch = pending;
      pending = [];
      await write(batch);
    }
  };
  const start = (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    writing ??= drain().finally(() => { writing = undefined; });
    return writing;
  };

  return {
    add(input: WriteTrafficLogInput): void {
      pending.push({ ...input, createdAt: input.createdAt ?? new Date() });
      if (writing) return;
      if (pending.length >= FLUSH_SIZE) void start();
      else timer ??= setTimeout(start, FLUSH_INTERVAL_MS).unref();
    },
    /** เขียนที่ค้างทั้งหมดให้เสร็จ เรียกก่อนปิดเซิร์ฟเวอร์ */
    flush: start,
  };
};

const trafficLogQueue = createTrafficLogQueue();
export const flushTrafficLogs = (): Promise<void> => trafficLogQueue.flush();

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

    const entry = {
      method: req.method,
      path,
      statusCode: res.statusCode,
      durationMs,
      ipAddress: getRequestIpAddress(req),
      userAgent: sanitizeUserAgent(req.get("user-agent") || undefined),
      actorUserId: req.user?.userId || null,
      protocol: req.protocol || null,
    };
    // Vercel หยุดโปรเซสหลังตอบ จึงรอรวมชุดไม่ได้
    if (process.env.VERCEL) void writeTrafficLog(entry);
    else trafficLogQueue.add(entry);
  });

  next();
};
