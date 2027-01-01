import { notifyStudent } from "../lib/student-notification";
import { STUDENT_DEVELOPMENT_REQUEST_SOURCE } from "../lib/student-development-request";
import {
  AlertPriority,
  AlertStatus,
  AlertType,
  Prisma,
  ReferralStatus,
  ReferralTarget,
  Role,
  SurveyWaveKind,
  SurveyWaveStatus,
} from "@prisma/client";
import { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import {
  canMutateAcceptedReferral,
  mentalHealthOwnershipDeniedMessage,
} from "../lib/mental-health-ownership";
import {
  canTransitionMentalHealthReferralStatus,
  mentalHealthReferralTransitionError,
} from "../lib/mental-health-referral-status";
import { notifyUser } from "../lib/notify-user";
import { notifyManyUsers } from "../lib/notify-batch";
import { logger } from "../lib/logger";
import { acceptingWaveWhere } from "../lib/survey-wave-open-notify";
import { countProfileRiskLevels, loadStudentScreeningProfiles } from "../lib/executive-analytics";
import { prisma } from "../lib/prisma";
import { getPrimaryClientOrigin } from "../lib/request-origin";
import { hasAssignedRole } from "../lib/roles";
import { closeReferralReceivedAlerts } from "../lib/close-referral-alerts";
import { filterReferralAlertsForPortalTarget } from "../lib/referral-alert-portal-filter";
import {
  escapeHtmlForEmail,
  isStudentDevelopmentPendingAssessment,
  summarizeOpenRounds,
  summarizeScreeningProgress,
} from "../lib/student-development-pending";
import { decideWelfareClaim, HELD_BY_OTHER_MESSAGE, heldByOtherWhere, holdersByStudent } from "../lib/student-development-claim";
import {
  auditWelfareDetailRead,
  compareWelfareCases,
  serializeWelfareCaseForActor,
  WELFARE_REFERRAL_LABEL,
} from "../lib/student-development-case-view";
import { DEFAULT_ADVISOR_MESSAGE } from "../lib/referral-roadmap";
import { appendStaffNote, shouldRequireClosedReason, welfareStatusUpdateWhere } from "../lib/student-development-welfare-note";
import { latestAdvisorAssignmentOrder } from "../lib/student-care";
import { listCrisisSignals } from "../lib/student-chat/notify-advisors-of-wellness";
import { formatStudentIdForResponse, inferStudyYear } from "../lib/user-format";

const STUDENT_DEVELOPMENT_STUDENT_MAX_RESULTS = 2500;

const createReminderSchema = z
  .object({
    message: z.string().trim().min(1).max(4000),
    studentUserIds: z.array(z.string().trim().min(1)).max(STUDENT_DEVELOPMENT_STUDENT_MAX_RESULTS).optional(),
    /** เตือนเฉพาะคนที่ค้างแบบของรอบนี้ ไม่ระบุ = ค้างแบบใดแบบหนึ่ง */
    waveId: z.string().trim().min(1).max(120).optional(),
    sendInApp: z.boolean().optional().default(true),
    sendEmail: z.boolean().optional().default(false),
  })
  .strict();

const referralParamSchema = z
  .object({
    referralId: z.string().trim().min(1),
  })
  .strict();

const updateReferralStatusSchema = z
  .object({
    status: z.nativeEnum(ReferralStatus),
    staffNote: z.string().trim().max(4000).optional(),
    closedReason: z.string().trim().max(2000).optional(),
    advisorMessage: z.string().trim().max(1000).optional(),
  })
  .strict();

const claimReferralSchema = updateReferralStatusSchema.pick({ staffNote: true });

const STUDENT_DEVELOPMENT_REMINDER_LOG_MAX_RESULTS = 5000;
const STUDENT_DEVELOPMENT_CASE_MAX_RESULTS = 500;

const mapPendingStatus = (reminderAt: Date | null): string =>
  reminderAt ? "แจ้งเตือนแล้ว รอทำแบบประเมิน" : "ยังไม่พบผลประเมิน";

/** เงื่อนไขนิสิตของหน้าหลัก ทุกตัวเลขใช้รอบที่เปิดรับคำตอบอยู่ ณ เวลาเดียวกัน */
const screeningStudentWhere = (now: Date) => {
  // รอบรายบุคคลเตือนนักศึกษาเอง จึงไม่ปนกับความคืบหน้าของรอบทั้งกลุ่ม
  const wave = { ...acceptingWaveWhere(now), kind: SurveyWaveKind.ROUND };
  const student = { role: Role.STUDENT, isActive: true } satisfies Prisma.UserWhereInput;
  const unfinished = { completedAt: null, wave } satisfies Prisma.SurveyAssignmentWhereInput;
  return {
    wave,
    active: student,
    unfinished,
    assigned: { ...student, surveyAssignments: { some: { wave } } },
    pending: { ...student, surveyAssignments: { some: unfinished } },
  };
};

const pendingStudentSelect = (unfinished: Prisma.SurveyAssignmentWhereInput) => ({
  id: true,
  studentId: true,
  studyYear: true,
  section: true,
  name: true,
  email: true,
  createdAt: true,
  surveyAssignments: {
    where: unfinished,
    orderBy: { wave: { opensAt: "asc" as const } },
    select: { waveId: true },
  },
  surveyResponses: {
    orderBy: { submittedAt: "desc" as const },
    take: 1,
    select: {
      riskLevel: true,
    },
  },
  studentAssessments: {
    orderBy: [{ assessedAt: "desc" as const }, { createdAt: "desc" as const }],
    take: 1,
    select: {
      riskLevel: true,
    },
  },
  studentAssignments: {
    where: {
      isActive: true,
    },
    orderBy: latestAdvisorAssignmentOrder,
    take: 1,
    select: {
      advisor: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  },
}) satisfies Prisma.UserSelect;

/** โหลดแดชบอร์ดพัฒนานิสิตพร้อมข้อมูลคัดกรองและเคสประสานการดูแล */
export const getStudentDevelopmentDashboard = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    const where = screeningStudentWhere(new Date());
    const [activeStudents, assignedCount, pendingCount, pendingRows, screening, referrals, openWaves, roundCounts, openAlerts, crisisSignals] =
      await Promise.all([
        prisma.user.count({ where: where.active }),
        prisma.user.count({ where: where.assigned }),
        prisma.user.count({ where: where.pending }),
        prisma.user.findMany({
          where: where.pending,
          select: pendingStudentSelect(where.unfinished),
          orderBy: [{ studyYear: "asc" }, { studentId: "asc" }, { createdAt: "asc" }],
          take: STUDENT_DEVELOPMENT_STUDENT_MAX_RESULTS,
        }),
        // ใช้ตัวนับเดียวกับผู้บริหารและแอดมิน ตัวเลขกลุ่มเสี่ยงจึงตรงกันทุกหน้า
        loadStudentScreeningProfiles(),
        prisma.caseReferral.findMany({
          where: {
            target: ReferralTarget.STUDENT_DEVELOPMENT,
          },
          select: {
            id: true,
            reason: true,
            sourceType: true,
            isUrgent: true,
            status: true,
            createdAt: true,
            updatedAt: true,
            acceptedByUserId: true,
            staffNote: true,
            closedReason: true,
            careLevel: true,
            followUpDays: true,
            followUpDueAt: true,
            acceptedBy: {
              select: { name: true },
            },
            advisor: {
              select: {
                name: true,
              },
            },
            student: {
              select: {
                id: true,
                studentId: true,
                studyYear: true,
                section: true,
                email: true,
                phone: true,
                guardianPhone: true,
                name: true,
                studentAssessments: {
                  orderBy: [{ assessedAt: "desc" }, { createdAt: "desc" }],
                  take: 1,
                  select: {
                    riskLevel: true,
                    totalScore: true,
                    instrument: true,
                    assessedAt: true,
                  },
                },
              },
            },
          },
          // เรียงตามสถานะก่อน เมื่อเกินเพดานจึงตัดเฉพาะเคสที่ปิดนานแล้ว เคสที่รออยู่ไม่ตกหล่น
          orderBy: [{ status: "asc" }, { updatedAt: "desc" }, { createdAt: "desc" }],
          take: STUDENT_DEVELOPMENT_CASE_MAX_RESULTS,
        }),
        prisma.surveyWave.findMany({
          where: where.wave,
          select: { id: true, label: true, survey: { select: { title: true } } },
          orderBy: { opensAt: "asc" },
        }),
        prisma.surveyAssignment.groupBy({
          by: ["waveId"],
          where: { wave: where.wave, student: where.active },
          _count: { _all: true, completedAt: true },
        }),
        prisma.alert.findMany({
          where: {
            recipientUserId: userId,
            status: AlertStatus.OPEN,
            type: AlertType.REFERRAL_RECEIVED,
          },
          orderBy: { createdAt: "desc" },
          take: 20,
          select: {
            id: true,
            title: true,
            priority: true,
            createdAt: true,
            studentId: true,
            type: true,
            sourceType: true,
            sourceId: true,
          },
        }),
        listCrisisSignals(userId),
      ]);

    const portalAlerts = await filterReferralAlertsForPortalTarget(
      openAlerts,
      ReferralTarget.STUDENT_DEVELOPMENT
    );

    // ชื่อนักศึกษาของเคสส่งต่อใหม่ ดึงครั้งเดียวด้วย id ทั้งชุด (ไม่ N+1)
    const alertStudentIds = [...new Set(portalAlerts.map((alert) => alert.studentId).filter((id): id is string => Boolean(id)))];
    const alertStudentNames = new Map(
      alertStudentIds.length
        ? (
            await prisma.user.findMany({ where: { id: { in: alertStudentIds } }, select: { id: true, name: true } })
          ).map((student) => [student.id, student.name] as const)
        : []
    );

    const pendingStudentIds = pendingRows
      .filter(isStudentDevelopmentPendingAssessment)
      .map((student) => student.id);

    const latestReminderLogs = pendingStudentIds.length
      ? await prisma.alert.findMany({
          where: {
            recipientUserId: {
              in: pendingStudentIds,
            },
            sourceType: "StudentDevelopmentReminder",
          },
          select: {
            recipientUserId: true,
            createdAt: true,
          },
          orderBy: {
            createdAt: "desc",
          },
          take: Math.min(pendingStudentIds.length * 3, STUDENT_DEVELOPMENT_REMINDER_LOG_MAX_RESULTS),
        })
      : [];

    const latestReminderByStudentId = new Map<string, Date>();
    latestReminderLogs.forEach((alert) => {
      if (!latestReminderByStudentId.has(alert.recipientUserId)) {
        latestReminderByStudentId.set(alert.recipientUserId, alert.createdAt);
      }
    });

    const riskCounts = countProfileRiskLevels(screening.profiles);
    const normalRiskCount = riskCounts.NORMAL;
    const mediumRiskCount = riskCounts.MEDIUM;
    const highRiskCount = riskCounts.HIGH;

    const pendingStudents = pendingRows
      .filter(isStudentDevelopmentPendingAssessment)
      .map((student) => {
        const latestReminderAt = latestReminderByStudentId.get(student.id) ?? null;
        const advisor = student.studentAssignments[0]?.advisor ?? null;

        return {
          id: student.id,
          studentCode: formatStudentIdForResponse(student.studentId),
          name: student.name,
          year: inferStudyYear(student.studentId, student.studyYear),
          section: student.section || "-",
          advisorName: advisor?.name ?? null,
          pendingWaveIds: student.surveyAssignments.map(({ waveId }) => waveId),
          latestReminderAt,
          status: mapPendingStatus(latestReminderAt),
        };
      });

    const riskInsights = [
      {
        id: "normal",
        title: "กลุ่มปกติ",
        tone: "normal",
        count: normalRiskCount,
        description: "",
      },
      {
        id: "medium",
        title: "กลุ่มเสี่ยงปานกลาง",
        tone: "attention",
        count: mediumRiskCount,
        description: "",
      },
      {
        id: "high",
        title: "กลุ่มเสี่ยงสูง",
        tone: "critical",
        count: highRiskCount,
        description: "",
      },
    ];

    // เคสที่ไม่ใช่ของตนเห็นเฉพาะข้อมูลขั้นต่ำ รายละเอียดอ่อนไหวเฉพาะผู้รับประสาน
    const holders = holdersByStudent(referrals, userId);
    const supportCases = referrals
      .map((referral) => ({
        ...serializeWelfareCaseForActor(referral, userId),
        holder: referral.status === ReferralStatus.PENDING ? holders.get(referral.student.id) ?? null : null,
      }))
      .sort(compareWelfareCases);

    // บันทึก audit เมื่อส่งรายละเอียดอ่อนไหวของเคสที่ตนเป็นเจ้าของ ก่อนตอบ (เขียนไม่ได้ = 500 ไม่ส่งข้อมูล)
    await auditWelfareDetailRead({
      actorUserId: userId,
      cases: supportCases,
      ipAddress: getRequestIpAddress(req),
    });

    const progress = summarizeScreeningProgress({
      activeStudents, assigned: assignedCount, pending: pendingCount, hasOpenWave: openWaves.length > 0,
    });

    res.status(200).json({
      screeningStats: {
        ...progress,
        normalRiskCount,
        mediumRiskCount,
        highRiskCount,
        unscreenedRiskCount: riskCounts.unscreened,
      },
      screeningMeta: {
        hasOpenSurveyWave: openWaves.length > 0,
        openWaves: summarizeOpenRounds(activeStudents, openWaves, roundCounts),
      },
      pendingStudents,
      riskInsights,
      supportCases,
      crisisSignals,
      alerts: portalAlerts.map((alert) => ({
        id: alert.id,
        title: alert.title,
        message: WELFARE_REFERRAL_LABEL,
        priority: alert.priority,
        createdAt: alert.createdAt,
        studentId: alert.studentId,
        studentName: alert.studentId ? alertStudentNames.get(alert.studentId) ?? null : null,
      })),
    });
  } catch (error) {
    logger.error("Get student development dashboard error:", error);
    res.status(500).json({ message: "Failed to fetch student development dashboard" });
  }
};

