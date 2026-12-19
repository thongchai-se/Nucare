import type { Request } from "express";
import type { Prisma } from "@prisma/client";
import { getRequestIpAddress, writeAuditLog } from "./audit-log";
import { formatAuditMetadata } from "./audit-metadata";

export type ExecutiveIndividualAuditInput = {
  actorUserId: string;
  /** นิสิตที่ถูกเปิดดู/ส่งออกข้อมูล */
  studentId: string;
  /** ชื่อ action ใน AuditLog เช่น executive.student-detail.view */
  action: string;
  /** ลักษณะการเข้าถึง เช่น view_dossier / export_assessments */
  op: string;
  /** route ที่ใช้เข้าถึง (ระบุวัตถุประสงค์การเข้าถึง) */
  route: string;
  ipAddress?: string | null;
};

/** รวม base path + route pattern ของคำขอ เช่น /api/executive/students/:studentUserId */
export function executiveRouteOf(req: Pick<Request, "baseUrl" | "route">): string {
  const pattern = typeof req.route?.path === "string" ? req.route.path : "";
  return `${req.baseUrl ?? ""}${pattern}`;
}

/**
 * บันทึก AuditLog ทุกครั้งที่ผู้บริหารเปิด dossier รายบุคคลหรือส่งออกข้อมูลรายบุคคล
 * เก็บเฉพาะ actor, studentId, op และ route — ไม่เก็บเนื้อหาข้อมูลสุขภาพ
 * ผู้เรียกต้อง await ก่อนตอบข้อมูล: ถ้าเขียน log ไม่ได้ ให้ล้มทั้งคำขอ (fail closed)
 */
export async function writeExecutiveIndividualAudit(
  input: ExecutiveIndividualAuditInput,
  db?: Pick<Prisma.TransactionClient, "auditLog">
): Promise<void> {
  await writeAuditLog(
    {
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: "User",
      entityId: input.studentId,
      description: formatAuditMetadata({
        op: input.op,
        studentId: input.studentId,
        route: input.route,
      }),
      ipAddress: input.ipAddress ?? null,
    },
    db
  );
}

/** ช่วยให้ controller เรียกสั้น ๆ โดยดึง route และ IP จาก request */
export function auditExecutiveIndividualRequest(
  req: Request,
  input: Omit<ExecutiveIndividualAuditInput, "route" | "ipAddress" | "actorUserId"> & {
    actorUserId: string;
  }
): Promise<void> {
  return writeExecutiveIndividualAudit({
    ...input,
    route: executiveRouteOf(req),
    ipAddress: getRequestIpAddress(req),
  });
}

/** ตัดเบอร์โทรผู้ปกครองออกจากการ์ดนิสิตก่อนส่งให้ผู้บริหาร */
export function omitGuardianPhone<T extends { guardianPhone?: string | null }>(
  card: T
): Omit<T, "guardianPhone"> {
  const { guardianPhone: _guardianPhone, ...rest } = card;
  return rest;
}
