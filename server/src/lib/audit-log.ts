import { Request } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import {
  resolveLogRetentionCutoff,
  resolveLogRetentionDays,
} from "./log-retention";
import { getCurrentRequestId } from "./request-context";
import { reportCriticalSecurityEvent } from "./monitoring";
import { isCriticalSecurityRedFlag } from "./security-red-flag";

type WriteAuditLogInput = {
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  description: string;
  ipAddress?: string | null;
  /** ข้อความว่างคือไม่ผูกกับคำขอ HTTP */
  requestId?: string | null;
  id?: string;
  /** ค่าเริ่มต้นคือเวลาที่เขียน */
  createdAt?: Date;
};

const KEY_VALUE_PAIR_PATTERN = /^[A-Za-z0-9_.-]+=\S+$/;

/** ผนวก reqId เข้ากับ description ของ audit โดยคงรูปแบบ key=value หรือข้อความไทยเดิม */
export const appendRequestIdToAuditDescription = (
  description: string,
  requestId: string | null | undefined
): string => {
  const safeReqId = requestId?.trim();
  if (!safeReqId) {
    return description;
  }
  const trimmed = description.trim();
  if (!trimmed || trimmed === "ok") {
    return `reqId=${safeReqId}`;
  }
  if (trimmed.includes(`reqId=${safeReqId}`) || trimmed.includes(`[req:${safeReqId}]`)) {
    return trimmed;
  }
  const tokens = trimmed.split(/\s+/);
  if (tokens.every((token) => KEY_VALUE_PAIR_PATTERN.test(token))) {
    return `${trimmed} reqId=${safeReqId}`;
  }
  return `${trimmed} [req:${safeReqId}]`;
};

/** อ่าน IP ของผู้เรียกจาก request (รองรับ trust proxy) */
export const getRequestIpAddress = (req: Request): string | null => {
  return req.ip || req.socket.remoteAddress || null;
};

/** บันทึก audit event ระดับธุรกิจ (ไม่เก็บ password / เนื้อหาข้อความ) */
export const writeAuditLog = async (
  input: WriteAuditLogInput,
  db: Pick<Prisma.TransactionClient, "auditLog"> = prisma
): Promise<void> => {
  const requestId = input.requestId ?? getCurrentRequestId() ?? null;
  await db.auditLog.create({
    data: {
      ...(input.id ? { id: input.id } : {}),
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      actorUserId: input.actorUserId || null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId || null,
      description: appendRequestIdToAuditDescription(input.description, requestId),
      ipAddress: input.ipAddress || null,
    },
  });

  if (isCriticalSecurityRedFlag(input.action)) {
    void reportCriticalSecurityEvent({
      action: input.action,
      actorUserId: input.actorUserId || null,
      entityType: input.entityType,
      entityId: input.entityId || null,
      ipAddress: input.ipAddress || null,
      requestId,
    });
  }
};

/** ลบ AuditLog ที่เก่าเกินระยะเก็บรักษา (ขั้นต่ำ 90 วัน) */
export const purgeExpiredAuditLogs = async (
  retentionDays = resolveLogRetentionDays("AUDIT_LOG_RETENTION_DAYS")
): Promise<number> => {
  const cutoff = resolveLogRetentionCutoff(retentionDays);
  const result = await prisma.auditLog.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });
  return result.count;
};
