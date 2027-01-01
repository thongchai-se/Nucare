import {
  AlertPriority,
  AlertStatus,
  AlertType,
  CareActivityType,
  CareProgress,
  EmergencyCaseStatus,
  MentalHealthAppointmentStatus,
  Prisma,
  ReferralStatus,
  ReferralTarget,
  Role,
} from "@prisma/client";
import { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { emailCareHandover, handoverNames } from "../lib/care-handover";
import { ensureAppointmentDayCurrent } from "../lib/appointment-lifecycle";
import {
  emergencyCaseStatusLabel,
  emergencyCaseTransitionError,
} from "../lib/emergency-case-status";
import { canUpdateMentalHealthAppointmentStatus } from "../lib/mental-health-appointment-status";
import { studentHasOverlappingAppointment } from "../lib/consultation-schedule-conflict";
import {
  buildScheduledAt,
  cancelOpenAppointments,
  serializeMentalHealthAppointment,
} from "../lib/mental-health-appointments";
import {
  mapMentalHealthScheduleOffer,
  parseFutureMentalHealthSchedule,
  pickLatestPendingMentalHealthOffer,
} from "../lib/mental-health-schedule-offers";
import {
  everySpecialistDeclined,
  mergeDeclinedUserIds,
  returnDeclinedReferralToQueue,
} from "../lib/mental-health-referral-decline";
import {
  canTransitionMentalHealthReferralStatus,
  mentalHealthReferralTransitionError,
} from "../lib/mental-health-referral-status";
import { COUNSELING_TEAM_SOURCE, listHospitalFollowUps, listTeamCases } from "../lib/case-takeover";
import { mentalHealthReferralQueueScope, scopeMentalHealthDashboardCareSessions } from "../lib/mental-health-access";
import {
  canUpdateEmergencyCase,
  decideEmergencyCaseAccess,
  serializeEmergencyCaseForStaff,
  updateOwnedEmergencyCase,
} from "../lib/mental-health-emergency-ownership";
import {
  canMutateAcceptedReferral,
  mentalHealthOwnershipDeniedMessage,
} from "../lib/mental-health-ownership";
import {
  getMentalHealthStudentHistory,
  getMentalHealthStudentHistoryByReferral,
} from "../lib/mental-health-student-history";
import { STUDENT_COUNSELING_SOURCE } from "../lib/student-counseling-request";
import { openSpecialistRequest, specialistRoleWhere } from "../lib/specialist-request-escalation";
import { OVERDUE_WORK_SOURCE } from "../lib/overdue-work";
import { recordVisitFollowUp, visitFollowUpSchema } from "../lib/case-follow-up";
import { closeReferralReceivedAlerts } from "../lib/close-referral-alerts";
import { DEFAULT_ADVISOR_MESSAGE } from "../lib/referral-roadmap";
import { shouldRequireClosedReason } from "../lib/student-development-welfare-note";
import { listCrisisSignals } from "../lib/student-chat/notify-advisors-of-wellness";
import { listUrgentScreenings, urgentScreeningWhere } from "../lib/urgent-screening";
import { filterReferralAlertsForPortalTarget } from "../lib/referral-alert-portal-filter";
import { notifyUser } from "../lib/notify-user";
import { allCareAdvisors } from "../lib/student-care";
import { notifyStudent } from "../lib/student-notification";
import { prisma } from "../lib/prisma";
import { getAcceptedReferralOwners } from "../lib/referral-ownership";
import { hasAssignedRole } from "../lib/roles";
import { getLatestSurveyResultsForStudents } from "../lib/survey-results";
import { formatStudentIdForResponse, inferStudyYear, normalizeRiskLevel } from "../lib/user-format";
import { CONSULTATION_NOTICE_SOURCE } from "../lib/consultation-reminder";
import { logger } from "../lib/logger";

const referralParamSchema = z.object({
  referralId: z.string().trim().min(1),
});

const studentParamSchema = z.object({
  studentUserId: z.string().trim().min(1),
});

export const updateReferralStatusSchema = z
  .object({
    status: z.nativeEnum(ReferralStatus),
    closedReason: z.string().trim().max(2000).optional(),
    /** ฝากถึงอาจารย์ผู้ส่งต่อ แยกจากเหตุผลซึ่งเห็นเฉพาะทีมสุขภาพจิต */
    advisorMessage: z.string().trim().max(1000).optional(),
  })
  .strict();

/** เคสถูกปิดหรือเปลี่ยนผู้ดูแลระหว่างบันทึก */
class CaseChangedError extends Error {}

const createSpecializedCareRecordSchema = z
  .object({
    studentId: z.string().trim().min(1),
    referralId: z.string().trim().min(1),
    sessionDate: z.string().trim().min(1),
    activityType: z.nativeEnum(CareActivityType).optional(),
    progress: z.nativeEnum(CareProgress).optional(),
    summary: z.string().trim().min(1).max(4000),
    interventionPlan: z.string().trim().min(1).max(4000),
    confidentialNotes: z.string().trim().max(4000).optional(),
    followUp: visitFollowUpSchema,
  })
  .strict();

const createAppointmentSchema = z
  .object({
    studentId: z.string().trim().min(1),
    referralId: z.string().trim().min(1),
    date: z.string().trim().min(1),
    time: z.string().trim().min(1),
    location: z.string().trim().min(1).max(2048),
    note: z.string().trim().max(1200).optional(),
  })
  .strict();

/** เลื่อนนัดเปลี่ยนได้เฉพาะเวลา สถานที่ และข้อความถึงนักศึกษา */
export const rescheduleAppointmentSchema = createAppointmentSchema.omit({ studentId: true, referralId: true });

const appointmentParamSchema = z.object({
  appointmentId: z.string().trim().min(1),
});

export const updateAppointmentStatusSchema = z
  .object({
    status: z.enum([
      MentalHealthAppointmentStatus.CANCELLED,
      MentalHealthAppointmentStatus.COMPLETED,
      MentalHealthAppointmentStatus.NO_SHOW,
    ]),
  })
  .strict();

const emergencyCaseParamSchema = z
  .object({
    caseId: z.string().trim().min(1),
  })
  .strict();

const updateEmergencyCaseStatusSchema = z
  .object({
    status: z.nativeEnum(EmergencyCaseStatus),
  })
  .strict();

const MENTAL_HEALTH_DASHBOARD_FEED_MAX_RESULTS = 50;
const MENTAL_HEALTH_APPOINTMENT_FEED_MAX_RESULTS = 100;

export const getMentalHealthDashboard = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.MENTAL_HEALTH)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    await ensureAppointmentDayCurrent();
    const referralInclude = {
      student: {
        select: {
          id: true,
          studentId: true,
          studyYear: true,
          name: true,
          studentAssignments: allCareAdvisors,
          studentAssessments: {
            orderBy: { assessedAt: "desc" as const },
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
      advisor: {
        select: {
          id: true,
          name: true,
        },
      },
      acceptedBy: {
        select: {
          id: true,
          name: true,
        },
      },
      specializedCareRecords: {
        orderBy: [{ sessionDate: "desc" as const }, { createdAt: "desc" as const }],
        take: 5,
        select: {
          id: true,
          sessionDate: true,
          createdAt: true,
          summary: true,
          interventionPlan: true,
          mentalHealthUser: {
            select: {
              name: true,
            },
          },
        },
      },
      mentalHealthScheduleOffers: {
        where: {
          status: "PENDING" as const,
        },
        orderBy: {
          createdAt: "desc" as const,
        },
        take: 20,
        select: {
          id: true,
          referralId: true,
          proposedAt: true,
          location: true,
          note: true,
          status: true,
          createdAt: true,
          proposedById: true,
          proposedBy: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
      _count: {
        select: {
          specializedCareRecords: true,
        },
      },
    };

    const [openReferrals, closedReferrals, emergencyCases, rawAlerts, appointments, teamCases, hospitalFollowUps, crisisSignals, urgentScreenings] = await Promise.all([
      // คิว PENDING ที่ยังไม่ปฏิเสธ + เคส ACCEPTED ที่ตนรับเท่านั้น (กันโชว์เคสคนอื่นแล้วประวัติ 403)
      prisma.caseReferral.findMany({
        where: {
          target: ReferralTarget.COUNSELING_CENTER,
          OR: [
            {
              status: ReferralStatus.ACCEPTED,
              acceptedByUserId: userId,
            },
            {
              status: ReferralStatus.PENDING,
              ...mentalHealthReferralQueueScope(userId),
              declines: { none: { userId } },
            },
          ],
        },
        orderBy: [{ isUrgent: "desc" }, { createdAt: "desc" }],
        take: 500,
        include: referralInclude,
      }),
      prisma.caseReferral.findMany({
        where: {
          target: ReferralTarget.COUNSELING_CENTER,
          status: ReferralStatus.CLOSED,
          ...mentalHealthReferralQueueScope(userId),
        },
        orderBy: { updatedAt: "desc" },
        take: MENTAL_HEALTH_DASHBOARD_FEED_MAX_RESULTS,
        include: referralInclude,
      }),
      prisma.emergencyCase.findMany({
        where: {
          // เฉพาะ SOS ที่นิสิตกดเอง — เคส auto จากคัดกรองไม่โผล่ในคิวช่วยเหลือด่วน
          reportedByUserId: { not: null },
          status: { in: [EmergencyCaseStatus.OPEN, EmergencyCaseStatus.IN_PROGRESS] },
          OR: [{ ownerUserId: null }, { ownerUserId: userId }],
        },
        // เรื่องที่ผู้ใช้รับไว้ขึ้นก่อน แล้วตามด้วยเรื่องที่รอนานที่สุด
        orderBy: [{ ownerUserId: { sort: "asc", nulls: "last" } }, { openedAt: "asc" }],
        take: MENTAL_HEALTH_DASHBOARD_FEED_MAX_RESULTS,
        include: {
          student: {
            select: {
              id: true,
              name: true,
              studentId: true,
              studyYear: true,
              phone: true,
              guardianPhone: true,
              email: true,
            },
          },
        },
      }),
      prisma.alert.findMany({
        where: {
          recipientUserId: userId,
          status: AlertStatus.OPEN,
          // ผลที่ต้องติดต่อโดยเร็วอยู่ในรายการต้องช่วยด่วนแล้ว
          NOT: urgentScreeningWhere,
          OR: [
            { type: AlertType.HIGH_RISK_SCREENING },
            { type: AlertType.REFERRAL_RECEIVED },
            { type: AlertType.SOS_OPENED },
            // ความคืบหน้าของเคสที่ดูแล เช่น มีผู้รับช่วง และเรื่องที่แจ้งเพื่อทราบเมื่อนักศึกษาขอนัดฝ่ายอื่น
            { type: AlertType.ADVISOR_FOLLOW_UP, sourceType: { in: ["CaseReferral", CONSULTATION_NOTICE_SOURCE, COUNSELING_TEAM_SOURCE, OVERDUE_WORK_SOURCE, "MentalHealthAppointment"] } },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: MENTAL_HEALTH_DASHBOARD_FEED_MAX_RESULTS,
      }),
      prisma.mentalHealthAppointment.findMany({
        where: {
          mentalHealthUserId: userId,
          OR: [
            { status: { in: [MentalHealthAppointmentStatus.SCHEDULED, MentalHealthAppointmentStatus.AWAITING_OUTCOME] } },
            {
              status: {
                in: [
                  MentalHealthAppointmentStatus.COMPLETED,
                  MentalHealthAppointmentStatus.CANCELLED,
                  MentalHealthAppointmentStatus.NO_SHOW,
                ],
              },
              scheduledAt: {
                gte: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000),
              },
            },
          ],
        },
        orderBy: [{ status: "asc" }, { scheduledAt: "desc" }],
        take: MENTAL_HEALTH_APPOINTMENT_FEED_MAX_RESULTS,
        include: {
          student: {
            select: {
              name: true,
            },
          },
          mentalHealthUser: {
            select: {
              name: true,
            },
          },
        },
      }),
      listTeamCases(userId),
      listHospitalFollowUps(userId),
      listCrisisSignals(userId),
      listUrgentScreenings(userId),
    ]);

    // บัญชีหลายบทบาทอาจได้รับแจ้งเคสสวัสดิการ — แดชบอร์ดทีมปรึกษาโชว์เฉพาะเคสศูนย์
    const alerts = await filterReferralAlertsForPortalTarget(
      rawAlerts,
      ReferralTarget.COUNSELING_CENTER
    );

    const alertStudents = await prisma.user.findMany({
      where: { id: { in: alerts.flatMap(({ studentId }) => studentId ?? []) } }, select: { id: true, name: true },
    });
    const alertStudentName = new Map(alertStudents.map(({ id, name }) => [id, name]));

    const referrals = [...openReferrals, ...closedReferrals];
    const acceptedOwnerByReferralId = await getAcceptedReferralOwners(referrals.map((referral) => referral.id));
    const latestSurveyByStudentId = await getLatestSurveyResultsForStudents(
      referrals.map((referral) => referral.student.id)
    );

    res.status(200).json({
      referrals: referrals.map((referral) => {
        const scopedCareSessions = scopeMentalHealthDashboardCareSessions({
          referralStatus: referral.status,
          acceptedByUserId: referral.acceptedByUserId,
          actorUserId: userId,
          sessions: referral.specializedCareRecords.map((record) => ({
            id: record.id,
            sessionDate: record.sessionDate,
            summary: record.summary,
            interventionPlan: record.interventionPlan,
            providerName: record.mentalHealthUser.name,
            createdAt: record.createdAt,
          })),
        });
        const latestCareRecord = scopedCareSessions[0] ?? null;
        const acceptedOwner = acceptedOwnerByReferralId.get(referral.id) ?? null;
        const latestSurvey = latestSurveyByStudentId.get(referral.student.id);
        const latestAssessment = referral.student.studentAssessments[0] ?? null;
        const latestRisk = latestSurvey?.riskLevel ?? latestAssessment?.riskLevel;
        const scheduleOffers = referral.mentalHealthScheduleOffers.map((offer) =>
          mapMentalHealthScheduleOffer(offer, referral.student.id)
        );
        const isOwnedCase = referral.acceptedByUserId === userId;

        return {
          id: referral.id,
          status: referral.status,
          reason: referral.studentRequestNote ?? referral.reason,
          preferredChannel: referral.studentRequestChannel,
          openedToTeamAt: referral.openedToTeamAt,
          isUrgent: referral.isUrgent,
          createdAt: referral.createdAt,
          updatedAt: referral.updatedAt,
          careLevel: referral.careLevel,
          followUpDays: referral.followUpDays,
          followUpDueAt: referral.followUpDueAt,
          advisorName: referral.advisor?.name ?? "นักศึกษาขอปรึกษาโดยตรง",
          openedBySelf: referral.advisorId === userId,
          /** ผู้ที่จะเห็นข้อความฝากเมื่อปิดเคส */
          handoverTo: handoverNames(userId, [referral.advisor, ...referral.student.studentAssignments.map(({ advisor }) => advisor)]),
          acceptedByUserId: referral.acceptedByUserId ?? null,
          currentOwnerName:
            referral.acceptedBy?.name ?? acceptedOwner?.actorName ?? null,
          currentOwnerAssignedAt: acceptedOwner?.createdAt ?? null,
          careSessionCount: isOwnedCase ? referral._count.specializedCareRecords : 0,
          latestCareSessionAt: latestCareRecord?.sessionDate ?? null,
          latestPendingScheduleOffer:
            isOwnedCase && referral.status === ReferralStatus.ACCEPTED
              ? pickLatestPendingMentalHealthOffer(scheduleOffers)
              : null,
          scheduleOffers:
            isOwnedCase || referral.status === ReferralStatus.PENDING ? scheduleOffers : [],
          recentCareSessions: scopedCareSessions,
          student: {
            id: referral.student.id,
            studentId: formatStudentIdForResponse(referral.student.studentId),
            name: referral.student.name,
            year: inferStudyYear(referral.student.studentId, referral.student.studyYear),
            // ยังไม่เคยคัดกรองต้องไม่แสดงเป็นปกติ
            riskLevel: latestRisk ? normalizeRiskLevel(latestRisk) : "none",
            latestAssessment: latestSurvey
              ? {
                  totalScore: latestSurvey.totalScore,
                  instrument: latestSurvey.instrument,
                  assessedAt: latestSurvey.assessedAt,
                }
              : latestAssessment,
          },
        };
      }),
      emergencyCases: emergencyCases.flatMap((item) => {
        // คิวที่ยังไม่มีผู้รับ = ข้อมูลขั้นต่ำ, เคสที่รับแล้วเห็นเฉพาะเจ้าของ
        const access = decideEmergencyCaseAccess(item.status, item.ownerUserId, userId);
        const view = serializeEmergencyCaseForStaff(item, access, (student) => ({
          id: student.id,
          name: student.name,
          studentId: formatStudentIdForResponse(student.studentId),
          year: inferStudyYear(student.studentId, student.studyYear),
        }));
        return view ? [view] : [];
      }),
      alerts: alerts.map((alert) => ({ ...alert, studentName: alertStudentName.get(alert.studentId ?? "") ?? null })),
      appointments: appointments.map(serializeMentalHealthAppointment),
      teamCases,
      hospitalFollowUps,
      crisisSignals,
      urgentScreenings,
    });
  } catch (error) {
    logger.error("Get mental health dashboard error:", error);
    res.status(500).json({ message: "Failed to fetch mental health dashboard" });
  }
};

/** อัปเดตสถานะเคส SOS: รอรับเรื่อง → กำลังดำเนินการ → ปิดแล้ว */
export const updateEmergencyCaseStatus = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.MENTAL_HEALTH)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsedParams = emergencyCaseParamSchema.safeParse(req.params);
  const parsedBody = updateEmergencyCaseStatusSchema.safeParse(req.body);
  if (!parsedParams.success || !parsedBody.success) {
    res.status(400).json({ message: "Invalid payload" });
    return;
  }

  try {
    const existing = await prisma.emergencyCase.findUnique({
      where: { id: parsedParams.data.caseId },
      select: {
        id: true,
        status: true,
        ownerUserId: true,
        student: {
          select: {
            id: true,
            name: true,
            studentId: true,
            email: true,
          },
        },
      },
    });

    if (!existing) {
      res.status(404).json({ message: "Emergency case not found" });
      return;
    }

    const nextStatus = parsedBody.data.status;

    // ตรวจความเป็นเจ้าของเคสก่อนทุกอย่าง (deny by default) — ไม่เปิดเผยสถานะ/รายละเอียดให้คนอื่น
    const access = decideEmergencyCaseAccess(existing.status, existing.ownerUserId, userId);
    if (access === "denied") {
      res.status(403).json({ message: mentalHealthOwnershipDeniedMessage() });
      return;
    }

    if (!canUpdateEmergencyCase(existing.status, nextStatus, access)) {
      res.status(400).json({
        message: access === "claimable" && existing.status === EmergencyCaseStatus.IN_PROGRESS
          ? "กรุณารับดำเนินการเคสก่อนปิด"
          : emergencyCaseTransitionError(existing.status, nextStatus),
      });
      return;
    }

    const emergencyCase = await prisma.$transaction((tx) => updateOwnedEmergencyCase(tx, {
      id: existing.id,
      status: existing.status,
      nextStatus,
      actorUserId: userId,
      ipAddress: getRequestIpAddress(req),
    }));

    if (!emergencyCase) {
      res.status(409).json({ message: "สถานะหรือผู้รับเคสเปลี่ยนไปแล้ว กรุณารีเฟรชแล้วลองใหม่" });
      return;
    }

    if (nextStatus === EmergencyCaseStatus.RESOLVED) {
      await prisma.alert.updateMany({
        where: {
          sourceType: "EmergencyCase",
          sourceId: existing.id,
          status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] },
        },
        data: { status: AlertStatus.CLOSED, closedAt: new Date() },
      });
    } else if (nextStatus === EmergencyCaseStatus.IN_PROGRESS) {
      await prisma.alert.updateMany({
        where: {
          recipientUserId: userId,
          sourceType: "EmergencyCase",
          sourceId: existing.id,
          status: AlertStatus.OPEN,
        },
        data: {
          status: AlertStatus.ACKNOWLEDGED,
          acknowledgedAt: new Date(),
        },
      });
    }

    const statusLabel = emergencyCaseStatusLabel(nextStatus);

    await notifyStudent(existing.student, {
      actorUserId: userId,
      priority: AlertPriority.HIGH,
      title: `ทีมดูแลอัปเดตคำขอช่วยเหลือด่วน: ${statusLabel}`,
      message: `สถานะคำขอของคุณเป็น「${statusLabel}」 หากฉุกเฉินให้โทร 1323 ได้ทันที`,
      sourceType: "EmergencyCase",
      sourceId: emergencyCase.id,
    });

    res.status(200).json({
      message:
        nextStatus === EmergencyCaseStatus.RESOLVED
          ? "ปิดเคสฉุกเฉินสำเร็จ"
          : nextStatus === EmergencyCaseStatus.IN_PROGRESS
            ? "รับดำเนินการเคสฉุกเฉินแล้ว"
            : "อัปเดตสถานะสำเร็จ",
      emergencyCase,
    });
  } catch (error) {
    logger.error("Update emergency case status error:", error);
    res.status(500).json({ message: "อัปเดตสถานะเคสฉุกเฉินไม่สำเร็จ" });
  }
};

