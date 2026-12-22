import { Prisma, Role } from "@prisma/client";
import type { RequestHandler, Response } from "express";
import { z } from "zod";
import { hasAssignedRole } from "./roles";
import { logger } from "./logger";
import { prisma } from "./prisma";

export const HEALTH_DATA_CONSENT_VERSION = "2026-12-23";
export const HEALTH_DATA_CONSENT_REQUIRED = "HEALTH_DATA_CONSENT_REQUIRED";
export const healthConsentInput = z.strictObject({
  version: z.string().max(32),
  granted: z.boolean(),
});

const consentRequiredBody = {
  code: HEALTH_DATA_CONSENT_REQUIRED,
  version: HEALTH_DATA_CONSENT_VERSION,
  message: "กรุณาให้ความยินยอมในการใช้ข้อมูลสุขภาพก่อนใช้งาน",
};

export class HealthDataConsentRequiredError extends Error {
  constructor() {
    super(consentRequiredBody.message);
  }
}

/** ใช้ผลตอบกลับเดียวกันจาก middleware และการตรวจซ้ำในเส้นทางบันทึก */
export function sendHealthDataConsentError(error: unknown, res: Response): boolean {
  if (!(error instanceof HealthDataConsentRequiredError)) return false;
  res.status(403).json(consentRequiredBody);
  return true;
}

const consentFields = { version: true, granted: true, createdAt: true } as const;
type ConsentEvent = Prisma.HealthDataConsentGetPayload<{ select: typeof consentFields }>;

/** อ่านเหตุการณ์ล่าสุดเสมอ แม้เหตุการณ์นั้นเป็นการถอนหรือเป็นประกาศฉบับก่อน */
export function latestHealthConsent(db: Pick<Prisma.TransactionClient, "healthDataConsent">, studentId: string) {
  return db.healthDataConsent.findFirst({
    where: { studentId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: consentFields,
  });
}

/** ใช้ความยินยอมที่ให้ไว้สำหรับประกาศฉบับปัจจุบันเท่านั้น */
export function describeHealthConsent(latest: ConsentEvent | null) {
  return {
    version: HEALTH_DATA_CONSENT_VERSION,
    granted: latest?.version === HEALTH_DATA_CONSENT_VERSION && latest.granted,
    latest,
  };
}

/** ล็อกบัญชีเดียวกันก่อนงานที่ต้องเรียงลำดับกับการลบหรือการถอนความยินยอม */
export async function lockPrivacyAccount(tx: Prisma.TransactionClient, studentId: string) {
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${studentId} FOR UPDATE`;
}

/** ตรวจสถานะล่าสุดก่อนประมวลผลข้อมูลสุขภาพ */
export async function assertActiveHealthDataConsent(
  db: Pick<Prisma.TransactionClient, "healthDataConsent">, studentId: string,
): Promise<void> {
  if (!describeHealthConsent(await latestHealthConsent(db, studentId)).granted) {
    throw new HealthDataConsentRequiredError();
  }
}

/** ล็อกบัญชีและตรวจสิทธิ์ในธุรกรรมเดียวกับการบันทึกข้อมูลสุขภาพ */
export async function requireHealthDataConsentForWrite(tx: Prisma.TransactionClient, studentId: string): Promise<void> {
  await lockPrivacyAccount(tx, studentId);
  await assertActiveHealthDataConsent(tx, studentId);
}

/** ปิดการเริ่มใช้งานและการส่งข้อมูลสุขภาพเมื่อยังไม่ได้ให้ความยินยอมฉบับปัจจุบัน */
export function healthConsentGate(db: Pick<Prisma.TransactionClient, "healthDataConsent">): RequestHandler {
  return async (req, res, next) => {
    if (!req.user?.userId || !hasAssignedRole(req.user, Role.STUDENT)) {
      res.status(403).json({ message: "เฉพาะบัญชีนักศึกษาเท่านั้น" });
      return;
    }
    try {
      await assertActiveHealthDataConsent(db, req.user.userId);
      next();
    } catch (error) {
      if (sendHealthDataConsentError(error, res)) return;
      logger.error("health-consent.lookup_failed");
      res.status(500).json({ message: "ตรวจสอบความยินยอมไม่สำเร็จ กรุณาลองใหม่" });
    }
  };
}

export const requireHealthDataConsent = healthConsentGate(prisma);
