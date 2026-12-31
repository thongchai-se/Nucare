import { ErasureRequestStatus, Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { accountStatusData } from "./account-retention";
import { writeAuditLog } from "./audit-log";
import { formatAuditMetadata } from "./audit-metadata";
import { normalizePersonNameForRole } from "./name-prefix";
import { managedStaffRoleValues, type ManagedStaffRole } from "./roles";
import { studentIdForms, type SsoIdentity } from "./sso";
import { generateNextStaffEmployeeId } from "./staff-employee-id";
import { MAX_STUDY_YEAR, MIN_STUDY_YEAR } from "./study-year";

/** คำขอที่พิจารณาแล้วเก็บไว้เท่านี้ เพื่อไม่เก็บข้อมูลของคนที่ไม่ได้ใช้ระบบนานเกินจำเป็น */
const DECIDED_RETENTION_DAYS = 90;

/** ไม่ให้สิทธิ์ผู้ดูแลระบบจากคำขอ ต้องเพิ่มเองที่หน้าจัดการบุคลากร */
type GrantableStaffRole = Exclude<ManagedStaffRole, typeof Role.ADMIN>;
export const ACCESS_STAFF_ROLES = managedStaffRoleValues.filter((role): role is GrantableStaffRole => role !== Role.ADMIN);

const name = z.string().trim().min(2).max(120);
export const accessDecisionInput = z.union([
  z.strictObject({
    status: z.literal("APPROVED"), role: z.literal(Role.STUDENT), name,
    studentId: z.string().trim().regex(/^\d{9}-\d$/), studyYear: z.number().int().min(MIN_STUDY_YEAR).max(MAX_STUDY_YEAR),
    section: z.string().trim().min(1).max(50),
  }),
  z.strictObject({
    status: z.literal("APPROVED"), name,
    role: z.enum(ACCESS_STAFF_ROLES as [GrantableStaffRole, ...GrantableStaffRole[]]),
  }),
  z.strictObject({ status: z.literal("REJECTED"), reason: z.string().trim().min(1).max(500) }),
]);
export type AccessDecision = z.infer<typeof accessDecisionInput>;

type RequestStore = Pick<Prisma.TransactionClient, "accessRequest" | "auditLog">;
type Actor = { actorUserId: string; ipAddress: string | null };

const clip = (value: string | null, max: number) => value?.slice(0, max) ?? null;

/**
 * บันทึกคำขอหนึ่งรายการต่อหนึ่งบัญชี มข. การเข้าซ้ำไม่เปิดคำขอที่ปฏิเสธไปแล้ว
 * ต้องมีอีเมลหรือรหัสที่ผู้ให้บริการยืนยัน เพื่อให้แอดมินรู้ว่าเป็นใคร
 */
export async function recordAccessRequest(
  identity: SsoIdentity, db: RequestStore, ipAddress: string | null,
): Promise<"requested" | "declined" | "failed"> {
  if (!identity.email && !identity.studentId && !identity.employeeId) return "failed";
  const key = { ssoIssuer: identity.issuer, ssoSubject: identity.subject };
  const existing = await db.accessRequest.findUnique({ where: { ssoIssuer_ssoSubject: key }, select: { status: true } });
  if (existing?.status === ErasureRequestStatus.REJECTED) return "declined";
  if (existing?.status === ErasureRequestStatus.PENDING) return "requested";

  const data = {
    name: clip(identity.name, 120), email: clip(identity.email, 254),
    studentId: clip(identity.studentId, 40), employeeId: clip(identity.employeeId, 40),
  };
  // บัญชีที่เคยอนุมัติแล้วถูกลบไป ต้องขอใหม่และรออนุมัติอีกครั้ง
  const { id } = await db.accessRequest.upsert({
    where: { ssoIssuer_ssoSubject: key },
    create: { ...key, ...data },
    update: { ...data, status: ErasureRequestStatus.PENDING, createdAt: new Date(), reviewedAt: null, reviewerId: null, reviewReason: null },
    select: { id: true },
  });
  await writeAuditLog({
    action: "auth.access-request.create", entityType: "AccessRequest", entityId: id, description: "outcome=PENDING", ipAddress,
  }, db);
  return "requested";
}

/** แอดมินอาจเพิ่มบัญชีทางอื่นไปก่อน เมื่อเข้าได้แล้วคำขอที่ค้างจึงไม่ต้องพิจารณา */
export async function clearPendingAccessRequest(identity: SsoIdentity, db: Pick<Prisma.TransactionClient, "accessRequest">): Promise<void> {
  await db.accessRequest.deleteMany({
    where: { ssoIssuer: identity.issuer, ssoSubject: identity.subject, status: ErasureRequestStatus.PENDING },
  });
}

/** ลบคำขอที่พิจารณาแล้วเมื่อพ้นกำหนด */
export async function purgeDecidedAccessRequests(db: Pick<Prisma.TransactionClient, "accessRequest">, now = new Date()): Promise<number> {
  const { count } = await db.accessRequest.deleteMany({
    where: { reviewedAt: { lt: new Date(now.getTime() - DECIDED_RETENTION_DAYS * 86_400_000) } },
  });
  return count;
}

export type AccessReviewResult =
  | { outcome: "not-found" | "conflict" | "duplicate" }
  | { outcome: "reviewed"; email: string | null };

/**
 * ตัดสินคำขอในธุรกรรมเดียว การอนุมัติสร้างบัญชีที่ผูกกับบัญชี มข. เดิมของผู้ขอ
 * คำขอที่เคยปฏิเสธอนุมัติภายหลังได้ แต่คำขอที่อนุมัติแล้วเปลี่ยนไม่ได้
 */
export async function reviewAccessRequest(
  tx: Prisma.TransactionClient, requestId: string, decision: AccessDecision, passwordHash: string, reviewer: Actor,
): Promise<AccessReviewResult> {
  const request = await tx.accessRequest.findUnique({ where: { id: requestId } });
  if (!request) return { outcome: "not-found" };
  const approves = decision.status === "APPROVED";
  const claimed = await tx.accessRequest.updateMany({
    where: {
      id: requestId,
      status: approves ? { not: ErasureRequestStatus.APPROVED } : ErasureRequestStatus.PENDING,
    },
    data: {
      status: decision.status, reviewerId: reviewer.actorUserId, reviewedAt: new Date(),
      reviewReason: approves ? null : decision.reason,
    },
  });
  if (!claimed.count) return { outcome: "conflict" };

  let userId: string | undefined;
  if (approves) {
    const isStudent = decision.role === Role.STUDENT;
    const matches: Prisma.UserWhereInput[] = [
      { ssoIssuer: request.ssoIssuer, ssoSubject: request.ssoSubject },
      ...(request.email ? [{ email: { equals: request.email, mode: "insensitive" as const } }] : []),
      ...(isStudent ? [{ studentId: { in: studentIdForms(decision.studentId) } }] : []),
      ...(!isStudent && request.employeeId ? [{ employeeId: request.employeeId }] : []),
    ];
    if (await tx.user.count({ where: { OR: matches } })) throw new DuplicateAccountError();
    const user = await tx.user.create({
      data: {
        name: normalizePersonNameForRole(decision.name, decision.role), email: request.email, role: decision.role,
        ...(isStudent
          ? { studentId: decision.studentId, studyYear: decision.studyYear, section: decision.section }
          : { employeeId: request.employeeId ?? await generateNextStaffEmployeeId(tx, decision.role) }),
        ssoIssuer: request.ssoIssuer, ssoSubject: request.ssoSubject,
        password: passwordHash, mustChangePassword: true, ...accountStatusData(true),
      },
      select: { id: true },
    });
    userId = user.id;
  }
  await writeAuditLog({
    ...reviewer, action: `admin.access-request.${approves ? "approve" : "reject"}`, entityType: "AccessRequest", entityId: requestId,
    description: formatAuditMetadata({ outcome: decision.status, ...(approves ? { role: decision.role, userId } : {}) }),
  }, tx);
  return { outcome: "reviewed", email: request.email };
}

/** ยกเลิกทั้งธุรกรรมเมื่อมีบัญชีเดิมอยู่แล้ว คำขอจึงยังรอพิจารณา */
export class DuplicateAccountError extends Error {}
