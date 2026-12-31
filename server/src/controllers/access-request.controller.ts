import { ErasureRequestStatus, Prisma, Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { z } from "zod";
import {
  accessDecisionInput, DuplicateAccountError, reviewAccessRequest, type AccessReviewResult,
} from "../lib/access-request";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { sendAppEmail } from "../lib/email";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";
import { getPrimaryClientOrigin } from "../lib/request-origin";
import { createTemporaryPassword } from "../lib/temporary-password";
import { privacyHandler } from "./student-privacy.controller";

const PAGE_SIZE = 25;
const listQuery = z.strictObject({
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).default("PENDING"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
const reviewParams = z.strictObject({ requestId: z.string().cuid() });

const countPending = () => prisma.accessRequest.count({ where: { status: ErasureRequestStatus.PENDING } });

/** จำนวนคนที่รออนุมัติ ใช้แสดงบนเมนูแอดมิน */
export const getPendingAccessRequestCount = privacyHandler(Role.ADMIN, async (_req, res) => {
  res.json({ pending: await countPending() });
});

/** รายการคำขอเข้าใช้ระบบ รายการที่รออยู่เรียงจากเก่าไปใหม่ */
export const listAccessRequests = privacyHandler(Role.ADMIN, async (req, res, actorUserId) => {
  const query = listQuery.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ message: "ตัวกรองคำขอไม่ถูกต้อง" });
    return;
  }
  const { status, page } = query.data;
  const order = status === "PENDING" ? "asc" : "desc";
  const [requests, total, pending] = await Promise.all([
    prisma.accessRequest.findMany({
      where: { status }, orderBy: [{ createdAt: order }, { id: order }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      select: {
        id: true, status: true, name: true, email: true, studentId: true, employeeId: true,
        createdAt: true, reviewedAt: true, reviewReason: true,
      },
    }),
    prisma.accessRequest.count({ where: { status } }),
    countPending(),
  ]);
  await writeAuditLog({
    actorUserId, action: "admin.access-request.view", entityType: "AccessRequest",
    description: `status=${status}`, ipAddress: getRequestIpAddress(req),
  });
  res.json({ pending, total, page, pageSize: PAGE_SIZE, requests });
});

/** แจ้งผลเฉพาะเมื่ออนุมัติ ไม่ระบุบทบาทหรือข้อมูลอื่นในอีเมล */
const notifyApproved = (email: string | null): void => {
  if (!email) return;
  void sendAppEmail({
    to: email, subject: "[NUCare] บัญชีของคุณพร้อมใช้แล้ว",
    text: `ผู้ดูแลระบบอนุมัติบัญชีของคุณแล้ว เข้าสู่ระบบด้วย KKU SSO ได้ที่\n\n${getPrimaryClientOrigin()}/?auth=login`,
  }).then((result) => {
    if (!result.ok && !result.skipped) logger.error("access_request.email_failed");
  }).catch(() => logger.error("access_request.email_failed"));
};

const DUPLICATE_MESSAGE = "มีบัญชีที่ใช้อีเมลหรือรหัสนี้อยู่แล้ว กรุณาตรวจที่หน้าจัดการนักศึกษาหรือบุคลากร";

/** อนุมัติแล้วสร้างบัญชีตามบทบาทที่เลือก หรือปฏิเสธพร้อมเหตุผลสำหรับแอดมิน */
export const decideAccessRequest = privacyHandler(Role.ADMIN, async (req, res, actorUserId) => {
  const params = reviewParams.safeParse(req.params);
  const input = accessDecisionInput.safeParse(req.body);
  if (!params.success || !input.success) {
    res.status(400).json({ message: "กรุณาตรวจข้อมูลที่กรอกให้ครบและถูกต้อง" });
    return;
  }
  // บัญชีนี้เข้าด้วย KKU SSO จึงตั้งรหัสผ่านที่ไม่มีใครทราบ
  const passwordHash = await bcrypt.hash(createTemporaryPassword(), 12);
  let result: AccessReviewResult;
  try {
    result = await prisma.$transaction((tx) => reviewAccessRequest(
      tx, params.data.requestId, input.data, passwordHash, { actorUserId, ipAddress: getRequestIpAddress(req) },
    ));
  } catch (error) {
    const duplicate = error instanceof DuplicateAccountError ||
      (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002");
    if (!duplicate) throw error;
    result = { outcome: "duplicate" };
  }
  if (result.outcome !== "reviewed") {
    const [status, message] = {
      "not-found": [404, "ไม่พบคำขอนี้"] as const,
      conflict: [409, "คำขอนี้มีผู้พิจารณาไปแล้ว"] as const,
      duplicate: [409, DUPLICATE_MESSAGE] as const,
    }[result.outcome];
    res.status(status).json({ message });
    return;
  }
  if (input.data.status === "APPROVED") notifyApproved(result.email);
  res.json({ status: input.data.status });
});
