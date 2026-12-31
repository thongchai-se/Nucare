import { ErasureRequestStatus, Role } from "@prisma/client";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { prisma } from "../lib/prisma";
import { finishErasureProfileCleanup } from "../lib/student-erasure";
import {
  PRIVACY_REQUEST_KINDS, privacyRequestInput, privacyRequestView, privacyReviewInput, reviewPrivacyRequest, submitPrivacyRequest,
} from "../lib/student-privacy-request";
import { notifyStudent } from "../lib/student-notification";
import { formatStudentIdForResponse } from "../lib/user-format";
import { privacyHandler } from "./student-privacy.controller";

const PAGE_SIZE = 25;
const kind = z.enum(PRIVACY_REQUEST_KINDS);
const reviewParams = z.strictObject({ kind, requestId: z.string().cuid() });
const listQuery = z.strictObject({
  kind: kind.default("correction"),
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).default("PENDING"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** คำขอล่าสุดของนักศึกษาแต่ละชนิด */
export const getMyPrivacyRequests = privacyHandler(Role.STUDENT, async (_req, res, studentId) => {
  const orderBy = [{ createdAt: "desc" as const }, { id: "desc" as const }];
  const latest = { where: { studentId }, orderBy, select: privacyRequestView };
  const [correction, erasure] = await Promise.all([
    prisma.dataCorrectionRequest.findFirst(latest),
    prisma.erasureRequest.findFirst(latest),
  ]);
  res.json({ correction, erasure });
});

/** ส่งคำขอแก้ไขหรือลบข้อมูลของบัญชีตัวเอง */
export const submitMyPrivacyRequest = privacyHandler(Role.STUDENT, async (req, res, actorUserId) => {
  const input = privacyRequestInput.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ message: "กรุณาระบุรายละเอียดไม่เกิน 500 ตัวอักษร" });
    return;
  }
  const result = await prisma.$transaction((tx) =>
    submitPrivacyRequest(tx, input.data.kind, input.data.reason, { actorUserId, ipAddress: getRequestIpAddress(req) }));
  if (result.outcome === "ineligible") res.status(403).json({ message: "ส่งคำขอนี้ได้จากบัญชีนักศึกษาเท่านั้น" });
  else if (result.outcome === "conflict") res.status(409).json({ message: "มีคำขอที่กำลังรอพิจารณา" });
  else res.status(201).json({ request: result.request });
});

const countPending = async () => {
  const where = { status: ErasureRequestStatus.PENDING };
  const [correction, erasure] = await Promise.all([
    prisma.dataCorrectionRequest.count({ where }), prisma.erasureRequest.count({ where }),
  ]);
  return { correction, erasure };
};

/** จำนวนคำขอที่รอพิจารณา ใช้แสดงบนเมนูแอดมิน */
export const getPendingPrivacyRequestCount = privacyHandler(Role.ADMIN, async (_req, res) => {
  res.json({ pending: await countPending() });
});

/** รายการคำขอสำหรับแอดมิน รายการที่รออยู่เรียงจากเก่าไปใหม่ */
export const listPrivacyRequests = privacyHandler(Role.ADMIN, async (req, res, actorUserId) => {
  const query = listQuery.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ message: "ตัวกรองคำขอไม่ถูกต้อง" });
    return;
  }
  const { status, page } = query.data;
  const order = status === "PENDING" ? "asc" : "desc";
  const options = {
    where: { status }, orderBy: [{ createdAt: order }, { id: order }] as { createdAt?: "asc" | "desc"; id?: "asc" | "desc" }[],
    skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
  };
  const select = { ...privacyRequestView, reason: true, student: { select: { name: true, studentId: true } } } as const;
  const [rows, total, pending] = await Promise.all([
    query.data.kind === "erasure"
      ? prisma.erasureRequest.findMany({ ...options, select: { ...select, profileCleanupKey: true } })
      : prisma.dataCorrectionRequest.findMany({ ...options, select }),
    query.data.kind === "erasure"
      ? prisma.erasureRequest.count({ where: { status } })
      : prisma.dataCorrectionRequest.count({ where: { status } }),
    countPending(),
  ]);
  await writeAuditLog({
    actorUserId, action: "admin.privacy-request.view", entityType: query.data.kind === "erasure" ? "ErasureRequest" : "DataCorrectionRequest",
    description: `status=${status}`, ipAddress: getRequestIpAddress(req),
  });
  res.json({
    pending, total, page, pageSize: PAGE_SIZE,
    requests: rows.map(({ student, ...row }) => {
      const { profileCleanupKey, ...request } = { profileCleanupKey: null, ...row };
      return {
        ...request, filesPending: Boolean(profileCleanupKey),
        student: student && { name: student.name, studentId: formatStudentIdForResponse(student.studentId) },
      };
    }),
  });
});

const refusal = {
  "not-found": [404, "ไม่พบคำขอนี้"],
  conflict: [409, "คำขอนี้มีผู้พิจารณาไปแล้ว"],
  ineligible: [409, "บัญชีนี้ไม่สามารถอนุมัติการลบได้"],
  "open-care": [409, "นักศึกษายังมีเคส นัดหมาย หรือเหตุฉุกเฉินที่ไม่ปิด กรุณาปิดก่อนอนุมัติการลบ"],
} as const;

/** บันทึกผลพิจารณา การอนุมัติคำขอลบจะลบบัญชีและข้อมูลที่เชื่อมโยงทันที */
export const decidePrivacyRequest = privacyHandler(Role.ADMIN, async (req, res, actorUserId) => {
  const params = reviewParams.safeParse(req.params);
  const input = privacyReviewInput.safeParse(req.body);
  if (!params.success || !input.success) {
    res.status(400).json({ message: "กรุณาตรวจผลพิจารณาและเหตุผล (ไม่เกิน 500 ตัวอักษร)" });
    return;
  }
  const { kind, requestId } = params.data;
  const result = await prisma.$transaction(
    (tx) => reviewPrivacyRequest(tx, kind, requestId, input.data, { actorUserId, ipAddress: getRequestIpAddress(req) }),
    { timeout: 30_000 },
  );
  if (result.outcome !== "reviewed") {
    const [status, message] = refusal[result.outcome];
    res.status(status).json({ message });
    return;
  }
  if (result.profileCleanupKey) {
    res.json({ filesPending: !await finishErasureProfileCleanup(prisma, requestId, result.profileCleanupKey) });
    return;
  }
  const subject = kind === "erasure" ? "คำขอลบข้อมูล" : "คำขอแก้ไขข้อมูล";
  await notifyStudent(result.student, {
    actorUserId, sourceType: "PrivacyRequest", sourceId: requestId,
    title: input.data.status === "APPROVED" ? `ดำเนินการ${subject}แล้ว` : `${subject}ไม่ได้รับอนุมัติ`,
    message: "ดูผลพิจารณาได้ที่หน้าโปรไฟล์",
  });
  res.json({ filesPending: false });
});
