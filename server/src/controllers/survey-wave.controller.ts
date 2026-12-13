import {
  AlertPriority,
  AlertType,
  Prisma,
  RiskLevel,
  Role,
  SurveyAudienceType,
  SurveyFrequency,
  SurveyInstrumentCode,
  SurveyWaveStatus,
  WellnessTrendSignalCode,
} from "@prisma/client";
import { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { resolveFormValidationMessage } from "../lib/http-error-message";
import { sendAppEmail } from "../lib/email";
import { logger } from "../lib/logger";
import { chunkList } from "../lib/notify-batch";
import { prisma } from "../lib/prisma";
import { getPrimaryClientOrigin } from "../lib/request-origin";
import { hasAssignedRole } from "../lib/roles";
import {
  previewEligibilityCount,
  syncWaveAssignments,
  toEligibilityRuleInput,
} from "../lib/survey-eligibility-service";
import {
  enrichSurveyResponseScores,
  getGhq28DistressLevel,
  getSurveyInstrumentLabel,
  getSurveyRiskLevel,
  isGhq28SurveyTitle,
  needsLegacySurveyScore,
  readSurveyResultLabel,
} from "../lib/survey-scoring";
import { ensureVersionForWave } from "../lib/survey-versioning";
import { formatStudentIdForResponse } from "../lib/user-format";
import {
  closeExpiredOpenWaves,
  deriveAssignmentStatus,
  syncSurveyActiveFromWaves,
} from "../lib/survey-wave-lifecycle";
import {
  buildWaveOpenAlertCopy,
  pickIncompleteWaveAssignees,
} from "../lib/survey-wave-open-notify";

const nullableDateSchema = z.preprocess((value) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  if (value instanceof Date) {
    return value;
  }
  if (typeof value === "string" || typeof value === "number") {
    return new Date(value);
  }
  return value;
}, z.date().nullable());

const eligibilityRuleSchema = z.object({
  priorRiskLevels: z.array(z.nativeEnum(RiskLevel)).default([]),
  wellnessSignalCodes: z.array(z.nativeEnum(WellnessTrendSignalCode)).default([]),
  studyYears: z.array(z.coerce.number().int().min(1).max(8)).default([]),
  sections: z.array(z.string().trim().min(1).max(40)).default([]),
});

const createWaveSchema = z
  .object({
    label: z.string().trim().min(1).max(200),
    termKey: z.union([z.string().trim().max(40), z.literal(""), z.null()]).optional(),
    weekStart: nullableDateSchema.optional().default(null),
    opensAt: nullableDateSchema,
    closesAt: nullableDateSchema.optional().default(null),
    openNow: z.boolean().optional().default(false),
  })
  .strict()
  .superRefine((wave, context) => {
    if (!wave.opensAt && !wave.openNow) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["opensAt"],
        message: "ระบุวันและเวลาเปิดรับคำตอบ หรือเลือกเปิดทันที",
      });
    }
  });

const eligibilityPreviewSchema = z.object({
  audienceType: z.nativeEnum(SurveyAudienceType),
  rule: eligibilityRuleSchema.nullable().optional(),
});

const serializeWave = (wave: {
  id: string;
  surveyId: string;
  label: string;
  termKey: string | null;
  weekStart: Date | null;
  opensAt: Date;
  closesAt: Date | null;
  status: SurveyWaveStatus;
  versionId?: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count?: { assignments?: number; responses?: number };
}) => ({
  id: wave.id,
  surveyId: wave.surveyId,
  versionId: wave.versionId ?? null,
  label: wave.label,
  termKey: wave.termKey,
  weekStart: wave.weekStart,
  opensAt: wave.opensAt,
  closesAt: wave.closesAt,
  status: wave.status,
  createdAt: wave.createdAt,
  updatedAt: wave.updatedAt,
  assignmentCount: wave._count?.assignments ?? 0,
  responseCount: wave._count?.responses ?? 0,
});

export { syncSurveyActiveFromWaves };

const assignmentStatusQuerySchema = z
  .object({
    status: z.enum(["all", "completed", "pending", "overdue"]).default("all"),
    page: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(100_000)).optional(),
  })
  .strict();

const ASSIGNMENT_ROSTER_PAGE_SIZE = 10;