/** ประวัตินิสิตครบสำหรับผู้เชี่ยวชาญ — นัด บันทึกผล บริบทที่ปรึกษา/ประเมิน */
export const getMentalHealthStudentHistoryDetail = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.MENTAL_HEALTH)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsedParams = studentParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    res.status(400).json({ message: "รหัสนักศึกษาไม่ถูกต้อง" });
    return;
  }

  try {
    const result = await getMentalHealthStudentHistory(
      prisma,
      userId,
      parsedParams.data.studentUserId
    );
    if (result === "forbidden") {
      res.status(403).json({ message: "ไม่มีสิทธิ์ดูประวัตินักศึกษานี้" });
      return;
    }
    if (result === "not_found") {
      res.status(404).json({ message: "ไม่พบข้อมูลนักศึกษา" });
      return;
    }

    await writeAuditLog({
      actorUserId: userId,
      action: "mental-health.student-history.view",
      entityType: "User",
      entityId: result.student.id,
      description: formatAuditMetadata({ op: "view_student_history" }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json(result);
  } catch (error) {
    logger.error("Get mental health student history error:", error);
    res.status(500).json({ message: "โหลดประวัติไม่สำเร็จ กรุณาลองใหม่" });
  }
};

/** ประวัติจากรายการส่งต่อ — ใช้ได้แม้ยังไม่กดรับเคส */
export const getMentalHealthReferralHistoryDetail = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.MENTAL_HEALTH)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsedParams = referralParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    res.status(400).json({ message: "รายการส่งต่อไม่ถูกต้อง" });
    return;
  }

  try {
    const result = await getMentalHealthStudentHistoryByReferral(
      prisma,
      userId,
      parsedParams.data.referralId
    );
    if (result === "forbidden") {
      res.status(403).json({ message: "ไม่มีสิทธิ์ดูประวัตินักศึกษานี้" });
      return;
    }
    if (result === "not_found") {
      res.status(404).json({ message: "ไม่พบรายการส่งต่อหรือนักศึกษา" });
      return;
    }

    await writeAuditLog({
      actorUserId: userId,
      action: "mental-health.referral-history.view",
      entityType: "CaseReferral",
      entityId: parsedParams.data.referralId,
      description: formatAuditMetadata({ op: "view_referral_history" }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json(result);
  } catch (error) {
    logger.error("Get mental health referral history error:", error);
    res.status(500).json({ message: "โหลดประวัติไม่สำเร็จ กรุณาลองใหม่" });
  }
};

/** สร้างนัดหมายทีมสุขภาพจิตให้นิสิตที่มี referral ที่รับแล้ว */
export const createMentalHealthAppointment = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.MENTAL_HEALTH)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = createAppointmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid payload" });
    return;
  }

  const scheduledAt = buildScheduledAt(parsed.data.date, parsed.data.time);
  if (!scheduledAt) {
    res.status(400).json({ message: "รูปแบบวันหรือเวลาไม่ถูกต้อง" });
    return;
  }
  if (!parseFutureMentalHealthSchedule(scheduledAt.toISOString())) {
    res.status(400).json({ message: "วันเวลานัดหมายต้องเป็นเวลาปัจจุบันหรืออนาคต" });
    return;
  }

  try {
    await ensureAppointmentDayCurrent();
    const student = await prisma.user.findFirst({
      where: {
        id: parsed.data.studentId,
        role: Role.STUDENT,
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        email: true,
      },
    });

    if (!student) {
      res.status(404).json({ message: "Student not found" });
      return;
    }

    const activeReferral = await prisma.caseReferral.findFirst({
      where: {
        id: parsed.data.referralId,
        studentId: student.id,
        target: ReferralTarget.COUNSELING_CENTER,
        status: ReferralStatus.ACCEPTED,
      },
      select: {
        id: true,
        acceptedByUserId: true,
      },
    });

    if (!activeReferral) {
      res.status(400).json({ message: "Student must have an accepted counseling referral" });
      return;
    }

    if (!canMutateAcceptedReferral(activeReferral.acceptedByUserId, userId)) {
      res.status(403).json({ message: mentalHealthOwnershipDeniedMessage() });
      return;
    }

    const appointment = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(1314210627, hashtext(${userId}))`;
      const claim = await tx.caseReferral.updateMany({
        where: { id: activeReferral.id, studentId: student.id, acceptedByUserId: userId,
          target: ReferralTarget.COUNSELING_CENTER, status: ReferralStatus.ACCEPTED },
        data: { updatedAt: new Date() },
      });
      if (!claim.count || scheduledAt <= new Date()) return null;
      const existing = await tx.mentalHealthAppointment.findFirst({
        where: { status: MentalHealthAppointmentStatus.SCHEDULED, OR: [
          { referralId: activeReferral.id }, { mentalHealthUserId: userId, scheduledAt },
        ] },
        select: { id: true },
      });
      if (existing) return null;
      if (await studentHasOverlappingAppointment(tx, student.id, scheduledAt)) return "student_busy" as const;
      await tx.mentalHealthScheduleOffer.updateMany({
        where: {
          referralId: activeReferral.id,
          status: "PENDING",
        },
        data: {
          status: "SUPERSEDED",
        },
      });

      const created = await tx.mentalHealthAppointment.create({
        data: {
          studentId: student.id,
          mentalHealthUserId: userId,
          referralId: activeReferral.id,
          scheduledAt,
          location: parsed.data.location,
          note: parsed.data.note?.trim() || null,
          status: MentalHealthAppointmentStatus.SCHEDULED,
        },
        include: {
          student: {
            select: {
              name: true,
            },
          },
          mentalHealthUser: {
            select: {
              name: true,
            },
          },
        },
      });
      await writeAuditLog({
        actorUserId: userId,
        action: "mental-health.appointment.create",
        entityType: "MentalHealthAppointment",
        entityId: created.id,
        description: formatAuditMetadata({ op: "create_appointment", studentId: student.id }),
        ipAddress: getRequestIpAddress(req),
      }, tx);
      return created;
    }, { timeout: 15000 });

    if (!appointment) {
      res.status(409).json({ message: "ไม่สามารถนัดได้ในเวลานี้ หากมีนัดอยู่แล้วให้ยกเลิกนัดเดิมก่อน" });
      return;
    }
    if (appointment === "student_busy") {
      res.status(409).json({ message: "นักศึกษามีนัดอื่นในช่วงเวลานี้ กรุณาเลือกเวลาที่ห่างกันอย่างน้อย 1 ชั่วโมง" });
      return;
    }

    const whenLabel = appointment.scheduledAt.toLocaleString("th-TH", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Bangkok",
    });
    const locationLabel = appointment.location?.trim() || "ตามที่นัดหมาย";
    await notifyStudent(student, {
      actorUserId: userId,
      title: "มีการนัดหมายกับทีมสุขภาพจิต",
      message: `วันเวลา ${whenLabel} · สถานที่ ${locationLabel}`,
      sourceType: "MentalHealthAppointment",
      sourceId: appointment.id,
    });

    res.status(201).json({
      message: "สร้างนัดหมายสำเร็จ",
      appointment: serializeMentalHealthAppointment(appointment),
    });
  } catch (error) {
    logger.error("Create mental health appointment error:", error);
    res.status(500).json({ message: "Failed to create appointment" });
  }
};

/** เลื่อนนัดที่ยังไม่ถึงของตนเองโดยไม่ต้องยกเลิกแล้วนัดใหม่ */
export const rescheduleMentalHealthAppointment = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.MENTAL_HEALTH)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const parsedParams = appointmentParamSchema.safeParse(req.params);
  const parsed = rescheduleAppointmentSchema.safeParse(req.body);
  const scheduledAt = parsed.success ? buildScheduledAt(parsed.data.date, parsed.data.time) : null;
  if (!parsedParams.success || !parsed.success || !scheduledAt) {
    res.status(400).json({ message: "กรุณาตรวจสอบวัน เวลา และสถานที่" });
    return;
  }
  if (!parseFutureMentalHealthSchedule(scheduledAt.toISOString())) {
    res.status(400).json({ message: "วันเวลานัดหมายต้องเป็นเวลาปัจจุบันหรืออนาคต" });
    return;
  }

  try {
    await ensureAppointmentDayCurrent();
    const { appointmentId } = parsedParams.data;
    const moved = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(1314210627, hashtext(${userId}))`;
      const current = await tx.mentalHealthAppointment.findFirst({
        where: { id: appointmentId, mentalHealthUserId: userId, status: MentalHealthAppointmentStatus.SCHEDULED },
        select: { studentId: true },
      });
      if (!current) return "changed" as const;
      const ownerBusy = await tx.mentalHealthAppointment.findFirst({
        where: { id: { not: appointmentId }, mentalHealthUserId: userId, scheduledAt, status: MentalHealthAppointmentStatus.SCHEDULED },
        select: { id: true },
      });
      if (ownerBusy) return "owner_busy" as const;
      if (await studentHasOverlappingAppointment(tx, current.studentId, scheduledAt, undefined, appointmentId)) return "student_busy" as const;
      const appointment = await tx.mentalHealthAppointment.update({
        where: { id: appointmentId, status: MentalHealthAppointmentStatus.SCHEDULED },
        data: { scheduledAt, location: parsed.data.location, note: parsed.data.note || null },
        include: { student: { select: { id: true, name: true, email: true } }, mentalHealthUser: { select: { name: true } } },
      });
      await writeAuditLog({
        actorUserId: userId,
        action: "mental-health.appointment.reschedule",
        entityType: "MentalHealthAppointment",
        entityId: appointmentId,
        description: formatAuditMetadata({ op: "reschedule_appointment" }),
        ipAddress: getRequestIpAddress(req),
      }, tx);
      return appointment;
    }, { timeout: 15000 });

    if (typeof moved === "string") {
      res.status(409).json({
        message: moved === "changed" ? "สถานะนัดเปลี่ยนแล้ว กรุณาโหลดข้อมูลล่าสุด"
          : moved === "owner_busy" ? "คุณมีนัดอื่นในเวลานี้ กรุณาเลือกเวลาอื่น"
            : "นักศึกษามีนัดอื่นในช่วงเวลานี้ กรุณาเลือกเวลาที่ห่างกันอย่างน้อย 1 ชั่วโมง",
      });
      return;
    }
    await notifyStudent(moved.student, {
      actorUserId: userId,
      title: "ทีมสุขภาพจิตเลื่อนนัดของคุณ",
      message: `วันเวลาใหม่ ${moved.scheduledAt.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" })} · สถานที่ ${moved.location}`,
      sourceType: "MentalHealthAppointment",
      sourceId: moved.id,
    });
    res.status(200).json({ message: "เลื่อนนัดแล้ว", appointment: serializeMentalHealthAppointment(moved) });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      res.status(409).json({ message: "สถานะนัดเปลี่ยนแล้ว กรุณาโหลดข้อมูลล่าสุด" });
      return;
    }
    logger.error("mental_health.appointment_reschedule_failed");
    res.status(500).json({ message: "เลื่อนนัดไม่สำเร็จ กรุณาลองใหม่" });
  }
};

