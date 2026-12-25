import { Prisma, Role } from "@prisma/client";
import { Request, Response } from "express";
import {
  advisorAssignmentImportSchema,
  normalizeAssignmentStudentId,
  planAdvisorAssignments,
  type AdvisorAssignmentPlan,
} from "../lib/advisor-assignment-import";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";
import { buildUserHasRoleWhere } from "../lib/roles";

const TRANSACTION_TIMEOUT_MS = 120_000;
const PREVIEW_PAIR_LIMIT = 500;

const toResponseBody = (plan: AdvisorAssignmentPlan, dryRun: boolean) => ({
  dryRun,
  summary: plan.summary,
  advisors: plan.advisors,
  pairs: plan.pairs.slice(0, PREVIEW_PAIR_LIMIT).map((pair) => ({
    studentId: pair.studentId,
    studentName: pair.studentName,
    advisorEmail: pair.advisorEmail,
    advisorName: pair.advisorName,
    previousAdvisorName: pair.previousAdvisorName,
    status: pair.status,
  })),
  totalPairs: plan.pairs.length,
  errors: plan.errors,
});

/**
 * จับคู่นักศึกษากับอาจารย์ที่ปรึกษาจากไฟล์ (เฉพาะ ADMIN) — ขั้นที่ 3 ของหน้านำเข้า
 * — ใช้เฉพาะบัญชีที่มีอยู่แล้ว ไม่สร้างหรือแก้ข้อมูลผู้ใช้
 * — dryRun: ตรวจและสรุปผลโดยไม่เขียนข้อมูล
 * — นำเข้าจริง: ทั้งหมดหรือไม่มีเลยภายใน transaction เดียว และ audit log เก็บเฉพาะจำนวน
 */
export const importAdvisorAssignments = async (req: Request, res: Response): Promise<void> => {
  const parsed = advisorAssignmentImportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "ข้อมูลที่ส่งมาไม่ถูกต้อง", errors: parsed.error.flatten() });
    return;
  }
  const { dryRun, rows } = parsed.data;

  try {
    const studentIds = new Set<string>();
    const emails = new Set<string>();
    for (const row of rows) {
      const studentId = normalizeAssignmentStudentId(row.studentId);
      if (studentId) studentIds.add(studentId);
      const email = row.advisorEmail?.trim().toLowerCase();
      if (email) emails.add(email);
    }
    // แถวที่ไม่มีอีเมลหาอาจารย์จากชื่อ จึงต้องโหลดบัญชีอาจารย์ที่ใช้งานอยู่ทั้งหมดมาเทียบ
    const matchByName = rows.some((row) => !row.advisorEmail && row.advisorName);

    const [students, advisors] = await Promise.all([
      prisma.user.findMany({
        where: { role: Role.STUDENT, studentId: { in: [...studentIds] } },
        select: { id: true, studentId: true, name: true },
      }),
      prisma.user.findMany({
        where: {
          OR: [
            { email: { in: [...emails], mode: "insensitive" } },
            ...(matchByName ? [{ isActive: true, ...buildUserHasRoleWhere(Role.ADVISOR) }] : []),
          ],
        },
        select: { id: true, email: true, name: true, role: true, additionalRoles: true },
      }),
    ]);

    const activeAssignments =
      students.length > 0
        ? await prisma.studentAdvisorAssignment.findMany({
            where: { studentId: { in: students.map((student) => student.id) }, isActive: true },
            select: { studentId: true, advisorId: true, advisor: { select: { name: true } } },
          })
        : [];

    const plan = planAdvisorAssignments(
      rows,
      students.flatMap((student) => (student.studentId ? [{ ...student, studentId: student.studentId }] : [])),
      advisors.flatMap((advisor) => (advisor.email ? [{ ...advisor, email: advisor.email }] : [])),
      activeAssignments.map((item) => ({
        studentUserId: item.studentId,
        advisorUserId: item.advisorId,
        advisorName: item.advisor.name,
      }))
    );

    res.setHeader("Cache-Control", "no-store");
    if (dryRun) {
      res.status(200).json(toResponseBody(plan, true));
      return;
    }
    if (plan.errors.length > 0) {
      res.status(400).json(toResponseBody(plan, false));
      return;
    }

    const toAssign = plan.pairs.filter((pair) => pair.status !== "unchanged");
    if (toAssign.length > 0) {
      await prisma.$transaction(
        async (tx) => {
          const studentUserIds = toAssign.map((pair) => pair.studentUserId);
          // ล็อกบัญชีนักศึกษาตามลำดับ id เหมือนการเปลี่ยนที่ปรึกษาจากหน้าอื่น เพื่อกันการแก้ชนกัน
          await tx.$queryRaw`
            SELECT "id" FROM "User"
            WHERE "id" IN (${Prisma.join(studentUserIds)})
            ORDER BY "id"
            FOR UPDATE
          `;
          await tx.studentAdvisorAssignment.updateMany({
            where: { studentId: { in: studentUserIds }, isActive: true },
            data: { isActive: false },
          });
          await tx.studentAdvisorAssignment.createMany({
            data: toAssign.map((pair) => ({
              studentId: pair.studentUserId,
              advisorId: pair.advisorUserId,
              isActive: true,
            })),
          });
        },
        { timeout: TRANSACTION_TIMEOUT_MS, maxWait: 10_000 }
      );
    }

    try {
      await writeAuditLog({
        actorUserId: req.user?.userId,
        action: "admin.advisor-assignment.import",
        entityType: "StudentAdvisorAssignment",
        description: formatAuditMetadata({
          op: "advisor_assignment_import",
          created: plan.summary.create,
          changed: plan.summary.change,
          unchanged: plan.summary.unchanged,
        }),
        ipAddress: getRequestIpAddress(req),
      });
    } catch (auditError) {
      logger.error("Write audit log after advisor assignment import error:", auditError);
    }

    res.status(200).json(toResponseBody(plan, false));
  } catch (error) {
    logger.error("Import advisor assignments error:", error);
    res.status(500).json({ message: "จับคู่อาจารย์ที่ปรึกษาไม่สำเร็จ" });
  }
};
