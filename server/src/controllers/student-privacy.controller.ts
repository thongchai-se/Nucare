import { Role } from "@prisma/client";
import type { Request, RequestHandler, Response } from "express";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import {
  describeHealthConsent, HEALTH_DATA_CONSENT_VERSION, healthConsentInput, latestHealthConsent, lockPrivacyAccount,
} from "../lib/health-data-consent";
import { prisma } from "../lib/prisma";
import { hasAssignedRole } from "../lib/roles";
import { serializeStudentDataExport, studentExportSelect } from "../lib/student-data-export";
import { logger } from "../lib/logger";

/** ตรวจบทบาทซ้ำที่ขอบเขตข้อมูล และจัดการข้อผิดพลาดโดยไม่บันทึก payload */
function privacyHandler(role: Role, run: (req: Request, res: Response, userId: string) => Promise<void>): RequestHandler {
  return async (req, res) => {
    if (!req.user?.userId || !hasAssignedRole(req.user, role)) {
      res.status(403).json({ message: "ไม่มีสิทธิ์เข้าถึงข้อมูลนี้" });
      return;
    }
    try {
      await run(req, res, req.user.userId);
    } catch {
      logger.error("[student-privacy] operation failed");
      res.status(500).json({ message: "ทำรายการไม่สำเร็จ กรุณาลองใหม่" });
    }
  };
}

export const getHealthConsent = privacyHandler(Role.STUDENT, async (_req, res, userId) => {
  res.json(describeHealthConsent(await latestHealthConsent(prisma, userId)));
});

export const setHealthConsent = privacyHandler(Role.STUDENT, async (req, res, userId) => {
  const parsed = healthConsentInput.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "ข้อมูลความยินยอมไม่ถูกต้อง" });
    return;
  }
  if (parsed.data.version !== HEALTH_DATA_CONSENT_VERSION) {
    res.status(409).json({ code: "HEALTH_DATA_CONSENT_VERSION_CHANGED", message: "เงื่อนไขมีการเปลี่ยนแปลง กรุณาเปิดอ่านอีกครั้ง" });
    return;
  }

  const event = await prisma.$transaction(async (tx) => {
    await lockPrivacyAccount(tx, userId);
    const latest = await latestHealthConsent(tx, userId);
    const { granted } = parsed.data;
    const version = granted ? HEALTH_DATA_CONSENT_VERSION : latest?.version ?? HEALTH_DATA_CONSENT_VERSION;
    if (latest?.version === version && latest.granted === granted) return latest;
    // เรียงเหตุการณ์ให้ถูกต้องแม้คำขอต่อกันภายในมิลลิวินาทีเดียว
    const createdAt = new Date(Math.max(Date.now(), (latest?.createdAt.getTime() ?? 0) + 1));
    const recorded = await tx.healthDataConsent.create({ data: { studentId: userId, version, granted, createdAt } });
    await writeAuditLog({
      actorUserId: userId, action: granted ? "student.health-consent.grant" : "student.health-consent.withdraw",
      entityType: "HealthDataConsent", entityId: recorded.id, description: `version=${version}`,
      ipAddress: getRequestIpAddress(req),
    }, tx);
    return { version, granted, createdAt };
  });
  res.json(describeHealthConsent(event));
});

export const downloadStudentData = privacyHandler(Role.STUDENT, async (req, res, userId) => {
  const now = new Date();
  const student = await prisma.user.findFirst({
    where: { id: userId, isActive: true },
    select: studentExportSelect(userId, now),
  });
  if (!student) {
    res.sendStatus(404);
    return;
  }
  const exported = serializeStudentDataExport(student, userId, now);
  await writeAuditLog({
    actorUserId: userId, action: "student.data-export.download", entityType: "StudentDataExport",
    description: "format=json", ipAddress: getRequestIpAddress(req),
  });
  res.attachment("nucare-personal-data.json").type("application/json").json(exported);
});