/** ข้อความถึงนิสิตเมื่อนัดถูกยกเลิกหรือบันทึกว่าไม่มาตามนัด */
const appointmentEndedUpdate = (actorUserId: string, sourceId: string, noShow = false) => ({
  actorUserId,
  sourceType: "MentalHealthAppointment" as const,
  sourceId,
  title: noShow ? "บันทึกว่าไม่ได้มาตามนัดผู้เชี่ยวชาญ" : "นัดหมายกับทีมสุขภาพจิตถูกยกเลิก",
  message: "หากต้องการนัดใหม่ ส่งคำขอได้ในหน้าขอคำปรึกษา",
});

/** ยกเลิกนัดของผู้เชี่ยวชาญที่ยังไม่ได้บันทึกผล */
export const cancelMentalHealthAppointment = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.MENTAL_HEALTH)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsedParams = appointmentParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    res.status(400).json({ message: "Invalid appointment id" });
    return;
  }

  try {
    await ensureAppointmentDayCurrent();
    const existing = await prisma.mentalHealthAppointment.findUnique({
      where: { id: parsedParams.data.appointmentId },
      select: {
        id: true,
        status: true,
        mentalHealthUserId: true,
        student: { select: { id: true, email: true } },
      },
    });

    if (!existing) {
      res.status(404).json({ message: "Appointment not found" });
      return;
    }

    if (existing.mentalHealthUserId !== userId) {
      res.status(403).json({ message: mentalHealthOwnershipDeniedMessage() });
      return;
    }

    if (!canUpdateMentalHealthAppointmentStatus(existing.status, MentalHealthAppointmentStatus.CANCELLED)) {
      res.status(400).json({ message: "นัดนี้บันทึกผลแล้ว" });
      return;
    }

    const appointment = await prisma.mentalHealthAppointment.update({
      where: { id: existing.id, mentalHealthUserId: userId, status: existing.status },
      data: {
        status: MentalHealthAppointmentStatus.CANCELLED,
        cancelledAt: new Date(),
      },
      include: {
        student: {
          select: {
            name: true,
          },
        },
        mentalHealthUser: {
          select: {
            name: true,
          },
        },
      },
    });

    await notifyStudent(existing.student, appointmentEndedUpdate(userId, appointment.id));

    await writeAuditLog({
      actorUserId: userId,
      action: "mental-health.appointment.cancel",
      entityType: "MentalHealthAppointment",
      entityId: appointment.id,
      description: formatAuditMetadata({ op: "cancel_appointment" }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      message: "ยกเลิกนัดหมายสำเร็จ",
      appointment: serializeMentalHealthAppointment(appointment),
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      res.status(409).json({ message: "สถานะนัดเปลี่ยนแล้ว กรุณาโหลดข้อมูลล่าสุด" });
      return;
    }
    logger.error("Cancel mental health appointment error:", error);
    res.status(500).json({ message: "Failed to cancel appointment" });
  }
};

/** ยกเลิกนัดหมายของตนเองที่ยังไม่ถึงทั้งหมด (จำกัดเฉพาะผู้สร้างนัด) */
export const clearScheduledMentalHealthAppointments = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.MENTAL_HEALTH)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    const cancelled = await prisma.mentalHealthAppointment.updateManyAndReturn({
      where: {
        mentalHealthUserId: userId,
        status: MentalHealthAppointmentStatus.SCHEDULED,
        scheduledAt: { gt: new Date() },
      },
      data: {
        status: MentalHealthAppointmentStatus.CANCELLED,
        cancelledAt: new Date(),
      },
      select: { id: true, student: { select: { id: true, email: true } } },
    });
    for (const { id, student } of cancelled) {
      await notifyStudent(student, appointmentEndedUpdate(userId, id));
    }

    await writeAuditLog({
      actorUserId: userId,
      action: "mental-health.appointment.clear-scheduled",
      entityType: "MentalHealthAppointment",
      description: formatAuditMetadata({ op: "cancel_upcoming", count: cancelled.length }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      message: "ยกเลิกนัดหมายที่ยังไม่ถึงแล้ว",
      cancelledCount: cancelled.length,
    });
  } catch (error) {
    logger.error("Clear mental health appointments error:", error);
    res.status(500).json({ message: "Failed to clear appointments" });
  }
};