/** อัปเดตสถานะ referral พัฒนานิสิตตามลำดับคิว และแจ้งอาจารย์ที่ส่งต่อ */
export const updateStudentDevelopmentReferralStatus = async (
  req: Request,
  res: Response
): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsedParams = referralParamSchema.safeParse(req.params);
  const parsedBody = updateReferralStatusSchema.safeParse(req.body);
  if (!parsedParams.success || !parsedBody.success) {
    res.status(400).json({ message: "Invalid payload" });
    return;
  }

  try {
    const existingReferral = await prisma.caseReferral.findFirst({
      where: {
        id: parsedParams.data.referralId,
        target: ReferralTarget.STUDENT_DEVELOPMENT,
      },
      select: {
        id: true,
        status: true,
        acceptedByUserId: true,
        staffNote: true,
        sourceType: true,
        student: {
          select: {
            id: true,
            name: true,
            email: true,
            studentId: true,
          },
        },
        advisor: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    if (!existingReferral) {
      res.status(404).json({ message: "Referral not found" });
      return;
    }

    const nextStatus = parsedBody.data.status;
    if (!canTransitionMentalHealthReferralStatus(existingReferral.status, nextStatus)) {
      res.status(400).json({
        message: mentalHealthReferralTransitionError(existingReferral.status, nextStatus),
      });
      return;
    }

    if (
      existingReferral.status === ReferralStatus.ACCEPTED &&
      nextStatus === ReferralStatus.CLOSED &&
      !canMutateAcceptedReferral(existingReferral.acceptedByUserId, userId)
    ) {
      res.status(403).json({ message: mentalHealthOwnershipDeniedMessage() });
      return;
    }

    const staffNote = parsedBody.data.staffNote?.trim() || undefined;
    const closedReason =
      nextStatus === ReferralStatus.CLOSED
        ? parsedBody.data.closedReason?.trim() || undefined
        : undefined;

    const advisorMessage = parsedBody.data.advisorMessage;

    if (shouldRequireClosedReason(nextStatus, closedReason)) {
      res.status(400).json({ message: "กรุณาระบุเหตุผลสั้น ๆ เมื่อปิดเคส" });
      return;
    }

    const claimed = await prisma.$transaction(async (tx) => {
      if (nextStatus === ReferralStatus.ACCEPTED) {
        const studentId = existingReferral.student.id;
        // ล็อกบัญชีนักศึกษา กันสองคนรับคนละเรื่องของคนเดียวกันพร้อมกัน
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${studentId} FOR UPDATE`;
        const held = await tx.caseReferral.findFirst({
          where: { ...heldByOtherWhere(studentId, userId), id: { not: existingReferral.id } },
          select: { id: true },
        });
        if (held) return null;
      }
      return tx.caseReferral.updateMany({
        where: welfareStatusUpdateWhere(existingReferral.id, existingReferral.status, userId),
        data: {
          status: nextStatus,
          ...(nextStatus === ReferralStatus.ACCEPTED ? { acceptedByUserId: userId } : {}),
          ...(staffNote !== undefined ? { staffNote: appendStaffNote(existingReferral.staffNote, staffNote) } : {}),
          ...(closedReason !== undefined ? { closedReason, advisorMessage: advisorMessage || null } : {}),
        },
      });
    });

    if (!claimed) {
      res.status(409).json({ message: HELD_BY_OTHER_MESSAGE });
      return;
    }

    if (claimed.count === 0) {
      const latest = await prisma.caseReferral.findUnique({
        where: { id: existingReferral.id },
        select: { status: true },
      });
      if (latest?.status === ReferralStatus.ACCEPTED && nextStatus === ReferralStatus.ACCEPTED) {
        res.status(409).json({ message: "เคสนี้มีผู้รับเคสแล้ว กรุณารีเฟรชรายการ" });
        return;
      }
      if (latest?.status === ReferralStatus.CLOSED) {
        res.status(409).json({ message: "เคสนี้ถูกปิดไปแล้ว กรุณารีเฟรชรายการ" });
        return;
      }
      res.status(409).json({ message: "สถานะเคสเปลี่ยนไปแล้ว กรุณารีเฟรชแล้วลองใหม่" });
      return;
    }

    const referral = await prisma.caseReferral.findUniqueOrThrow({
      where: { id: existingReferral.id },
      select: {
        id: true,
        status: true,
        acceptedByUserId: true,
        updatedAt: true,
      },
    });

    const studentLabel =
      formatStudentIdForResponse(existingReferral.student.studentId) || existingReferral.student.name;
    const statusLabel =
      nextStatus === ReferralStatus.ACCEPTED
        ? "งานพัฒนานักศึกษารับเรื่องที่ส่งต่อแล้ว"
        : existingReferral.status === ReferralStatus.PENDING
          ? "งานพัฒนานักศึกษาไม่รับเรื่องที่ส่งต่อ"
          : "งานพัฒนานักศึกษาปิดเรื่องที่ส่งต่อแล้ว";

    const nextStep = nextStatus !== ReferralStatus.CLOSED ? null
      : advisorMessage || (existingReferral.status === ReferralStatus.ACCEPTED ? DEFAULT_ADVISOR_MESSAGE : null);

    if (existingReferral.advisor && existingReferral.advisor.id !== userId) await notifyUser({
      recipientUserId: existingReferral.advisor.id,
      recipientEmail: existingReferral.advisor.email,
      channels: { inApp: true, email: Boolean(existingReferral.advisor.email) },
      alert: {
        actorUserId: userId,
        studentId: existingReferral.student.id,
        type: AlertType.ADVISOR_FOLLOW_UP,
        priority: AlertPriority.MEDIUM,
        title: statusLabel,
        message: `${existingReferral.student.name} (${studentLabel})${nextStep ? ` · ${nextStep.slice(0, 180)}` : ""}`,
        sourceType: "CaseReferral",
        sourceId: referral.id,
      },
      email: {
        subject: `NuCare: ${statusLabel}`,
        text: `เรียน ${existingReferral.advisor.name}\n\n${statusLabel}\nนักศึกษา: ${existingReferral.student.name} (${studentLabel})\n\nเข้าสู่ระบบเพื่อติดตาม`,
      },
    });

    await closeReferralReceivedAlerts(referral.id);

    if (existingReferral.sourceType === STUDENT_DEVELOPMENT_REQUEST_SOURCE) await notifyStudent(existingReferral.student, {
      actorUserId: userId, sourceType: "CaseReferral", sourceId: referral.id,
      ...(nextStatus === ReferralStatus.ACCEPTED
        ? { title: "งานพัฒนานักศึกษารับเรื่องแล้ว", message: "เจ้าหน้าที่จะติดต่อคุณทางโทรศัพท์หรืออีเมล" }
        : { title: "คำขอถึงงานพัฒนานักศึกษาจบแล้ว", message: "หากยังต้องการความช่วยเหลือ ส่งคำขอใหม่ได้ทันที" }),
    });

    await writeAuditLog({
      actorUserId: userId,
      action: "student-development.referral.update-status",
      entityType: "CaseReferral",
      entityId: referral.id,
      description: formatAuditMetadata({ status: nextStatus }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      message:
        nextStatus === ReferralStatus.ACCEPTED
          ? "รับเคสสำเร็จ"
          : nextStatus === ReferralStatus.CLOSED
            ? "ปิดเคสสำเร็จ"
            : "อัปเดตสถานะสำเร็จ",
      referral,
    });
  } catch (error) {
    logger.error("Update student development referral status error:", error);
    res.status(500).json({ message: "อัปเดตสถานะไม่สำเร็จ กรุณาลองใหม่" });
  }
};

/** รับช่วงเคสประสานการดูแลของเพื่อนร่วมทีมและอัปเดตผู้รับผิดชอบ */
export const claimStudentDevelopmentReferral = async (
  req: Request,
  res: Response
): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsedParams = referralParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    res.status(400).json({ message: "Invalid referral id" });
    return;
  }
  const parsedBody = claimReferralSchema.safeParse(req.body ?? {});
  if (!parsedBody.success) {
    res.status(400).json({ message: "Invalid payload" });
    return;
  }
  const { staffNote } = parsedBody.data;

  try {
    const existingReferral = await prisma.caseReferral.findFirst({
      where: {
        id: parsedParams.data.referralId,
        target: ReferralTarget.STUDENT_DEVELOPMENT,
      },
      select: {
        id: true,
        status: true,
        acceptedByUserId: true,
        staffNote: true,
        student: {
          select: {
            id: true,
            name: true,
            studentId: true,
          },
        },
        advisor: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        acceptedBy: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    if (!existingReferral) {
      res.status(404).json({ message: "Referral not found" });
      return;
    }

    const decision = decideWelfareClaim(
      existingReferral.status,
      existingReferral.acceptedByUserId,
      userId
    );
    if (!decision.ok) {
      res.status(400).json({ message: decision.message });
      return;
    }

    if (decision.alreadyOwner) {
      res.status(200).json({
        message: "คุณเป็นผู้ประสานเคสนี้อยู่แล้ว",
        referral: {
          id: existingReferral.id,
          status: existingReferral.status,
          acceptedByUserId: existingReferral.acceptedByUserId,
        },
      });
      return;
    }

    const previousOwner = existingReferral.acceptedBy;

    const updated = await prisma.$transaction(async (tx) => {
      const studentId = existingReferral.student.id;
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${studentId} FOR UPDATE`;
      const owned = {
        target: ReferralTarget.STUDENT_DEVELOPMENT,
        status: ReferralStatus.ACCEPTED,
        acceptedByUserId: existingReferral.acceptedByUserId,
      };
      const claimed = await tx.caseReferral.updateMany({
        where: { ...owned, id: existingReferral.id },
        data: {
          acceptedByUserId: userId,
          ...(staffNote ? { staffNote: appendStaffNote(existingReferral.staffNote, staffNote) } : {}),
        },
      });
      // เรื่องอื่นของนักศึกษาคนเดียวกันย้ายตามผู้รับช่วง ไม่ให้สองคนดูแลซ้อนกัน
      if (claimed.count) await tx.caseReferral.updateMany({ where: { ...owned, studentId }, data: { acceptedByUserId: userId } });
      return claimed;
    });

    if (updated.count === 0) {
      res.status(409).json({ message: "สถานะเคสเปลี่ยนไปแล้ว กรุณารีเฟรชแล้วลองใหม่" });
      return;
    }

    const referral = await prisma.caseReferral.findUniqueOrThrow({
      where: { id: existingReferral.id },
      select: {
        id: true,
        status: true,
        acceptedByUserId: true,
        updatedAt: true,
      },
    });

    const studentLabel =
      formatStudentIdForResponse(existingReferral.student.studentId) || existingReferral.student.name;

    if (previousOwner?.id && previousOwner.id !== userId) {
      await notifyUser({
        recipientUserId: previousOwner.id,
        recipientEmail: previousOwner.email,
        channels: { inApp: true, email: Boolean(previousOwner.email) },
        alert: {
          actorUserId: userId,
          studentId: existingReferral.student.id,
          type: AlertType.ADVISOR_FOLLOW_UP,
          priority: AlertPriority.MEDIUM,
          title: "มีผู้รับช่วงประสานการดูแล",
          message: `${existingReferral.student.name} (${studentLabel}) · เพื่อนในทีมรับช่วงประสานต่อ`,
          sourceType: "CaseReferral",
          sourceId: referral.id,
        },
        email: {
          subject: "NuCare: มีผู้รับช่วงประสานการดูแล",
          text: `เรียน ${previousOwner.name}\n\nเคสของ ${existingReferral.student.name} (${studentLabel}) ถูกเพื่อนร่วมทีมรับช่วงประสานต่อแล้ว\n`,
        },
      });
    }

    await writeAuditLog({
      actorUserId: userId,
      action: "student-development.referral.claim",
      entityType: "CaseReferral",
      entityId: referral.id,
      description: formatAuditMetadata({
        previousAcceptedByUserId: existingReferral.acceptedByUserId,
      }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      message: "รับช่วงเคสสำเร็จ",
      referral,
    });
  } catch (error) {
    logger.error("Claim student development referral error:", error);
    res.status(500).json({ message: "รับช่วงเคสไม่สำเร็จ กรุณาลองใหม่" });
  }
};

/** ส่งแจ้งเตือนให้นิสิตในกลุ่มค้างประเมิน (ตรงกับแดชบอร์ด) */
export const createStudentDevelopmentReminder = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = createReminderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid payload", errors: parsed.error.flatten() });
    return;
  }

  try {
    const requestedIds = parsed.data.studentUserIds?.length
      ? Array.from(new Set(parsed.data.studentUserIds))
      : null;

    const candidates = await prisma.user.findMany({
      where: {
        ...(requestedIds ? { id: { in: requestedIds } } : {}),
        role: Role.STUDENT,
        isActive: true,
      },
      select: pendingStudentSelect({ ...screeningStudentWhere(new Date()).unfinished, waveId: parsed.data.waveId }),
      take: STUDENT_DEVELOPMENT_STUDENT_MAX_RESULTS,
    });

    const pendingCandidates = candidates.filter(isStudentDevelopmentPendingAssessment);
    if (requestedIds) {
      const pendingIdSet = new Set(pendingCandidates.map((student) => student.id));
      const rejected = requestedIds.filter((id) => !pendingIdSet.has(id));
      // บางคนอาจทำเสร็จหลังเปิดหน้ารายชื่อ ให้ข้ามไปโดยไม่ทำให้คนอื่นไม่ได้รับ
      if (rejected.length === requestedIds.length) {
        res.status(400).json({
          message: "ส่งได้เฉพาะนักศึกษาที่ค้างประเมินตามแดชบอร์ด",
          rejectedCount: rejected.length,
        });
        return;
      }
    }

    const recipients = pendingCandidates.map((student) => ({
      userId: student.id,
      studentId: student.id,
      email: student.email,
    }));

    if (recipients.length === 0) {
      res.status(404).json({ message: "ไม่พบนักศึกษาที่ค้างประเมิน" });
      return;
    }

    const sendInApp = parsed.data.sendInApp !== false;
    const sendEmail = parsed.data.sendEmail === true;
    if (!sendInApp && !sendEmail) {
      res.status(400).json({ message: "เลือกอย่างน้อยหนึ่งช่องทางแจ้งเตือน" });
      return;
    }

    const subject = "โปรดทำแบบประเมินในระบบ NuCare";
    const clientOrigin = getPrimaryClientOrigin();
    const safeMessage = escapeHtmlForEmail(parsed.data.message);
    const delivery = await notifyManyUsers({
      recipients,
      channels: { inApp: sendInApp, email: sendEmail },
      alert: {
        actorUserId: userId,
        type: AlertType.ADVISOR_FOLLOW_UP,
        priority: AlertPriority.MEDIUM,
        title: subject,
        message: parsed.data.message,
        sourceType: "StudentDevelopmentReminder",
      },
      email: {
        subject,
        text: `${parsed.data.message}\n\nเข้าสู่ระบบ: ${clientOrigin}`,
        html: `<p>${safeMessage.replace(/\n/g, "<br/>")}</p><p><a href="${escapeHtmlForEmail(clientOrigin)}">เข้าสู่ระบบ NuCare</a></p>`,
      },
    });
    const sentCount = Math.max(delivery.alertCount, delivery.emailSent);

    await writeAuditLog({
      actorUserId: userId,
      action: "student-development.reminder.create",
      entityType: "Alert",
      description: formatAuditMetadata({
        recipientCount: recipients.length,
        inApp: sendInApp,
        inAppSentCount: delivery.alertCount,
        emailSentCount: delivery.emailSent,
        emailUnsentCount: delivery.emailSkipped,
      }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(201).json({
      message: sentCount > 0 ? "ดำเนินการแจ้งเตือนแล้ว" : "ไม่มีรายการที่ส่งได้",
      sentCount,
      inAppSentCount: delivery.alertCount,
      emailSentCount: delivery.emailSent,
      emailUnsentCount: delivery.emailSkipped,
      channels: { inApp: sendInApp, email: sendEmail },
    });
  } catch (error) {
    logger.error("Create student development reminder error:", error);
    res.status(500).json({ message: "Failed to create reminders" });
  }
};
