import { ErasureRequestStatus, Role } from "@prisma/client";
import type { Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import {
  describeHealthConsent, HEALTH_DATA_CONSENT_VERSION, healthConsentInput, latestHealthConsent, lockPrivacyAccount,
} from "../lib/health-data-consent";
import { prisma } from "../lib/prisma";
import { hasAssignedRole } from "../lib/roles";
import { serializeStudentDataExport, studentExportSelect } from "../lib/student-data-export";
import { finishErasureProfileCleanup, isStudentErasureAccount, reviewStudentErasure } from "../lib/student-erasure";
import { logger } from "../lib/logger";

const reason = z.string().trim().min(1).max(500);
const requestInput = z.strictObject({ reason });
const reviewInput = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("APPROVED") }),
  z.strictObject({ status: z.literal("REJECTED"), reason }),
]);
const requestParams = z.strictObject({ requestId: z.string().cuid() });
const adminListQuery = z.strictObject({
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).default(ErasureRequestStatus.PENDING),
  before: z.string().cuid().optional(),
});
const requestView = { id: true, status: true, createdAt: true, reviewedAt: true, reviewReason: true } as const;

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

export const getStudentErasureRequest = privacyHandler(Role.STUDENT, async (_req, res, userId) => {
  const request = await prisma.erasureRequest.findFirst({
    where: { studentId: userId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: requestView,
  });
  res.json({ request });
});

export const submitStudentErasureRequest = privacyHandler(Role.STUDENT, async (req, res, userId) => {
  const parsed = requestInput.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "กรุณาระบุเหตุผลไม่เกิน 500 ตัวอักษร" });
    return;
  }
  const result = await prisma.$transaction(async (tx) => {
    await lockPrivacyAccount(tx, userId);
    const student = await tx.user.findUnique({
      where: { id: userId, isActive: true }, select: { role: true, additionalRoles: true, employeeId: true },
    });
    if (!student || !isStudentErasureAccount(student)) return { status: 403 } as const;
    const pending = await tx.erasureRequest.findFirst({ where: { studentId: userId, status: "PENDING" }, select: { id: true } });
    if (pending) return { status: 409 } as const;
    const request = await tx.erasureRequest.create({ data: { studentId: userId, reason: parsed.data.reason }, select: requestView });
    await writeAuditLog({
      actorUserId: userId, action: "student.erasure.request", entityType: "ErasureRequest",
      entityId: request.id, description: "outcome=PENDING", ipAddress: getRequestIpAddress(req),
    }, tx);
    return { status: 201, request } as const;
  });
  if (result.status === 403) res.status(403).json({ message: "ส่งคำขอนี้ได้จากบัญชีนักศึกษาเท่านั้น" });
  else if (result.status === 409) res.status(409).json({ message: "มีคำขอที่กำลังรอพิจารณา" });
  else res.status(201).json({ request: result.request });
});

export const listStudentErasureRequests = privacyHandler(Role.ADMIN, async (req, res, userId) => {
  const query = adminListQuery.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ message: "ตัวกรองคำขอไม่ถูกต้อง" });
    return;
  }
  const limit = 25;
  const order = query.data.status === ErasureRequestStatus.PENDING ? "asc" : "desc";
  const [results, pendingCount, statusCount] = await Promise.all([
    prisma.erasureRequest.findMany({
      where: { status: query.data.status },
      orderBy: [{ createdAt: order }, { id: order }], take: limit + 1,
      ...(query.data.before ? { cursor: { id: query.data.before }, skip: 1 } : {}),
      select: {
        ...requestView, reason: true, profileCleanupKey: true,
        student: { select: { name: true, studentId: true } },
      },
    }),
    prisma.erasureRequest.count({ where: { status: ErasureRequestStatus.PENDING } }),
    query.data.status === ErasureRequestStatus.PENDING ? undefined : prisma.erasureRequest.count({ where: { status: query.data.status } }),
  ]);
  const requests = results.slice(0, limit).map(({ profileCleanupKey, ...row }) => ({ ...row, filesPending: !!profileCleanupKey }));
  await writeAuditLog({
    actorUserId: userId, action: "admin.erasure.list", entityType: "ErasureRequest",
    description: `status=${query.data.status}`, ipAddress: getRequestIpAddress(req),
  });
  res.json({ requests, pendingCount, total: statusCount ?? pendingCount, next: results.length > limit ? requests.at(-1)?.id : null });
});

export const decideStudentErasureRequest = privacyHandler(Role.ADMIN, async (req, res, userId) => {
  const params = requestParams.safeParse(req.params);
  const input = reviewInput.safeParse(req.body);
  if (!params.success || !input.success) {
    res.status(400).json({ message: "กรุณาตรวจผลการพิจารณาและเหตุผล (ไม่เกิน 500 ตัวอักษร)" });
    return;
  }
  const { requestId } = params.data;
  const result = await prisma.$transaction(
    (tx) => reviewStudentErasure(tx, requestId, input.data, { actorUserId: userId, ipAddress: getRequestIpAddress(req) }),
    { timeout: 30_000 },
  );
  if (result.outcome !== "reviewed") {
    res.status(result.outcome === "not-found" ? 404 : 409).json({ message: result.outcome === "ineligible"
      ? "บัญชีนี้ไม่สามารถอนุมัติการลบได้" : "ไม่พบคำขอที่รอพิจารณา" });
    return;
  }
  const filesPending = !!result.profileCleanupKey && !await finishErasureProfileCleanup(prisma, requestId, result.profileCleanupKey);
  res.json({ status: input.data.status, filesPending });
});