/** แจ้งอาจารย์ผู้ส่งต่อ คำขอที่นิสิตส่งเองไม่มีผู้รับส่วนนี้ */
async function notifyReferralAdvisor(
  referral: {
    id: string;
    reason: string;
    student: { id: string; name: string; studentId: string | null };
    advisor: { id: string; name: string; email: string | null } | null;
  },
  actorUserId: string,
  statusLabel: string,
  /** เมื่อปิดเคส บอกสิ่งที่อาจารย์ควรทำต่อแทนการทวนเหตุผลที่อาจารย์เขียนเอง */
  nextStep?: string,
): Promise<void> {
  const { advisor, student } = referral;
  if (!advisor || advisor.id === actorUserId) return;
  const studentLabel = formatStudentIdForResponse(student.studentId) || student.name;
  await notifyUser({
    recipientUserId: advisor.id,
    recipientEmail: advisor.email,
    channels: { inApp: true, email: Boolean(advisor.email) },
    alert: {
      actorUserId,
      studentId: student.id,
      type: AlertType.ADVISOR_FOLLOW_UP,
      priority: AlertPriority.MEDIUM,
      title: statusLabel,
      message: `${student.name} (${studentLabel}) · ${(nextStep ?? referral.reason).slice(0, 180)}`,
      sourceType: "CaseReferral",
      sourceId: referral.id,
    },
    email: {
      subject: `NuCare: ${statusLabel}`,
      text: `เรียน ${advisor.name}\n\n${statusLabel}\nนักศึกษา: ${student.name} (${studentLabel})\n${nextStep ? "ดูสิ่งที่ควรทำต่อได้ที่เมนูเรื่องที่ฉันส่งไป" : `เหตุผลส่งต่อ: ${referral.reason}`}\n\nเข้าสู่ระบบเพื่อติดตาม`,
    },
  });
}

