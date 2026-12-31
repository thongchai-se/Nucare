import { Role, type Prisma } from "@prisma/client";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { prisma } from "../lib/prisma";
import { formatStudentIdForResponse } from "../lib/user-format";
import { privacyHandler } from "./student-privacy.controller";

const PAGE_SIZE = 25;
const listQuery = z.strictObject({
  kind: z.enum(["health", "cookie"]).default("health"),
  search: z.string().trim().max(100).default(""),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

/** ค้นจากชื่อหรือรหัส รองรับรหัสนักศึกษาที่พิมพ์โดยไม่มีขีด */
export function consentOwnerWhere(search: string): Prisma.UserWhereInput | undefined {
  if (!search) return undefined;
  const compactId = /^\d{10}$/.test(search) ? formatStudentIdForResponse(search) : null;
  return {
    OR: [
      { name: { contains: search, mode: "insensitive" } },
      { studentId: { contains: compactId ?? search } },
      { employeeId: { contains: search, mode: "insensitive" } },
    ],
  };
}

const owner = { select: { name: true, studentId: true, employeeId: true } } as const;
type Owner = { name: string; studentId: string | null; employeeId: string | null } | null;
const describeOwner = (user: Owner) =>
  user && { name: user.name, code: formatStudentIdForResponse(user.studentId) ?? user.employeeId };

/** ประวัติการให้และถอนความยินยอมทั้งข้อมูลสุขภาพและคุกกี้ อ่านได้อย่างเดียว */
export const listConsentLogs = privacyHandler(Role.ADMIN, async (req, res, actorUserId) => {
  const query = listQuery.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ message: "ตัวกรองไม่ถูกต้อง" });
    return;
  }
  const { kind, search, page } = query.data;
  const person = consentOwnerWhere(search);
  const paging = {
    orderBy: [{ createdAt: "desc" }, { id: "desc" }] as { createdAt?: "desc"; id?: "desc" }[],
    skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
  };
  let total: number;
  let logs: object[];
  if (kind === "health") {
    const where = person ? { student: person } : {};
    const [rows, count] = await Promise.all([
      prisma.healthDataConsent.findMany({
        ...paging, where, select: { id: true, version: true, granted: true, createdAt: true, student: owner },
      }),
      prisma.healthDataConsent.count({ where }),
    ]);
    total = count;
    logs = rows.map(({ student, ...row }) => ({ ...row, owner: describeOwner(student) }));
  } else {
    const where = person ? { user: person } : {};
    const [rows, count] = await Promise.all([
      prisma.consentRecord.findMany({
        ...paging, where,
        select: { id: true, policyVersion: true, status: true, analytics: true, ipAddress: true, createdAt: true, user: owner },
      }),
      prisma.consentRecord.count({ where }),
    ]);
    total = count;
    logs = rows.map(({ user, policyVersion, ...row }) => ({ ...row, version: policyVersion, owner: describeOwner(user) }));
  }
  await writeAuditLog({
    actorUserId, action: "admin.consent-log.view", entityType: kind === "health" ? "HealthDataConsent" : "ConsentRecord",
    description: `page=${page}`, ipAddress: getRequestIpAddress(req),
  });
  res.json({ logs, total, page, pageSize: PAGE_SIZE });
});
