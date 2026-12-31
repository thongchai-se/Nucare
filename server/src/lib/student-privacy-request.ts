import { ErasureRequestStatus, Role, type Prisma } from "@prisma/client";
import { z } from "zod";
import { noOpenCareWhere } from "./account-retention";
import { writeAuditLog } from "./audit-log";
import { lockPrivacyAccount } from "./health-data-consent";
import { eraseStudentPersonalData } from "./student-erasure";
import { uploadOwnerKey } from "./upload-storage";

export const PRIVACY_REQUEST_KINDS = ["correction", "erasure"] as const;
export type PrivacyRequestKind = (typeof PRIVACY_REQUEST_KINDS)[number];

const reason = z.string().trim().min(1).max(500);
export const privacyRequestInput = z.strictObject({ kind: z.enum(PRIVACY_REQUEST_KINDS), reason });
export const privacyReviewInput = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("APPROVED") }),
  z.strictObject({ status: z.literal("REJECTED"), reason }),
]);

type Actor = { actorUserId: string; ipAddress: string | null };
type Decision = z.infer<typeof privacyReviewInput>;
export type PrivacyReviewResult =
  | { outcome: "not-found" | "conflict" | "ineligible" | "open-care" }
  | { outcome: "reviewed"; profileCleanupKey: string | null; student: { id: string; email: string | null } };

export const privacyRequestView = { id: true, status: true, createdAt: true, reviewedAt: true, reviewReason: true } as const;

/** บัญชีที่ลบทั้งบัญชีได้ต้องเป็นนักศึกษาอย่างเดียว ไม่มีบทบาทบุคลากร */
export function isStudentErasureAccount(account: { role: Role; additionalRoles: Role[]; employeeId: string | null }) {
  return account.role === Role.STUDENT && account.additionalRoles.every((role) => role === Role.STUDENT) && !account.employeeId;
}

const entityTypes = { correction: "DataCorrectionRequest", erasure: "ErasureRequest" } as const;

/** บันทึกคำขอหลังล็อกบัญชี คำขอชนิดเดียวกันรอพิจารณาได้ครั้งละหนึ่งรายการ */
export async function submitPrivacyRequest(
  tx: Prisma.TransactionClient, kind: PrivacyRequestKind, text: string, actor: Actor,
) {
  const studentId = actor.actorUserId;
  await lockPrivacyAccount(tx, studentId);
  const student = await tx.user.findUnique({
    where: { id: studentId, isActive: true }, select: { role: true, additionalRoles: true, employeeId: true },
  });
  if (!student || (kind === "erasure" && !isStudentErasureAccount(student))) return { outcome: "ineligible" } as const;

  const where = { studentId, status: ErasureRequestStatus.PENDING };
  const data = { studentId, reason: text };
  const pending = kind === "erasure"
    ? await tx.erasureRequest.count({ where })
    : await tx.dataCorrectionRequest.count({ where });
  if (pending) return { outcome: "conflict" } as const;
  const request = kind === "erasure"
    ? await tx.erasureRequest.create({ data, select: privacyRequestView })
    : await tx.dataCorrectionRequest.create({ data, select: privacyRequestView });
  await writeAuditLog({
    ...actor, action: `student.${kind}.request`, entityType: entityTypes[kind], entityId: request.id, description: "outcome=PENDING",
  }, tx);
  return { outcome: "created", request } as const;
}

/**
 * บันทึกผลพร้อม audit ในธุรกรรมเดียว ล็อกบัญชีก่อนแก้คำขอเพื่อป้องกันการพิจารณาซ้ำ
 * อนุมัติการลบไม่ได้ขณะที่ยังมีเคส นัด หรือเหตุฉุกเฉินค้างอยู่ เพื่อไม่ให้ผู้ดูแลเสียข้อมูลระหว่างช่วยเหลือ
 */
export async function reviewPrivacyRequest(
  tx: Prisma.TransactionClient, kind: PrivacyRequestKind, requestId: string, decision: Decision, reviewer: Actor,
): Promise<PrivacyReviewResult> {
  const select = { studentId: true, status: true } as const;
  const found = kind === "erasure"
    ? await tx.erasureRequest.findUnique({ where: { id: requestId }, select })
    : await tx.dataCorrectionRequest.findUnique({ where: { id: requestId }, select });
  if (!found) return { outcome: "not-found" };
  if (!found.studentId || found.status !== ErasureRequestStatus.PENDING) return { outcome: "conflict" };
  if (found.studentId === reviewer.actorUserId) return { outcome: "ineligible" };

  await lockPrivacyAccount(tx, found.studentId);
  const student = await tx.user.findUnique({
    where: { id: found.studentId },
    select: { id: true, role: true, additionalRoles: true, employeeId: true, studentId: true, email: true },
  });
  if (!student) return { outcome: "conflict" };
  const erases = kind === "erasure" && decision.status === "APPROVED";
  if (erases) {
    if (!isStudentErasureAccount(student)) return { outcome: "ineligible" };
    if (!await tx.user.count({ where: { id: student.id, ...noOpenCareWhere } })) return { outcome: "open-care" };
  }

  const profileCleanupKey = erases ? uploadOwnerKey(student.id) : null;
  const where = { id: requestId, studentId: student.id, status: ErasureRequestStatus.PENDING };
  const data = {
    status: decision.status, reviewerId: reviewer.actorUserId, reviewedAt: new Date(),
    reviewReason: decision.status === "REJECTED" ? decision.reason : null,
  };
  const changed = kind === "erasure"
    ? await tx.erasureRequest.updateMany({ where, data: { ...data, profileCleanupKey } })
    : await tx.dataCorrectionRequest.updateMany({ where, data });
  if (!changed.count) return { outcome: "conflict" };

  if (erases) await eraseStudentPersonalData(tx, student);
  await writeAuditLog({
    ...reviewer, action: `admin.${kind}.${decision.status === "APPROVED" ? "approve" : "reject"}`,
    entityType: entityTypes[kind], entityId: requestId, description: `outcome=${decision.status}`,
  }, tx);
  return { outcome: "reviewed", profileCleanupKey, student: { id: student.id, email: student.email } };
}