/** อัปเดตสถานะคิวส่งต่อตามลำดับ PENDING→ACCEPTED→CLOSED และแจ้งที่ปรึกษา */
export const updateReferralStatus = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.MENTAL_HEALTH)) {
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
        target: ReferralTarget.COUNSELING_CENTER,
        ...mentalHealthReferralQueueScope(userId),
      },
      select: {
        id: true,
        status: true,
        reason: true,
        sourceType: true,
        acceptedByUserId: true,
        student: {
          select: {
            id: true,
            name: true,
            studentId: true,
            email: true,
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

    const closingOwnedCase = existingReferral.status === ReferralStatus.ACCEPTED && nextStatus === ReferralStatus.CLOSED;
    const closedReason = parsedBody.data.closedReason;
    if (closingOwnedCase && shouldRequireClosedReason(nextStatus, closedReason)) {
      res.status(400).json({ message: "กรุณาระบุเหตุผลที่ปิดเคส" });
      return;
    }

    if (nextStatus === ReferralStatus.ACCEPTED) {
      const otherAccepted = await prisma.caseReferral.findFirst({
        where: {
          studentId: existingReferral.student.id,
          target: ReferralTarget.COUNSELING_CENTER,
          status: ReferralStatus.ACCEPTED,
          id: { not: existingReferral.id },
        },
        select: { id: true },
      });
      if (otherAccepted) {
        res.status(409).json({
          message: "นักศึกษาคนนี้มีเคสที่กำลังดูแลอยู่แล้ว ไม่สามารถรับซ้ำได้",
        });
        return;
      }
    }

    // ปฏิเสธคิว PENDING: ซ่อนจากคนปฏิเสธก่อน — เมื่อปฏิเสธครบทุกคนให้คืนเข้าคิวและแจ้งผู้เกี่ยวข้อง ไม่ปิดเคส
    if (
      existingReferral.status === ReferralStatus.PENDING &&
      nextStatus === ReferralStatus.CLOSED
    ) {
      const outcome = await prisma.$transaction(async (tx) => {
        // ล็อกก่อนอ่านการปฏิเสธ เพื่อไม่ให้รับเคสจากข้อมูลก่อนธุรกรรมอื่น commit
        await tx.$queryRaw`SELECT id FROM "CaseReferral" WHERE id = ${existingReferral.id} FOR UPDATE`;
        const stillPending = await tx.caseReferral.findFirst({
          where: {
            id: existingReferral.id,
            target: ReferralTarget.COUNSELING_CENTER,
            status: ReferralStatus.PENDING,
            ...mentalHealthReferralQueueScope(userId),
          },
          select: { id: true, requestedSpecialistId: true, openedToTeamAt: true },
        });
        if (!stillPending) {
          return { kind: "conflict" as const };
        }

        await tx.caseReferralDecline.upsert({
          where: {
            referralId_userId: {
              referralId: existingReferral.id,
              userId,
            },
          },
          create: {
            referralId: existingReferral.id,
            userId,
          },
          update: {},
        });

        const [declines, activeExperts] = await Promise.all([
          tx.caseReferralDecline.findMany({
            where: { referralId: existingReferral.id },
            select: { userId: true },
          }),
          tx.user.findMany({
            where: specialistRoleWhere,
            select: { id: true },
          }),
        ]);

        const declinedUserIds = mergeDeclinedUserIds(
          declines.map((row) => row.userId),
          userId
        );
        if (everySpecialistDeclined({
          activeExpertIds: activeExperts.map((row) => row.id),
          declinedUserIds,
        })) {
          const sendEmail = await returnDeclinedReferralToQueue(tx, existingReferral.id, userId, new Date());
          return { kind: "returned" as const, declinedUserIds, sendEmail };
        }

        if (stillPending.requestedSpecialistId === userId && !stillPending.openedToTeamAt) {
          const sendEmail = await openSpecialistRequest(tx, existingReferral.id, new Date(), userId);
          if (!sendEmail) throw new Error("SPECIALIST_REQUEST_CHANGED");
          return { kind: "hidden" as const, declinedUserIds, sendEmail };
        }

        return { kind: "hidden" as const, declinedUserIds };
      });

      if (outcome.kind === "conflict") {
        const latest = await prisma.caseReferral.findUnique({
          where: { id: existingReferral.id },
          select: { status: true },
        });
        if (latest?.status === ReferralStatus.ACCEPTED) {
          res.status(409).json({ message: "เคสนี้มีผู้รับแล้ว กรุณารีเฟรชรายการ" });
          return;
        }
        if (latest?.status === ReferralStatus.CLOSED) {
          res.status(409).json({ message: "เคสนี้ถูกปิดไปแล้ว กรุณารีเฟรชรายการ" });
          return;
        }
        res.status(409).json({ message: "สถานะเคสเปลี่ยนไปแล้ว กรุณารีเฟรชแล้วลองใหม่" });
        return;
      }

      if ("sendEmail" in outcome) void outcome.sendEmail?.().catch(() => logger.error("referral.email_failed"));
      const referral = await prisma.caseReferral.findUniqueOrThrow({
        where: { id: existingReferral.id },
        select: {
          id: true,
          status: true,
          acceptedByUserId: true,
          updatedAt: true,
        },
      });

      await writeAuditLog({
        actorUserId: userId,
        action: "mental-health.referral.update-status",
        entityType: "CaseReferral",
        entityId: referral.id,
        description: formatAuditMetadata({
          status: referral.status,
          declineOnly: outcome.kind === "hidden",
          returnedToQueue: outcome.kind === "returned",
          declinedCount: outcome.declinedUserIds.length,
        }),
        ipAddress: getRequestIpAddress(req),
      });

      res.status(200).json({
        message:
          outcome.kind === "returned"
            ? "ยังไม่มีผู้เชี่ยวชาญท่านอื่นรับ เคสจึงยังอยู่ในคิว และแจ้งทีมที่เกี่ยวข้องแล้ว"
            : "ซ่อนคิวสำหรับคุณแล้ว รอผู้เชี่ยวชาญท่านอื่น",
        referral,
        declineOnly: outcome.kind === "hidden",
        returnedToQueue: outcome.kind === "returned",
      });
      return;
    }

    // กันแข่งกดรับ/ปิดพร้อมกัน: อัปเดตเฉพาะเมื่อสถานะปัจจุบันยังตรงเงื่อนไข
    const { claimed, cancelledAppointments } = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "CaseReferral" WHERE id = ${existingReferral.id} FOR UPDATE`;
      const claimed = await tx.caseReferral.updateMany({
        where: {
          id: existingReferral.id,
          target: ReferralTarget.COUNSELING_CENTER,
          status: existingReferral.status,
          ...mentalHealthReferralQueueScope(userId),
          ...(nextStatus === ReferralStatus.ACCEPTED ? { declines: { none: { userId } } } : { acceptedByUserId: userId }),
        },
        data: {
          status: nextStatus,
          ...(nextStatus === ReferralStatus.ACCEPTED ? { acceptedByUserId: userId } : {}),
          ...(closingOwnedCase ? { closedReason, advisorMessage: parsedBody.data.advisorMessage || null } : {}),
        },
      });
      const cancelledAppointments = closingOwnedCase && claimed.count
        ? await cancelOpenAppointments(tx, existingReferral.id, new Date())
        : 0;
      return { claimed, cancelledAppointments };
    });

    if (claimed.count === 0) {
      const latest = await prisma.caseReferral.findUnique({
        where: { id: existingReferral.id },
        select: { status: true },
      });
      if (latest?.status === ReferralStatus.ACCEPTED && nextStatus === ReferralStatus.ACCEPTED) {
        res.status(409).json({ message: "เคสนี้มีผู้รับแล้ว กรุณารีเฟรชรายการ" });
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

    const statusLabel =
      nextStatus === ReferralStatus.ACCEPTED
        ? !existingReferral.advisor || existingReferral.sourceType === STUDENT_COUNSELING_SOURCE ? "ผู้เชี่ยวชาญรับคำขอปรึกษาแล้ว" : "ผู้เชี่ยวชาญรับดูแลเรื่องของคุณแล้ว"
        : "ผู้เชี่ยวชาญปิดเคสแล้ว";

    await notifyReferralAdvisor(existingReferral, userId,
      nextStatus === ReferralStatus.ACCEPTED ? "ผู้เชี่ยวชาญรับเรื่องที่ส่งต่อแล้ว" : "ผู้เชี่ยวชาญปิดเรื่องที่ส่งต่อแล้ว",
      closingOwnedCase ? parsedBody.data.advisorMessage || DEFAULT_ADVISOR_MESSAGE : undefined);
    if (closingOwnedCase) {
      void emailCareHandover(existingReferral.student.id, [userId, existingReferral.advisor?.id]).catch(() => logger.error("care_handover.email_failed"));
    }
    await notifyStudent(existingReferral.student, {
      actorUserId: userId,
      title: statusLabel,
      message: nextStatus === ReferralStatus.ACCEPTED
        ? "ดูสถานะและนัดหมายได้ในหน้าขอคำปรึกษา"
        : `${cancelledAppointments ? "นัดที่ยังไม่ถึงของเคสนี้ถูกยกเลิกแล้ว " : ""}หากต้องการความช่วยเหลือเพิ่ม ส่งคำขอใหม่ได้ในหน้าขอคำปรึกษา`,
      sourceType: "CaseReferral",
      sourceId: referral.id,
    });

    await closeReferralReceivedAlerts(referral.id);

    await writeAuditLog({
      actorUserId: userId,
      action: "mental-health.referral.update-status",
      entityType: "CaseReferral",
      entityId: referral.id,
      description: formatAuditMetadata({ status: nextStatus, cancelledAppointments: cancelledAppointments || undefined }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      message:
        nextStatus === ReferralStatus.ACCEPTED
          ? "รับเคสสำเร็จ"
          : nextStatus === ReferralStatus.CLOSED
            ? cancelledAppointments ? `ปิดเคสและยกเลิก ${cancelledAppointments} นัดแล้ว` : "ปิดเคสแล้ว"
            : "อัปเดตสถานะสำเร็จ",
      referral,
    });
  } catch (error) {
    logger.error("mental_health.referral_update_failed");
    res.status(500).json({ message: "อัปเดตสถานะไม่สำเร็จ กรุณาลองใหม่" });
  }
};

export const createSpecializedCareRecord = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.MENTAL_HEALTH)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = createSpecializedCareRecordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid payload" });
    return;
  }

  const sessionDate = new Date(parsed.data.sessionDate);
  if (Number.isNaN(sessionDate.getTime())) {
    res.status(400).json({ message: "รูปแบบวันที่ไม่ถูกต้อง" });
    return;
  }

  try {
    const student = await prisma.user.findFirst({
      where: {
        id: parsed.data.studentId,
        role: Role.STUDENT,
        isActive: true,
      },
      select: {
        id: true,
      },
    });

    if (!student) {
      res.status(404).json({ message: "Student not found" });
      return;
    }

    const referralId = parsed.data.referralId.trim();
    const referral = await prisma.caseReferral.findFirst({
      where: {
        id: referralId,
        target: ReferralTarget.COUNSELING_CENTER,
      },
      select: {
        id: true,
        studentId: true,
        status: true,
        acceptedByUserId: true,
      },
    });

    if (!referral) {
      res.status(404).json({ message: "Referral not found" });
      return;
    }

    if (referral.studentId !== student.id) {
      res.status(400).json({ message: "Referral does not belong to this student" });
      return;
    }

    if (referral.status !== ReferralStatus.ACCEPTED) {
      res.status(400).json({ message: "บันทึกผลการปรึกษาได้เฉพาะเคสที่รับแล้ว" });
      return;
    }

    if (!canMutateAcceptedReferral(referral.acceptedByUserId, userId)) {
      res.status(403).json({ message: mentalHealthOwnershipDeniedMessage() });
      return;
    }

    const record = await prisma.$transaction(async (tx) => {
      const created = await tx.specializedCareRecord.create({
        data: {
          studentId: student.id,
          mentalHealthUserId: userId,
          referralId,
          sessionDate,
          activityType: parsed.data.activityType,
          progress: parsed.data.progress,
          summary: parsed.data.summary,
          interventionPlan: parsed.data.interventionPlan,
          confidentialNotes: parsed.data.confidentialNotes || null,
        },
        select: {
          id: true,
          sessionDate: true,
          activityType: true,
          progress: true,
          summary: true,
          interventionPlan: true,
          referralId: true,
          createdAt: true,
        },
      });
      const followUp = await recordVisitFollowUp(
        tx,
        { referralId, target: ReferralTarget.COUNSELING_CENTER, actorUserId: userId },
        { ...parsed.data.followUp, careRecordId: created.id, sessionDate },
      );
      // ยกเลิกทั้งรายการ ไม่ให้เหลือบันทึกที่ไม่มีสีและรอบติดตาม
      if (!followUp) throw new CaseChangedError();
      return created;
    });

    await writeAuditLog({
      actorUserId: userId,
      action: "mental-health.specialized-care.create",
      entityType: "SpecializedCareRecord",
      entityId: record.id,
      description: formatAuditMetadata({
        op: "care_note", careLevel: parsed.data.followUp.careLevel, followUpDays: parsed.data.followUp.followUpDays,
      }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(201).json({
      message: "บันทึกการดูแลเชิงลึกสำเร็จ",
      record,
    });
  } catch (error) {
    if (error instanceof CaseChangedError) {
      res.status(409).json({ message: "บันทึกได้เฉพาะเคสที่คุณดูแลและยังไม่ปิด กรุณารีเฟรชรายการ" });
      return;
    }
    logger.error("Create specialized care record error:", error);
    res.status(500).json({ message: "Failed to create specialized care record" });
  }
};

/** อัปเดตผลนัดหมาย: ยกเลิก / พบแล้ว / ไม่มาตามนัด */
export const updateMentalHealthAppointmentStatus = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.MENTAL_HEALTH)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsedParams = appointmentParamSchema.safeParse(req.params);
  const parsedBody = updateAppointmentStatusSchema.safeParse(req.body);
  if (!parsedParams.success || !parsedBody.success) {
    res.status(400).json({ message: "Invalid payload" });
    return;
  }

  try {
    await ensureAppointmentDayCurrent();
    const existing = await prisma.mentalHealthAppointment.findUnique({
      where: { id: parsedParams.data.appointmentId },
      select: {
        id: true,
        status: true,
        scheduledAt: true,
        studentId: true,
        mentalHealthUserId: true,
        student: {
          select: {
            name: true,
            email: true,
          },
        },
      },
    });

    if (!existing) {
      res.status(404).json({ message: "Appointment not found" });
      return;
    }

    if (existing.mentalHealthUserId !== userId) {
      res.status(403).json({ message: mentalHealthOwnershipDeniedMessage() });
      return;
    }

    const nextStatus = parsedBody.data.status;
    if (nextStatus === MentalHealthAppointmentStatus.NO_SHOW && existing.scheduledAt > new Date()) {
      res.status(409).json({ message: "บันทึกว่าไม่มาตามนัดได้เมื่อถึงเวลานัดแล้ว" });
      return;
    }
    if (!canUpdateMentalHealthAppointmentStatus(existing.status, nextStatus)) {
      res.status(400).json({ message: "นัดนี้บันทึกผลแล้ว" });
      return;
    }

    const appointment = await prisma.mentalHealthAppointment.update({
      where: { id: existing.id, mentalHealthUserId: userId, status: existing.status },
      data: {
        status: nextStatus,
        cancelledAt: nextStatus === MentalHealthAppointmentStatus.CANCELLED ? new Date() : undefined,
      },
      include: {
        student: {
          select: {
            name: true,
          },
        },
        mentalHealthUser: {
          select: {
            name: true,
          },
        },
      },
    });

    if (nextStatus !== MentalHealthAppointmentStatus.COMPLETED) {
      await notifyStudent({ id: existing.studentId, email: existing.student.email },
        appointmentEndedUpdate(userId, appointment.id, nextStatus === MentalHealthAppointmentStatus.NO_SHOW));
    }

    await writeAuditLog({
      actorUserId: userId,
      action: "mental-health.appointment.update-status",
      entityType: "MentalHealthAppointment",
      entityId: appointment.id,
      description: formatAuditMetadata({ status: nextStatus }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      message: "อัปเดตสถานะนัดหมายสำเร็จ",
      appointment: serializeMentalHealthAppointment(appointment),
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      res.status(409).json({ message: "สถานะนัดเปลี่ยนแล้ว กรุณาโหลดข้อมูลล่าสุด" });
      return;
    }
    logger.error("Update mental health appointment status error:", error);
    res.status(500).json({ message: "Failed to update appointment status" });
  }
};