/** รายการคลื่นของแบบประเมิน */
export const listAdminSurveyWaves = async (req: Request, res: Response): Promise<void> => {
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  try {
    await closeExpiredOpenWaves();

    const survey = await prisma.survey.findUnique({
      where: { id: req.params.id },
      select: { id: true },
    });
    if (!survey) {
      res.status(404).json({ message: "ไม่พบแบบสอบถามนี้ กรุณากลับไปเลือกรายการอีกครั้ง" });
      return;
    }

    const waves = await prisma.surveyWave.findMany({
      where: { surveyId: survey.id },
      orderBy: [{ opensAt: "desc" }, { createdAt: "desc" }],
      include: {
        _count: {
          select: {
            assignments: true,
            responses: true,
          },
        },
      },
    });

    res.status(200).json({ waves: waves.map(serializeWave) });
  } catch (error) {
    logger.error("List survey waves error:", error);
    res.status(500).json({ message: "โหลดรายการรอบแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** สร้างรอบพร้อมบันทึกกิจกรรม และเปิดรับคำตอบเมื่อเลือกเปิดทันที */
export const createAdminSurveyWave = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  const parsed = createWaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      message: resolveFormValidationMessage(parsed.error.issues, "กรุณาตรวจชื่อรอบและวันเวลาเปิดรับคำตอบ"),
      errors: parsed.error.flatten(),
    });
    return;
  }

  const opensAt = parsed.data.openNow ? new Date() : (parsed.data.opensAt as Date);
  if (parsed.data.closesAt && parsed.data.closesAt <= opensAt) {
    res.status(400).json({ message: "วันและเวลาปิดรับคำตอบต้องอยู่หลังเวลาเปิด" });
    return;
  }

  try {
    const survey = await prisma.survey.findUnique({
      where: { id: req.params.id },
      include: { eligibilityRule: true },
    });
    if (!survey) {
      res.status(404).json({ message: "ไม่พบแบบสอบถามนี้ กรุณากลับไปเลือกรายการอีกครั้ง" });
      return;
    }

    const status = parsed.data.openNow ? SurveyWaveStatus.OPEN : SurveyWaveStatus.SCHEDULED;

    const wave = await prisma.$transaction(async (tx) => {
      if (parsed.data.openNow) {
        await tx.surveyWave.updateMany({
          where: { surveyId: survey.id, status: SurveyWaveStatus.OPEN },
          data: { status: SurveyWaveStatus.CLOSED, closesAt: new Date() },
        });
      }

      // ผูกคลื่นกับเวอร์ชันเผยแพร่ล่าสุด (หรือเผยแพร่ใหม่ถ้าไม่มี/คำถามเปลี่ยนไปแล้ว)
      const version = await ensureVersionForWave(survey.id, actorUserId, tx);

      const created = await tx.surveyWave.create({
        data: {
          surveyId: survey.id,
          versionId: version.id,
          label: parsed.data.label.trim(),
          termKey: parsed.data.termKey?.trim() || null,
          weekStart: parsed.data.weekStart,
          opensAt,
          closesAt: parsed.data.closesAt,
          status,
        },
      });

      if (parsed.data.openNow) {
        await syncWaveAssignments({
          waveId: created.id,
          audienceType: survey.audienceType,
          rule: toEligibilityRuleInput(survey.eligibilityRule),
          db: tx,
        });
        await syncSurveyActiveFromWaves(tx, survey.id);
      }

      await writeAuditLog({
        actorUserId,
        action: "admin.survey.wave.create",
        entityType: "SurveyWave",
        entityId: created.id,
        description: formatAuditMetadata({ op: "create", surveyId: survey.id }),
        ipAddress: getRequestIpAddress(req),
      }, tx);
      return tx.surveyWave.findUniqueOrThrow({
        where: { id: created.id },
        include: { _count: { select: { assignments: true, responses: true } } },
      });
    });

    res.status(201).json({
      message: "สร้างรอบแบบสอบถามแล้ว",
      wave: serializeWave(wave),
    });
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : "unknown_error";
    logger.error("[survey] Failed to create survey wave", { code });
    res.status(500).json({ message: "สร้างรอบแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** เปิดคลื่น — สร้าง assignment ตามกฎ และปิดคลื่นอื่นของแบบเดียวกัน */
export const openAdminSurveyWave = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  try {
    const survey = await prisma.survey.findUnique({
      where: { id: req.params.id },
      include: { eligibilityRule: true },
    });
    if (!survey) {
      res.status(404).json({ message: "ไม่พบแบบสอบถามนี้ กรุณากลับไปเลือกรายการอีกครั้ง" });
      return;
    }

    const wave = await prisma.surveyWave.findFirst({
      where: { id: req.params.waveId, surveyId: survey.id },
    });
    if (!wave) {
      res.status(404).json({ message: "ไม่พบรอบแบบสอบถามนี้ กรุณาตรวจรายการรอบอีกครั้ง" });
      return;
    }

    if (wave.status === SurveyWaveStatus.CANCELLED) {
      res.status(400).json({ message: "เปิดรอบนี้ไม่ได้ เพราะยกเลิกไปแล้ว หากต้องการรับคำตอบ ให้สร้างรอบใหม่" });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.surveyWave.updateMany({
        where: {
          surveyId: survey.id,
          status: SurveyWaveStatus.OPEN,
          id: { not: wave.id },
        },
        data: { status: SurveyWaveStatus.CLOSED, closesAt: new Date() },
      });

      // คลื่นที่ยังไม่มีคำตอบ ผูกเวอร์ชันล่าสุดใหม่ตอนเปิด; คลื่นที่มีคำตอบแล้วคงเวอร์ชันเดิมไว้
      const responseCount = await tx.surveyResponse.count({ where: { waveId: wave.id } });
      const versionId =
        responseCount > 0 && wave.versionId
          ? wave.versionId
          : (await ensureVersionForWave(survey.id, actorUserId, tx)).id;

      const opened = await tx.surveyWave.update({
        where: { id: wave.id },
        data: {
          status: SurveyWaveStatus.OPEN,
          versionId,
          opensAt: wave.opensAt > new Date() ? new Date() : wave.opensAt,
        },
        include: {
          _count: { select: { assignments: true, responses: true } },
        },
      });

      await syncWaveAssignments({
        waveId: opened.id,
        audienceType: survey.audienceType,
        rule: toEligibilityRuleInput(survey.eligibilityRule),
        db: tx,
      });
      await syncSurveyActiveFromWaves(tx, survey.id);

      return opened;
    });

    // n = จำนวน assignment ที่ยังไม่ทำ — สร้าง Alert แบบ batch แล้วค่อยส่งเมลเมื่อเปิด EMAIL_NOTIFY_ON_WAVE_OPEN
    const assignees = await prisma.surveyAssignment.findMany({
      where: { waveId: updated.id },
      select: {
        completedAt: true,
        student: {
          select: { id: true, email: true, name: true },
        },
      },
    });
    const students = pickIncompleteWaveAssignees(assignees);

    const { title: alertTitle, message: alertMessage } = buildWaveOpenAlertCopy({
      surveyTitle: survey.title,
      waveLabel: updated.label,
    });
    if (students.length > 0) {
      await prisma.alert.createMany({
        data: students.map((student) => ({
          recipientUserId: student.id,
          actorUserId: actorUserId ?? null,
          studentId: student.id,
          type: AlertType.ADVISOR_FOLLOW_UP,
          priority: AlertPriority.MEDIUM,
          title: alertTitle,
          message: alertMessage,
          sourceType: "SurveyWave",
          sourceId: updated.id,
        })),
      });
    }

    const notifyEmailOnOpen = `${process.env.EMAIL_NOTIFY_ON_WAVE_OPEN || "false"}`.toLowerCase() === "true";
    if (notifyEmailOnOpen) {
      const clientOrigin = getPrimaryClientOrigin();
      const withEmail = students.filter(
        (student): student is { id: string; email: string; name: string } => Boolean(student.email)
      );
      for (const batch of chunkList(withEmail, 8)) {
        await Promise.allSettled(
          batch.map((student) =>
            sendAppEmail({
              to: student.email,
              subject: `NuCare: แบบประเมิน "${survey.title}" เปิดแล้ว`,
              text: `เรียน ${student.name}\n\nรอบ "${updated.label}" ของแบบประเมิน "${survey.title}" เปิดให้ทำแล้ว\nเข้าสู่ระบบ: ${clientOrigin}/student/assessment`,
            })
          )
        );
      }
    }
    const notifiedCount = students.length;

    await writeAuditLog({
      actorUserId,
      action: "admin.survey.wave.open",
      entityType: "SurveyWave",
      entityId: updated.id,
      description: formatAuditMetadata({ op: "open", notifiedCount }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      message: "Wave opened successfully",
      wave: serializeWave(updated),
      notifiedCount,
    });
  } catch (error) {
    logger.error("Open survey wave error:", error);
    res.status(500).json({ message: "เปิดรอบแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** ปิดคลื่นที่เปิดอยู่ */
export const closeAdminSurveyWave = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  try {
    const wave = await prisma.surveyWave.findFirst({
      where: { id: req.params.waveId, surveyId: req.params.id },
    });
    if (!wave) {
      res.status(404).json({ message: "ไม่พบรอบแบบสอบถามนี้ กรุณาตรวจรายการรอบอีกครั้ง" });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const closed = await tx.surveyWave.update({
        where: { id: wave.id },
        data: {
          status: SurveyWaveStatus.CLOSED,
          closesAt: new Date(),
        },
        include: {
          _count: { select: { assignments: true, responses: true } },
        },
      });
      await syncSurveyActiveFromWaves(tx, req.params.id);
      return closed;
    });

    await writeAuditLog({
      actorUserId,
      action: "admin.survey.wave.close",
      entityType: "SurveyWave",
      entityId: updated.id,
      description: formatAuditMetadata({ op: "close" }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      message: "Wave closed successfully",
      wave: serializeWave(updated),
    });
  } catch (error) {
    logger.error("Close survey wave error:", error);
    res.status(500).json({ message: "ปิดรอบแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** ยกเลิกคลื่นที่ SCHEDULED/OPEN เป็น CANCELLED และซิงก์สถานะแบบประเมินถ้าคลื่นเคย OPEN */
export const cancelAdminSurveyWave = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  try {
    const wave = await prisma.surveyWave.findFirst({
      where: { id: req.params.waveId, surveyId: req.params.id },
    });
    if (!wave) {
      res.status(404).json({ message: "ไม่พบรอบแบบสอบถามนี้ กรุณาตรวจรายการรอบอีกครั้ง" });
      return;
    }

    if (wave.status !== SurveyWaveStatus.SCHEDULED && wave.status !== SurveyWaveStatus.OPEN) {
      res.status(400).json({ message: "ยกเลิกได้เฉพาะรอบที่รอเปิดหรือกำลังเปิดรับคำตอบ" });
      return;
    }

    const wasOpen = wave.status === SurveyWaveStatus.OPEN;
    const updated = await prisma.$transaction(async (tx) => {
      const cancelled = await tx.surveyWave.update({
        where: { id: wave.id },
        data: { status: SurveyWaveStatus.CANCELLED },
        include: {
          _count: { select: { assignments: true, responses: true } },
        },
      });
      if (wasOpen) {
        await syncSurveyActiveFromWaves(tx, wave.surveyId);
      }
      return cancelled;
    });

    await writeAuditLog({
      actorUserId,
      action: "admin.survey.wave.cancel",
      entityType: "SurveyWave",
      entityId: updated.id,
      description: formatAuditMetadata({ op: "cancel", surveyId: wave.surveyId, wasOpen }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      message: "Wave cancelled successfully",
      wave: serializeWave(updated),
    });
  } catch (error) {
    logger.error("Cancel survey wave error:", error);
    res.status(500).json({ message: "ยกเลิกรอบแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** รายชื่อ assignment ของคลื่นพร้อมสถานะ completed/pending/overdue และสรุปจำนวน (ผู้ดูแลระบบเท่านั้น) */
export const listAdminSurveyWaveAssignments = async (
  req: Request,
  res: Response
): Promise<void> => {
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  const parsedQuery = assignmentStatusQuerySchema.safeParse(req.query);
  if (!parsedQuery.success) {
    res.status(400).json({ message: "กรุณาตรวจตัวกรองรายชื่อนิสิต", errors: parsedQuery.error.flatten() });
    return;
  }
  const statusFilter = parsedQuery.data.status;

  try {
    await closeExpiredOpenWaves();

    const payload = await prisma.$transaction(async (db) => {
      const wave = await db.surveyWave.findFirst({
        where: { id: req.params.waveId, surveyId: req.params.id },
        select: { id: true, surveyId: true, status: true, closesAt: true },
      });
      if (!wave) return null;

      const now = new Date();
      // สถานะ overdue ของคนที่ยังไม่ทำ ขึ้นกับคลื่นเท่านั้น จึงคำนวณครั้งเดียวต่อคลื่น
      const incompleteIsOverdue =
        deriveAssignmentStatus({
          completedAt: null,
          closesAt: wave.closesAt,
          waveStatus: wave.status,
          now,
        }) === "overdue";

      const [total, completed] = await Promise.all([
        db.surveyAssignment.count({ where: { waveId: wave.id } }),
        db.surveyAssignment.count({ where: { waveId: wave.id, completedAt: { not: null } } }),
      ]);
      const incomplete = total - completed;
      const summary = {
        total,
        completed,
        pending: incompleteIsOverdue ? 0 : incomplete,
        overdue: incompleteIsOverdue ? incomplete : 0,
      };

      let completedAtFilter: Prisma.SurveyAssignmentWhereInput["completedAt"] | undefined;
      if (statusFilter === "completed") {
        completedAtFilter = { not: null };
      } else if (statusFilter === "pending" || statusFilter === "overdue") {
        completedAtFilter = null;
      }
      const filteredTotal = statusFilter === "all" ? summary.total : summary[statusFilter];
      const page = Math.min(parsedQuery.data.page ?? 1, Math.max(1, Math.ceil(filteredTotal / ASSIGNMENT_ROSTER_PAGE_SIZE)));

      const assignments = filteredTotal === 0
        ? []
        : await db.surveyAssignment.findMany({
            where: {
              waveId: wave.id,
              ...(completedAtFilter !== undefined ? { completedAt: completedAtFilter } : {}),
            },
            orderBy: [{ eligibleAt: "asc" }, { id: "asc" }],
            ...(parsedQuery.data.page === undefined ? {} : {
              skip: (page - 1) * ASSIGNMENT_ROSTER_PAGE_SIZE,
              take: ASSIGNMENT_ROSTER_PAGE_SIZE,
            }),
            select: {
              id: true,
              studentId: true,
              eligibleAt: true,
              completedAt: true,
              student: {
                select: { name: true, studentId: true, studyYear: true, section: true },
              },
            },
          });

      // ดึงรหัสคำตอบเฉพาะนิสิตในรายการหน้านี้แล้วจับคู่ด้วย Map
      const responses = assignments.length
        ? await db.surveyResponse.findMany({
            where: { waveId: wave.id, ...(parsedQuery.data.page === undefined ? {} : { studentId: { in: assignments.map((row) => row.studentId) } }) },
            select: { id: true, studentId: true },
          })
        : [];
      const responseIdByStudent = new Map(responses.map((row) => [row.studentId, row.id]));

      return {
        assignments: assignments.map((row) => ({
          id: row.id,
          studentId: row.studentId,
          studentName: row.student.name,
          studentCode: formatStudentIdForResponse(row.student.studentId),
          studyYear: row.student.studyYear,
          section: row.student.section,
          eligibleAt: row.eligibleAt,
          completedAt: row.completedAt,
          status: deriveAssignmentStatus({
            completedAt: row.completedAt,
            closesAt: wave.closesAt,
            waveStatus: wave.status,
            now,
          }),
          responseId: responseIdByStudent.get(row.studentId) ?? null,
        })),
        summary,
        ...(parsedQuery.data.page === undefined ? {} : { page, pageSize: ASSIGNMENT_ROSTER_PAGE_SIZE }),
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    if (!payload) {
      res.status(404).json({ message: "ไม่พบรอบแบบสอบถามนี้ กรุณาตรวจรายการรอบอีกครั้ง" });
      return;
    }
    res.status(200).json(payload);
  } catch {
    res.status(500).json({ message: "โหลดรายชื่อนิสิตที่ได้รับแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** ดูจำนวนนักศึกษาที่เข้าเกณฑ์ (ไม่คืนรายชื่อ) */
export const previewAdminSurveyEligibility = async (req: Request, res: Response): Promise<void> => {
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  const parsed = eligibilityPreviewSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ message: "กรุณาตรวจเงื่อนไขกลุ่มเป้าหมาย", errors: parsed.error.flatten() });
    return;
  }

  try {
    const survey = await prisma.survey.findUnique({
      where: { id: req.params.id },
      include: { eligibilityRule: true },
    });
    if (!survey) {
      res.status(404).json({ message: "ไม่พบแบบสอบถามนี้ กรุณากลับไปเลือกรายการอีกครั้ง" });
      return;
    }

    const rule =
      parsed.data.rule !== undefined
        ? parsed.data.rule
        : toEligibilityRuleInput(survey.eligibilityRule);

    const matchedCount = await previewEligibilityCount({
      audienceType: parsed.data.audienceType,
      rule,
    });

    res.status(200).json({ matchedCount });
  } catch (error) {
    logger.error("Preview survey eligibility error:", error);
    res.status(500).json({ message: "ดูจำนวนกลุ่มเป้าหมายไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** รายการคำตอบต่อคลื่น (มีคะแนน/เสี่ยง — ทีมเท่านั้น) */
export const listAdminSurveyWaveResponses = async (req: Request, res: Response): Promise<void> => {
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  try {
    const wave = await prisma.surveyWave.findFirst({
      where: { id: req.params.waveId, surveyId: req.params.id },
      include: {
        survey: {
          select: { id: true, title: true },
        },
      },
    });
    if (!wave) {
      res.status(404).json({ message: "ไม่พบรอบแบบสอบถามนี้ กรุณาตรวจรายการรอบอีกครั้ง" });
      return;
    }

    const responses = await prisma.surveyResponse.findMany({
      where: { waveId: wave.id },
      orderBy: { submittedAt: "desc" },
      select: {
        id: true,
        submittedAt: true,
        totalScore: true,
        maxScore: true,
        scorePercent: true,
        riskLevel: true,
        instrument: true,
        scoredAt: true,
        scoringSnapshot: true,
        student: {
          select: {
            id: true,
            name: true,
            studentId: true,
            studyYear: true,
            section: true,
          },
        },
      },
    });

    const needsRescoreIds = responses
      .filter(needsLegacySurveyScore)
      .map((response) => response.id);

    const surveyQuestions =
      needsRescoreIds.length > 0
        ? await prisma.surveyQuestion.findMany({
            where: { surveyId: wave.surveyId },
            orderBy: { order: "asc" },
          })
        : [];

    const answersByResponseId = new Map<
      string,
      Array<{ questionId: string; value: unknown }>
    >();
    if (needsRescoreIds.length > 0) {
      const answerRows = await prisma.surveyAnswer.findMany({
        where: { responseId: { in: needsRescoreIds } },
        select: { responseId: true, questionId: true, value: true },
      });
      for (const row of answerRows) {
        const list = answersByResponseId.get(row.responseId) ?? [];
        list.push({ questionId: row.questionId, value: row.value });
        answersByResponseId.set(row.responseId, list);
      }
    }

    res.status(200).json({
      wave: serializeWave({ ...wave, _count: { responses: responses.length } }),
      responses: responses.map((response) => {
        const scored =
          needsLegacySurveyScore(response)
            ? enrichSurveyResponseScores(
                wave.survey.title,
                surveyQuestions,
                answersByResponseId.get(response.id) ?? []
              )
            : null;
        const totalScore = response.totalScore ?? scored?.totalScore ?? 0;
        const maxScore = response.maxScore || scored?.maxScore || 0;
        const scorePercent =
          response.scorePercent ??
          scored?.scorePercent ??
          (maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : null);
        const riskLevel =
          scored !== null
            ? getSurveyRiskLevel(wave.survey.title, totalScore, maxScore)
            : response.riskLevel;
        const resultLabel = readSurveyResultLabel(response.scoringSnapshot);
        const distress = !resultLabel && (response.instrument === "GHQ-28" || isGhq28SurveyTitle(wave.survey.title))
          ? getGhq28DistressLevel(totalScore)
          : null;

        return {
          id: response.id,
          submittedAt: response.submittedAt,
          totalScore,
          maxScore,
          scorePercent,
          riskLevel,
          instrument: response.instrument ?? getSurveyInstrumentLabel(wave.survey.title),
          distressLevel: distress?.level ?? null,
          distressLabel: distress?.labelTh ?? null,
          resultLabel,
          scoredAt: response.scoredAt ?? response.submittedAt,
          student: {
            ...response.student,
            studentId: formatStudentIdForResponse(response.student.studentId),
          },
        };
      }),
    });
  } catch (error) {
    logger.error("List wave responses error:", error);
    res.status(500).json({ message: "โหลดผลแบบสอบถามของรอบนี้ไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

export const surveyWaveSchemas = {
  eligibilityRuleSchema,
  createWaveSchema,
};

export type SurveyScheduleMeta = {
  frequency: SurveyFrequency;
  audienceType: SurveyAudienceType;
  instrumentCode: SurveyInstrumentCode;
};
