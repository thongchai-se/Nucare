import {
  AlertStatus,
  BehaviorSeverity,
  CareTeacherKind,
  ConsultationOfferStatus,
  ConsultationPreferredChannel,
  ConsultationRequestStatus,
  Prisma,
  ReferralStatus,
  ReferralTarget,
  Role,
  RiskLevel,
} from "@prisma/client";
import { Request, Response } from "express";
import { z } from "zod";
import { canAccessStudent, getStudentScopeWhere, isAdvisorRole } from "../lib/access-control";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { resolveReferralSenderKind } from "../lib/care-teacher";
import {
  assertObservationReportTarget,
  createStudentObservation,
  listReporterObservations,
  searchStudentsForObservation,
} from "../lib/behavior-observation";
import { notifyStudent } from "../lib/student-notification";
import { observationSavedMessage } from "../lib/observation-notify";
import { ADVISOR_APPOINTMENT_TOPIC, advisorAppointmentSchema, createAdvisorAppointment } from "../lib/advisor-appointment";
import { closeAdvisorFollowUps, advisorCareOutcome, loadAdvisorCare } from "../lib/advisor-follow-up";
import { closeConsultations, createCareRecordSchema, recordConversation } from "../lib/conversation-record";
import { closeIncomingAlerts, CONVERSATION_CLOSE_NOTE, INCOMING_FOLLOW_UP_TYPE, incomingAlertWhere, MatterChangedError } from "../lib/incoming-alerts";
import { prisma } from "../lib/prisma";
import { listCareHandovers } from "../lib/care-handover";
import { HOSPITAL_OUTCOME_LABEL, HOSPITAL_PENDING_LABEL, hospitalOutcomeOf, loadHospitalCareIds, needsHospitalFollowUp, shownReferralStatus } from "../lib/hospital-outcome";
import { notifyReferralReceived } from "../lib/referral-reminder";
import { visibleWelfareReferralReason, WELFARE_REFERRAL_LABEL } from "../lib/student-development-case-view";
import { ensureAppointmentDayCurrent } from "../lib/appointment-lifecycle";
import { buildAdvisorBusySlots, findConsultationScheduleConflict, overlappingSlot, studentHasOverlappingAppointment } from "../lib/consultation-schedule-conflict";
import {
  buildConsultationRescheduleNotice,
  validateConsultationReschedule,
} from "../lib/consultation-reschedule";
import {
  ACTIVE_REFERRAL_STATUSES,
  advisorReferralConflictMessage,
  blockingReferralStatuses,
} from "../lib/active-referral";
import { ADVISOR_ROADMAP_WORDS, buildReferralRoadmap, DEFAULT_ADVISOR_MESSAGE } from "../lib/referral-roadmap";
import { getAcceptedReferralOwners } from "../lib/referral-ownership";
import {
  canAdvisorCloseCompletedConsultation,
  canAdvisorDirectCancelConsultation,
  canRecordConsultationOutcome,
  consultationChannelLabel,
} from "../lib/consultation-channels";
import { referralTargetLabel as mapReferralTargetLabel } from "../lib/referral-labels";
import {
  CANCELLED_CASE_LABEL,
  consultationClosedStatusLabel,
  formatAdvisorDirectCancelNote,
  isAdvisorCancelReason,
  validateAdvisorCancelReasonInput,
} from "../lib/consultation-close";
import {
  formatBehaviorHistoryOutcome,
  formatConsultationHistoryAction,
  formatConsultationHistoryOutcome,
  formatReferralHistoryOutcome,
  stripSeedMarkers,
} from "../lib/history-display";
import {
  mapConsultationScheduleOffer,
  pickLatestPendingOffer,
} from "../lib/consultation-schedule-offers";
import { getLatestSurveyResultsForStudents } from "../lib/survey-results";
import { loadCrisisContacts, splitResolutionNote } from "../lib/student-chat/crisis-contact";
import {
  hasCrisisWellnessSignal,
  loadWellnessSignalsByStudentId,
} from "../lib/student-wellness-summary";
import {
  formatStudentIdForResponse,
  getUserInitials,
  inferStudyYear,
  normalizeLatestRiskLevel,
} from "../lib/user-format";
import { logger } from "../lib/logger";

const listStudentsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
});

const ADVISOR_STUDENT_LIST_MAX_RESULTS = 1000;

const studentParamSchema = z.object({
  studentUserId: z.string().trim().min(1),
});

export const createReferralSchema = z
  .object({
    target: z.nativeEnum(ReferralTarget),
    /** ต้องมีข้อความสั้น ๆ ให้ทีมรับเคสเข้าใจบริบท — ไม่บังคับความยาวขั้นต่ำยาว */
    reason: z.string().trim().min(1).max(4000),
    isUrgent: z.boolean().optional(),
    /** เรื่องที่แจ้งเข้ามาซึ่งจบด้วยการส่งต่อครั้งนี้ */
    closeAlertIds: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  })
  .strict();

const consultationRequestParamSchema = z.object({
  requestId: z.string().trim().min(1),
});

export const updateConsultationRequestStatusSchema = z
  .object({
    status: z.enum([
      ConsultationRequestStatus.ACCEPTED,
      ConsultationRequestStatus.SCHEDULED,
      ConsultationRequestStatus.CLOSED,
      ConsultationRequestStatus.CANCELLED,
    ]),
    scheduledAt: z.string().trim().datetime({ offset: true }).optional(),
    scheduleLocation: z.string().trim().min(1).max(2048).optional(),
    reschedule: z.literal(true).optional(),
    noShow: z.literal(true).optional(),
    advisorNote: z.string().trim().max(1200).optional(),
    /** เหตุผลเมื่ออาจารย์ยกเลิกคำขอหรือนัด */
    cancelReason: z.string().trim().max(200).optional(),
    cancelDetail: z.string().trim().max(500).optional(),
  })
  .strict();


/** บอกเฉพาะนักศึกษา อาจารย์ต้องไม่รู้ว่านักศึกษามีนัดกับใครอีก */
const OVERLAPPING_APPOINTMENT_NOTE = " · เวลานี้ใกล้กับนัดอื่นของคุณ หากไม่สะดวก ยกเลิกแล้วขอเวลาใหม่ได้";

const normalizeSearch = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed || undefined;
};

const parseOptionalDateTime = (value: string | undefined): Date | null | undefined => {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

type AdvisorConsultationOfferRecord = {
  id: string;
  proposedAt: Date;
  location: string;
  note: string | null;
  status: "PENDING" | "ACCEPTED" | "SUPERSEDED" | "CANCELLED";
  createdAt: Date;
  proposedById: string;
  proposedBy: { id: string; name: string };
};

type AdvisorConsultationRequestRecord = {
  id: string;
  teacherKind?: CareTeacherKind | null;
  topic: string;
  preferredChannel: ConsultationPreferredChannel;
  note: string | null;
  status: ConsultationRequestStatus;
  advisorNote: string | null;
  scheduledAt: Date | null;
  scheduleLocation: string | null;
  acceptedAt: Date | null;
  closedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  alertId: string | null;
  student: {
    id: string;
    name: string;
    studentId: string | null;
    studyYear: number | null;
  };
  teacherId?: string;
  scheduleOffers?: AdvisorConsultationOfferRecord[];
};

const mapAdvisorConsultationRequest = (request: AdvisorConsultationRequestRecord) => {
  const teacherId = request.teacherId ?? "";
  const offers = (request.scheduleOffers ?? []).map((offer) =>
    mapConsultationScheduleOffer(offer, request.student.id, teacherId)
  );
  const latestPendingOffer = pickLatestPendingOffer(offers);

  return {
    id: request.id,
    teacherKind: request.teacherKind ?? null,
    studentId: request.student.id,
    studentName: request.student.name,
    studentCode: formatStudentIdForResponse(request.student.studentId),
    year: inferStudyYear(request.student.studentId, request.student.studyYear),
    topic: request.topic,
    preferredChannel: request.preferredChannel,
    preferredChannelLabel: consultationChannelLabel(request.preferredChannel),
    note: request.note,
    status: request.status,
    advisorNote: request.advisorNote,
    scheduledAt: request.scheduledAt,
    scheduleLocation: request.scheduleLocation,
    acceptedAt: request.acceptedAt,
    closedAt: request.closedAt,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    alertId: request.alertId,
    latestPendingOffer,
    scheduleOffers: offers,
  };
};

const resolveStudent = async (studentUserId: string) =>
  prisma.user.findFirst({
    where: {
      id: studentUserId,
      role: Role.STUDENT,
    },
    select: {
      id: true,
      studentId: true,
      studyYear: true,
      section: true,
      email: true,
      phone: true,
      guardianPhone: true,
      name: true,
      isActive: true,
      studentAssessments: {
        orderBy: { assessedAt: "desc" },
        take: 1,
        select: {
          riskLevel: true,
          assessedAt: true,
          totalScore: true,
          instrument: true,
        },
      },
      _count: {
        select: {
          studentCareRecords: true,
          studentBehaviorRecords: true,
        },
      },
    },
  });

/** การพูดคุยล่าสุด วันติดตามครั้งต่อไป และเรื่องที่ต้องรับช่วงต่อจากผู้เชี่ยวชาญของนักศึกษาหลายคน */
const loadCareSummary = async (studentIds: string[]) => {
  const [careOf, handovers] = await Promise.all([loadAdvisorCare(prisma, studentIds), listCareHandovers({ id: { in: studentIds } })]);
  const handoverOf = new Map(handovers.map(({ studentId, endedAt, message }) => [studentId, { endedAt, message }]));
  return (studentId: string) => ({ ...careOf(studentId), careHandover: handoverOf.get(studentId) ?? null });
};

/**
 * เคสส่งต่อที่ยังไม่ปิดซึ่งคนอื่นเป็นผู้ส่ง ให้อาจารย์รู้ก่อนส่งซ้ำ
 * รวมคำขอที่นักศึกษาส่งเอง แต่ส่งเฉพาะปลายทางและสถานะ ไม่ส่งเหตุผล senderName เป็น null เมื่อนักศึกษาขอเอง
 */
const loadOtherActiveReferrals = async (studentIds: string[], userId: string) => {
  const scope = { studentId: { in: studentIds }, OR: [{ advisorId: null }, { advisorId: { not: userId } }] } satisfies Prisma.CaseReferralWhereInput;
  const hospitalCare = await loadHospitalCareIds(scope);
  const referrals = await prisma.caseReferral.findMany({
    where: { AND: [scope, { OR: [{ status: { in: ACTIVE_REFERRAL_STATUSES } }, { id: { in: [...hospitalCare] } }] }] },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, studentId: true, target: true, status: true, advisor: { select: { name: true } } },
  });
  const byStudentId = new Map<
    string,
    Array<{ id: string; target: ReferralTarget; status: ReferralStatus; senderName: string | null; canReferAgain: boolean }>
  >();
  for (const { studentId, advisor, ...referral } of referrals) {
    const list = byStudentId.get(studentId) ?? [];
    // เคสในระบบปิดแล้ว จึงส่งต่อใหม่ได้ถ้านักศึกษากลับมาต้องการความช่วยเหลือ
    list.push({ ...referral, status: shownReferralStatus(referral, hospitalCare), senderName: advisor?.name ?? null, canReferAgain: hospitalCare.has(referral.id) });
    byStudentId.set(studentId, list);
  }
  return byStudentId;
};

const mapHistoryEntry = (
  item:
    | {
        id: string;
        kind: "CARE";
        date: Date;
        type: string;
        topic: string;
        action: string;
        outcome: string | null;
        actorName: string;
        isUrgent: boolean;
      }
    | {
        id: string;
        kind: "REFERRAL";
        date: Date;
        type: string;
        topic: string;
        action: string;
        outcome: string | null;
        actorName: string;
        isUrgent: boolean;
      }
    | {
        id: string;
        kind: "BEHAVIOR" | "LEARNING";
        date: Date;
        type: string;
        topic: string;
        action: string;
        outcome: string | null;
        actorName: string;
        isUrgent: boolean;
      }
    | {
        id: string;
        kind: "CONSULTATION";
        date: Date;
        type: string;
        topic: string;
        action: string;
        outcome: string | null;
        actorName: string;
        isUrgent: boolean;
      }
    | {
        id: string;
        kind: "SPECIALIZED_CARE";
        date: Date;
        type: string;
        topic: string;
        action: string;
        outcome: string | null;
        actorName: string;
        isUrgent: boolean;
      }
) => item;

export const listAdvisorStudents = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  const roles = req.user?.roles ?? (req.user?.role ? [req.user.role] : []);
  if (!userId || !isAdvisorRole(roles)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsedQuery = listStudentsQuerySchema.safeParse(req.query);
  if (!parsedQuery.success) {
    res.status(400).json({
      message: "Invalid query",
      errors: parsedQuery.error.flatten(),
    });
    return;
  }

  const search = normalizeSearch(parsedQuery.data.search);

  try {
    const where = await getStudentScopeWhere(Role.ADVISOR, userId);
    const students = await prisma.user.findMany({
      where: {
        ...where,
        ...(search
          ? {
              OR: [
                {
                  studentId: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  name: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
              ],
            }
          : {}),
      },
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
          orderBy: { assessedAt: "desc" },
          take: 1,
          select: {
            riskLevel: true,
            assessedAt: true,
            totalScore: true,
            instrument: true,
          },
        },
        _count: {
          select: {
            studentCareRecords: true,
            studentBehaviorRecords: true,
            learningIssues: { where: { resolvedAt: null } },
          },
        },
      },
      orderBy: [
        {
          studentId: "asc",
        },
        {
          createdAt: "desc",
        },
      ],
      take: ADVISOR_STUDENT_LIST_MAX_RESULTS,
    });
    const studentIds = students.map((student) => student.id);
    const [latestSurveyByStudentId, wellnessByStudentId, crisisContacts, otherReferralsByStudentId, careOf] = await Promise.all([
      getLatestSurveyResultsForStudents(studentIds),
      loadWellnessSignalsByStudentId(prisma, studentIds),
      loadCrisisContacts(prisma, studentIds),
      loadOtherActiveReferrals(studentIds, userId),
      loadCareSummary(studentIds),
    ]);

    res.status(200).json({
      students: students.map((student) => {
        const latestSurvey = latestSurveyByStudentId.get(student.id);
        const latestAssessment = student.studentAssessments[0] ?? null;
        const wellnessSignals = wellnessByStudentId.get(student.id) ?? [];

        return {
          id: student.id,
          studentId: formatStudentIdForResponse(student.studentId),
          name: student.name,
          image: getUserInitials(student.name, "นศ"),
          year: inferStudyYear(student.studentId, student.studyYear),
          section: student.section?.trim() || null,
          email: student.email,
          phone: student.phone,
          guardianPhone: student.guardianPhone,
          riskLevel: normalizeLatestRiskLevel(latestSurvey?.riskLevel ?? latestAssessment?.riskLevel),
          lastAssessment: latestSurvey?.assessedAt ?? latestAssessment?.assessedAt ?? null,
          careRecordCount: student._count.studentCareRecords,
          behaviorRecordCount: student._count.studentBehaviorRecords,
          openLearningIssueCount: student._count.learningIssues,
          latestScore: latestSurvey?.shownScore ?? latestAssessment?.totalScore ?? null,
          latestInstrument: latestSurvey?.instrument ?? latestAssessment?.instrument ?? null,
          wellnessSignals,
          hasCrisisWellnessSignal: hasCrisisWellnessSignal(wellnessSignals),
          crisisContact: crisisContacts.get(student.id) ?? null,
          otherActiveReferrals: otherReferralsByStudentId.get(student.id) ?? [],
          ...careOf(student.id),
        };
      }),
      total: students.length,
    });
  } catch (error) {
    logger.error("List advisor students error:", error);
    res.status(500).json({ message: "Failed to list students" });
  }
};

export const listAdvisorReferrals = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  const roles = req.user?.roles ?? (req.user?.role ? [req.user.role] : []);
  if (!userId || !isAdvisorRole(roles)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    const referrals = await prisma.caseReferral.findMany({
      where: {
        advisorId: userId,
      },
      select: {
        id: true,
        target: true,
        reason: true,
        acceptedByUserId: true,
        isUrgent: true,
        status: true,
        hospitalReferredAt: true,
        closedReason: true,
        advisorMessage: true,
        careLevel: true,
        followUpDueAt: true,
        createdAt: true,
        updatedAt: true,
        student: {
          select: {
            id: true,
            name: true,
            studentId: true,
            studyYear: true,
          },
        },
        advisor: {
          select: {
            name: true,
          },
        },
        specializedCareRecords: {
          orderBy: [{ sessionDate: "desc" }, { createdAt: "desc" }],
          take: 1,
          select: {
            sessionDate: true,
            mentalHealthUser: {
              select: {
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
      },
      orderBy: [
        {
          createdAt: "desc",
        },
      ],
      take: 200,
    });

    const acceptedOwnerByReferralId = await getAcceptedReferralOwners(referrals.map((referral) => referral.id));

    res.status(200).json({
      referrals: referrals.map((referral) => {
        const latestCareRecord = referral.specializedCareRecords[0] ?? null;
        const acceptedOwner = acceptedOwnerByReferralId.get(referral.id) ?? null;
        const currentOwnerName = acceptedOwner?.actorName ?? latestCareRecord?.mentalHealthUser.name ?? null;
        const reason = visibleWelfareReferralReason(referral, userId);
        const outcome = hospitalOutcomeOf(referral.closedReason);
        // เคสโรงพยาบาลจบเมื่อผู้เชี่ยวชาญกดยุติ จึงแสดงข้อความฝากตอนนั้น
        const closingMessage = referral.status === "CLOSED" && (!referral.hospitalReferredAt || outcome === "STOPPED")
          ? referral.advisorMessage || (referral.acceptedByUserId ? DEFAULT_ADVISOR_MESSAGE : null)
          : null;
        const hospitalOutcome = referral.hospitalReferredAt && outcome ? HOSPITAL_OUTCOME_LABEL[outcome] : null;

        return {
          id: referral.id,
          studentId: referral.student.id,
          studentName: referral.student.name,
          studentCode: formatStudentIdForResponse(referral.student.studentId),
          year: inferStudyYear(referral.student.studentId, referral.student.studyYear),
          target: referral.target,
          reason,
          isUrgent: referral.isUrgent,
          status: referral.status,
          careLevel: referral.careLevel,
          followUpDueAt: referral.followUpDueAt,
          hospitalReferredAt: referral.hospitalReferredAt,
          closingMessage,
          hospitalOutcome,
          hospitalOpen: Boolean(referral.hospitalReferredAt) && needsHospitalFollowUp(referral.closedReason),
          createdAt: referral.createdAt,
          updatedAt: referral.updatedAt,
          currentOwnerName,
          currentOwnerAssignedAt: acceptedOwner?.createdAt ?? null,
          careSessionCount: referral._count.specializedCareRecords,
          latestCareSessionAt: latestCareRecord?.sessionDate ?? null,
          roadmap: buildReferralRoadmap({
            createdAt: referral.createdAt,
            status: referral.status,
            advisorName: referral.advisor?.name ?? "นักศึกษาขอปรึกษาโดยตรง",
            targetLabel: mapReferralTargetLabel(referral.target),
            reason,
            isUrgent: referral.isUrgent,
            acceptedAt: acceptedOwner?.createdAt ?? (referral.status === "PENDING" ? null : referral.updatedAt),
            acceptedByName: currentOwnerName,
            closedAt: referral.status === "CLOSED" ? referral.hospitalReferredAt ?? referral.updatedAt : null,
            closingMessage,
            hospital: referral.hospitalReferredAt
              ? { outcome: hospitalOutcome, updatedAt: referral.updatedAt }
              : null,
            careSessionCount: referral._count.specializedCareRecords,
            latestCareSessionAt: latestCareRecord?.sessionDate ?? null,
            latestCareProviderName: latestCareRecord?.mentalHealthUser.name ?? null,
          }, ADVISOR_ROADMAP_WORDS),
        };
      }),
    });
  } catch (error) {
    logger.error("List advisor referrals error:", error);
    res.status(500).json({ message: "Failed to list referrals" });
  }
};

export const listAdvisorConsultationRequests = async (req: Request, res: Response): Promise<void> => {
  const advisorId = req.user?.userId;
  const roles = req.user?.roles ?? (req.user?.role ? [req.user.role] : []);
  if (!advisorId || !isAdvisorRole(roles)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    await ensureAppointmentDayCurrent();
    const requests = await prisma.consultationRequest.findMany({
      where: {
        teacherId: advisorId,
      },
      orderBy: [
        {
          status: "asc",
        },
        {
          createdAt: "desc",
        },
      ],
      take: 100,
      select: {
        id: true,
        teacherId: true,
        teacherKind: true,
        topic: true,
        preferredChannel: true,
        note: true,
        status: true,
        advisorNote: true,
        scheduledAt: true,
        scheduleLocation: true,
        acceptedAt: true,
        closedAt: true,
        createdAt: true,
        updatedAt: true,
        alertId: true,
        student: {
          select: {
            id: true,
            name: true,
            studentId: true,
            studyYear: true,
          },
        },
        scheduleOffers: {
          orderBy: { createdAt: "desc" },
          take: 20,
          select: {
            id: true,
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
      },
    });

    res.status(200).json({
      requests: requests.map(mapAdvisorConsultationRequest),
    });
  } catch (error) {
    logger.error("List advisor consultation requests error:", error);
    res.status(500).json({ message: "Failed to list consultation requests" });
  }
};

export const updateAdvisorConsultationRequest = async (req: Request, res: Response): Promise<void> => {
  const advisorId = req.user?.userId;
  const roles = req.user?.roles ?? (req.user?.role ? [req.user.role] : []);
  if (!advisorId || !isAdvisorRole(roles)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsedParams = consultationRequestParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    res.status(400).json({ message: "Invalid consultation request id" });
    return;
  }

  const parsedBody = updateConsultationRequestStatusSchema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsedBody.error.flatten(),
    });
    return;
  }

  const scheduledAt = parseOptionalDateTime(parsedBody.data.scheduledAt);
  if (scheduledAt === null) {
    res.status(400).json({ message: "รูปแบบวันเวลานัดหมายไม่ถูกต้อง" });
    return;
  }

  const { status: nextStatus, scheduleLocation, noShow, reschedule } = parsedBody.data;
  if (nextStatus === ConsultationRequestStatus.SCHEDULED && (!scheduledAt || scheduledAt <= new Date() || !scheduleLocation)) {
    res.status(400).json({ message: "กรุณาระบุวันเวลาในอนาคตและสถานที่นัด" });
    return;
  }
  if (noShow && nextStatus !== ConsultationRequestStatus.CANCELLED) {
    res.status(400).json({ message: "สถานะไม่ถูกต้องสำหรับการบันทึกว่าไม่มาตามนัด" });
    return;
  }
  if (reschedule && nextStatus !== ConsultationRequestStatus.SCHEDULED) {
    res.status(400).json({ message: "สถานะไม่ถูกต้องสำหรับการเลื่อนนัด" });
    return;
  }

  try {
    await ensureAppointmentDayCurrent();
    const existingRequest = await prisma.consultationRequest.findFirst({
      where: {
        id: parsedParams.data.requestId,
        teacherId: advisorId,
      },
      select: {
        id: true,
        alertId: true,
        status: true,
        scheduledAt: true,
        scheduleLocation: true,
        advisorNote: true,
        preferredChannel: true,
        studentId: true,
        teacherId: true,
      },
    });

    if (!existingRequest) {
      res.status(404).json({ message: "ไม่พบคำขอปรึกษา" });
      return;
    }

    const now = new Date();
    const rawAdvisorNote = parsedBody.data.advisorNote?.trim();

    if (nextStatus === ConsultationRequestStatus.ACCEPTED && existingRequest.status !== ConsultationRequestStatus.PENDING) {
      res.status(409).json({ message: "รับได้เฉพาะคำขอที่ยังรอรับ" });
      return;
    }

    if (reschedule && scheduledAt && scheduleLocation) {
      const rescheduleError = validateConsultationReschedule(
        existingRequest,
        { scheduledAt, scheduleLocation, advisorNote: rawAdvisorNote },
        now
      );
      if (rescheduleError) {
        res.status(rescheduleError.httpStatus).json({ message: rescheduleError.message });
        return;
      }
    } else if (
      nextStatus === ConsultationRequestStatus.SCHEDULED &&
      existingRequest.status !== ConsultationRequestStatus.PENDING &&
      existingRequest.status !== ConsultationRequestStatus.ACCEPTED
    ) {
      res.status(409).json({ message: "คำขอนี้มีนัดอยู่แล้ว กรุณาใช้ปุ่มเลื่อนนัด" });
      return;
    }
    const hasAppointment = canRecordConsultationOutcome(existingRequest.status);
    if (noShow && (!hasAppointment || !existingRequest.scheduledAt || existingRequest.scheduledAt > now)) {
      res.status(409).json({ message: "บันทึกว่าไม่มาตามนัดได้เมื่อถึงเวลานัดแล้ว" });
      return;
    }

    let cancelAdvisorNote: string | null = null;
    if (nextStatus === ConsultationRequestStatus.CANCELLED) {
      if (!canAdvisorDirectCancelConsultation(existingRequest.status)) {
        res.status(400).json({
          message: "ไม่สามารถยกเลิกคำขอที่สิ้นสุดแล้ว",
          code: "CANCEL_NOT_ALLOWED",
        });
        return;
      }

      if (noShow) {
        cancelAdvisorNote = "ไม่มาตามนัด";
      } else {
        const reasonError = validateAdvisorCancelReasonInput(
          parsedBody.data.cancelReason,
          parsedBody.data.cancelDetail
        );
        if (reasonError) {
          res.status(400).json({ message: reasonError, code: "CANCEL_REASON_REQUIRED" });
          return;
        }
        // validate ผ่านแล้ว — reason เป็นค่าในรายการ
        const reason = parsedBody.data.cancelReason!.trim();
        if (!isAdvisorCancelReason(reason)) {
          res.status(400).json({ message: "เหตุผลไม่ถูกต้อง", code: "CANCEL_REASON_INVALID" });
          return;
        }
        cancelAdvisorNote = formatAdvisorDirectCancelNote(reason, parsedBody.data.cancelDetail);
      }
    }

    if (nextStatus === ConsultationRequestStatus.CLOSED) {
      if (
        !canAdvisorCloseCompletedConsultation(
          existingRequest.status,
          existingRequest.preferredChannel
        )
      ) {
        res.status(400).json({
          message: "ปิดเรื่องหลังคุยได้เมื่อมีนัดยืนยันแล้ว — หากจะเลิกก่อนนัดให้ใช้ปุ่มยกเลิก",
          code: "CLOSE_NOT_ALLOWED",
        });
        return;
      }
    }

    const advisorNote =
      nextStatus === ConsultationRequestStatus.CANCELLED
        ? cancelAdvisorNote
        : rawAdvisorNote || null;

    let studentHasOtherAppointment = false;
    const updatedRequest = await prisma.$transaction(async (tx) => {
      if (nextStatus === ConsultationRequestStatus.SCHEDULED && scheduledAt) {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(1314210626, hashtext(${advisorId}))`;
        if (scheduledAt <= new Date()) return null;
        const scheduled = await tx.consultationRequest.findMany({
          where: { teacherId: advisorId, status: ConsultationRequestStatus.SCHEDULED, scheduledAt: overlappingSlot(scheduledAt) },
          select: { id: true, scheduledAt: true },
        });
        if (findConsultationScheduleConflict(scheduledAt, buildAdvisorBusySlots({
          excludeRequestId: existingRequest.id, scheduled, pendingOffers: [],
        })).conflict) return null;
        studentHasOtherAppointment = await studentHasOverlappingAppointment(tx, existingRequest.studentId, scheduledAt, existingRequest.id);
      }
      const request = await tx.consultationRequest.update({
        where: {
          id: existingRequest.id,
          teacherId: advisorId,
          status: existingRequest.status,
          scheduledAt: existingRequest.scheduledAt,
        },
        data: {
          status: nextStatus,
          advisorNote,
          scheduledAt:
            nextStatus === ConsultationRequestStatus.SCHEDULED
                ? scheduledAt
                : undefined,
          scheduleLocation:
            nextStatus === ConsultationRequestStatus.SCHEDULED ? scheduleLocation : undefined,
          acceptedAt:
            nextStatus === ConsultationRequestStatus.ACCEPTED ||
            (nextStatus === ConsultationRequestStatus.SCHEDULED && !reschedule)
              ? now
              : undefined,
          closedAt:
            nextStatus === ConsultationRequestStatus.CLOSED ||
            nextStatus === ConsultationRequestStatus.CANCELLED
              ? now
              : null,
        },
        select: {
          id: true,
          teacherId: true,
          teacherKind: true,
          topic: true,
          preferredChannel: true,
          note: true,
          status: true,
          advisorNote: true,
          scheduledAt: true,
          scheduleLocation: true,
          acceptedAt: true,
          closedAt: true,
          createdAt: true,
          updatedAt: true,
          alertId: true,
          student: {
            select: {
              id: true,
              name: true,
              email: true,
              studentId: true,
              studyYear: true,
            },
          },
          scheduleOffers: {
            orderBy: { createdAt: "desc" },
            take: 20,
            select: {
              id: true,
              proposedAt: true,
              location: true,
              note: true,
              status: true,
              createdAt: true,
              proposedById: true,
              proposedBy: { select: { id: true, name: true } },
            },
          },
        },
      });

      if (nextStatus !== ConsultationRequestStatus.ACCEPTED) {
        await tx.consultationScheduleOffer.updateMany({
          where: { requestId: request.id, status: ConsultationOfferStatus.PENDING },
          data: { status: ConsultationOfferStatus.CANCELLED },
        });
        request.scheduleOffers = request.scheduleOffers.map((offer) => offer.status === ConsultationOfferStatus.PENDING
          ? { ...offer, status: ConsultationOfferStatus.CANCELLED }
          : offer);
      }

      if (reschedule) {
        // ปิดแจ้งเตือนเดิมของนิสิตที่ยังเปิดอยู่ เพื่อไม่ให้เวลานัดเดิมค้างในรายการแจ้งเตือน
        await tx.alert.updateMany({
          where: {
            recipientUserId: existingRequest.studentId,
            status: AlertStatus.OPEN,
            sourceType: "ConsultationRequest",
            sourceId: request.id,
          },
          data: {
            status: AlertStatus.CLOSED,
            closedAt: now,
          },
        });
      }

      if (existingRequest.alertId) {
        await tx.alert.updateMany({
          where: {
            id: existingRequest.alertId,
            recipientUserId: advisorId,
          },
          data: {
            status:
              nextStatus === ConsultationRequestStatus.CLOSED ||
              nextStatus === ConsultationRequestStatus.CANCELLED
                ? AlertStatus.CLOSED
                : AlertStatus.ACKNOWLEDGED,
          },
        });
      }

      await writeAuditLog({
        actorUserId: advisorId,
        action: "advisor.consultation-request.update",
        entityType: "ConsultationRequest",
        entityId: request.id,
        description: formatAuditMetadata(
          reschedule
            ? {
                status: nextStatus,
                reschedule: true,
                previousScheduledAt: existingRequest.scheduledAt?.toISOString(),
              }
            : { status: nextStatus }
        ),
        ipAddress: getRequestIpAddress(req),
      }, tx);
      return request;
    }, { timeout: 15000 });

    if (!updatedRequest) {
      res.status(409).json({ message: "เวลานี้ไม่ว่าง กรุณาเลือกเวลาอื่น" });
      return;
    }

    const overlapNote = studentHasOtherAppointment ? OVERLAPPING_APPOINTMENT_NOTE : "";
    if (reschedule && existingRequest.scheduledAt && updatedRequest.scheduledAt) {
      const notice = buildConsultationRescheduleNotice({
        topic: updatedRequest.topic,
        previousScheduledAt: existingRequest.scheduledAt,
        nextScheduledAt: updatedRequest.scheduledAt,
        scheduleLocation: updatedRequest.scheduleLocation ?? scheduleLocation ?? "",
      });
      await notifyStudent(updatedRequest.student, {
        actorUserId: advisorId,
        title: notice.title,
        message: `${notice.message}${overlapNote}`,
        sourceType: "ConsultationRequest",
        sourceId: updatedRequest.id,
      });
    } else if (
      nextStatus === ConsultationRequestStatus.SCHEDULED ||
      nextStatus === ConsultationRequestStatus.ACCEPTED ||
      nextStatus === ConsultationRequestStatus.CLOSED ||
      nextStatus === ConsultationRequestStatus.CANCELLED
    ) {
      const statusLabel =
        nextStatus === ConsultationRequestStatus.SCHEDULED
          ? "นัดหมายแล้ว"
          : nextStatus === ConsultationRequestStatus.ACCEPTED
            ? "รับคำขอแล้ว"
            : nextStatus === ConsultationRequestStatus.CANCELLED
              ? (noShow ? "ไม่มาตามนัด" : CANCELLED_CASE_LABEL)
              : consultationClosedStatusLabel(updatedRequest.status, updatedRequest.advisorNote);
      const whenLabel = updatedRequest.scheduledAt
        ? updatedRequest.scheduledAt.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" })
        : null;
      const detail = whenLabel ? `${statusLabel} · ${whenLabel}` : statusLabel;
      await notifyStudent(updatedRequest.student, {
        actorUserId: advisorId,
        title: `อัปเดตคำขอปรึกษา: ${statusLabel}`,
        message: `${updatedRequest.topic} — ${detail}${overlapNote}`,
        sourceType: "ConsultationRequest",
        sourceId: updatedRequest.id,
      });
    }

    res.status(200).json({
      message: "อัปเดตคำขอปรึกษาสำเร็จ",
      request: mapAdvisorConsultationRequest(updatedRequest),
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      res.status(409).json({ message: "สถานะคำขอเปลี่ยนแล้ว กรุณาโหลดข้อมูลล่าสุด" });
      return;
    }
    logger.error("Update advisor consultation request error:", error);
    res.status(500).json({ message: "Failed to update consultation request" });
  }
};

export const getStudentHistory = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  const roles = req.user?.roles ?? (req.user?.role ? [req.user.role] : []);
  if (!userId || !isAdvisorRole(roles)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsedParams = studentParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    res.status(400).json({
      message: "Invalid student id",
      errors: parsedParams.error.flatten(),
    });
    return;
  }

  try {
    const canView = await canAccessStudent(Role.ADVISOR, userId, parsedParams.data.studentUserId);
    if (!canView) {
      res.status(403).json({ message: "Forbidden" });
      return;
    }

    const student = await resolveStudent(parsedParams.data.studentUserId);
    if (!student) {
      res.status(404).json({ message: "ไม่พบข้อมูลนักศึกษา" });
      return;
    }

    const [careRecords, referrals, behaviorRecords, specializedCareRecords, consultationRequests, closedAlerts, learningIssues] = await Promise.all([
      prisma.careRecord.findMany({
        where: {
          studentId: student.id,
        },
        select: {
          id: true,
          careDate: true,
          careType: true,
          topic: true,
          action: true,
          outcome: true,
          progress: true,
          nextDueAt: true,
          nextDoneAt: true,
          advisor: {
            select: {
              name: true,
            },
          },
        },
        orderBy: {
          careDate: "desc",
        },
        take: 20,
      }),
      prisma.caseReferral.findMany({
        where: {
          studentId: student.id,
          advisorId: { not: null },
        },
        select: {
          id: true,
          target: true,
          reason: true,
          acceptedByUserId: true,
          isUrgent: true,
          status: true,
          advisorId: true,
          closedReason: true,
          hospitalReferredAt: true,
          createdAt: true,
          advisor: {
            select: {
              name: true,
            },
          },
        },
        orderBy: {
          createdAt: "desc",
        },
        take: 20,
      }),
      prisma.behaviorRecord.findMany({
        where: {
          studentId: student.id,
        },
        select: {
          id: true,
          observedAt: true,
          category: true,
          details: true,
          severity: true,
          instructor: {
            select: {
              name: true,
            },
          },
        },
        orderBy: {
          observedAt: "desc",
        },
        take: 20,
      }),
      prisma.specializedCareRecord.findMany({
        where: {
          studentId: student.id,
        },
        select: {
          id: true,
          sessionDate: true,
          referralId: true,
          mentalHealthUser: {
            select: {
              name: true,
            },
          },
        },
        orderBy: {
          sessionDate: "desc",
        },
        take: 20,
      }),
      prisma.consultationRequest.findMany({
        where: {
          studentId: student.id,
          teacherId: userId,
        },
        select: {
          id: true,
          topic: true,
          preferredChannel: true,
          note: true,
          status: true,
          advisorNote: true,
          scheduledAt: true,
          scheduleLocation: true,
          createdAt: true,
          teacher: {
            select: {
              name: true,
            },
          },
        },
        orderBy: {
          createdAt: "desc",
        },
        take: 20,
      }),
      // บันทึกตอนปิดเรื่องที่แจ้งเข้ามา เห็นเฉพาะเรื่องที่ส่งถึงตัวเอง
      prisma.alert.findMany({
        where: {
          AND: [incomingAlertWhere], studentId: student.id, recipientUserId: userId,
          status: AlertStatus.CLOSED, resolutionNote: { not: null },
        },
        select: { id: true, title: true, resolutionNote: true, closedAt: true, updatedAt: true, recipient: { select: { name: true } } },
        orderBy: { updatedAt: "desc" },
        take: 20,
      }),
      prisma.learningIssue.findMany({
        where: { studentId: student.id },
        select: {
          id: true, type: true, courseCode: true, courseName: true, details: true, occurredAt: true, resolvedAt: true, resolutionNote: true,
          reporter: { select: { name: true } },
        },
        orderBy: { occurredAt: "desc" },
        take: 20,
      }),
    ]);

    const hospitalCare = await loadHospitalCareIds({ studentId: student.id });
    const acceptedOwnerByReferralId = await getAcceptedReferralOwners(referrals.map((referral) => referral.id));
    const latestSpecializedCareByReferralId = new Map<
      string,
      {
        sessionDate: Date;
        providerName: string;
      }
    >();

    specializedCareRecords.forEach((record) => {
      if (!record.referralId || latestSpecializedCareByReferralId.has(record.referralId)) {
        return;
      }

      latestSpecializedCareByReferralId.set(record.referralId, {
        sessionDate: record.sessionDate,
        providerName: record.mentalHealthUser.name,
      });
    });

    const history = [
      // ข้อความอัตโนมัติไม่ต้องแสดงซ้ำ เพราะมีบันทึกการพูดคุยอยู่ในประวัติแล้ว
      ...closedAlerts.filter(({ resolutionNote }) => resolutionNote !== CONVERSATION_CLOSE_NOTE).map((alert) => {
        const { text, by } = splitResolutionNote(alert.resolutionNote ?? "", alert.recipient.name);
        return mapHistoryEntry({
          id: alert.id,
          kind: "CARE",
          date: alert.closedAt ?? alert.updatedAt,
          type: INCOMING_FOLLOW_UP_TYPE,
          topic: stripSeedMarkers(alert.title) || alert.title,
          action: stripSeedMarkers(text) || "",
          outcome: null,
          actorName: by,
          isUrgent: false,
        });
      }),
      ...careRecords.map((record) =>
        mapHistoryEntry({
          id: record.id,
          kind: "CARE",
          date: record.careDate,
          type: record.careType,
          topic: stripSeedMarkers(record.topic) || record.topic,
          action: stripSeedMarkers(record.action) || record.action,
          outcome: [record.outcome ? stripSeedMarkers(record.outcome) : "", advisorCareOutcome(record)].filter(Boolean).join("\n") || null,
          actorName: record.advisor.name,
          isUrgent: false,
        })
      ),
      ...specializedCareRecords.map((record) =>
        mapHistoryEntry({
          id: record.id,
          kind: "CARE",
          date: record.sessionDate,
          type: "บันทึกเฉพาะทาง (ทีมสุขภาพจิต)",
          // ที่ปรึกษาเห็นเฉพาะสถานะปฏิบัติการ — ไม่ส่ง summary/plan คลินิก
          topic: "มีการบันทึกการดูแลโดยผู้เชี่ยวชาญ",
          action: "รายละเอียดคลินิกสงวนไว้สำหรับทีมผู้เชี่ยวชาญ",
          outcome: null,
          actorName: record.mentalHealthUser.name,
          isUrgent: false,
        })
      ),
      ...referrals.map((record) => {
        const reason = visibleWelfareReferralReason(record, userId);
        // ผลโรงพยาบาลเห็นเฉพาะอาจารย์ผู้ส่งต่อ เหมือนหน้าเรื่องที่ฉันส่งไป
        const hospitalOutcome = hospitalOutcomeOf(record.closedReason);
        const hospitalLabel = record.advisorId === userId && record.hospitalReferredAt
          ? hospitalOutcome ? HOSPITAL_OUTCOME_LABEL[hospitalOutcome] : HOSPITAL_PENDING_LABEL
          : null;
        return mapHistoryEntry({
          id: record.id,
          kind: "REFERRAL",
          date: record.createdAt,
          type: "ส่งต่อ",
          topic: `ส่งต่อไปยัง ${mapReferralTargetLabel(record.target)}`,
          action: stripSeedMarkers(reason) || reason,
          outcome: formatReferralHistoryOutcome(shownReferralStatus(record, hospitalCare), hospitalLabel),
          actorName: record.advisor?.name ?? "นักศึกษาขอปรึกษาโดยตรง",
          isUrgent: record.isUrgent,
        });
      }),
      ...behaviorRecords.map((record) =>
        mapHistoryEntry({
          id: record.id,
          kind: "BEHAVIOR",
          date: record.observedAt,
          type: "ข้อสังเกตจากผู้สอน",
          topic: record.category,
          action: stripSeedMarkers(record.details) || record.details,
          outcome: formatBehaviorHistoryOutcome(record.severity),
          actorName: record.instructor.name,
          isUrgent: record.severity === "HIGH",
        })
      ),
      ...learningIssues.map((record) =>
        mapHistoryEntry({
          id: record.id,
          kind: "LEARNING",
          date: record.occurredAt,
          type: record.type === "PRACTICE" ? "ปัญหาการฝึก" : "ปัญหาการเรียน",
          topic: [record.courseCode, record.courseName].filter(Boolean).join(" "),
          action: record.details,
          outcome: record.resolvedAt ? record.resolutionNote : null,
          actorName: record.reporter.name,
          isUrgent: false,
        })
      ),
      ...consultationRequests.map((record) =>
        mapHistoryEntry({
          id: record.id,
          kind: "CONSULTATION",
          date: record.createdAt,
          type: "คำขอปรึกษา",
          topic: record.topic,
          action: formatConsultationHistoryAction({
            channelLabel: consultationChannelLabel(record.preferredChannel),
            note: record.note,
            scheduleLocation: record.scheduleLocation,
          }),
          outcome: formatConsultationHistoryOutcome({
            status: record.status,
            scheduledAt: record.scheduledAt,
            advisorNote: record.advisorNote,
          }),
          actorName: record.teacher.name,
          isUrgent: false,
        })
      ),
    ]
      .sort((left, right) => right.date.getTime() - left.date.getTime())
      .slice(0, 20);

    const [latestSurveyByStudentId, wellnessByStudentId, crisisContacts, otherReferralsByStudentId, careOf] = await Promise.all([
      getLatestSurveyResultsForStudents([student.id]),
      loadWellnessSignalsByStudentId(prisma, [student.id]),
      loadCrisisContacts(prisma, [student.id]),
      loadOtherActiveReferrals([student.id], userId),
      loadCareSummary([student.id]),
    ]);
    const latestSurvey = latestSurveyByStudentId.get(student.id);
    const latestAssessment = student.studentAssessments[0] ?? null;
    const wellnessSignals = wellnessByStudentId.get(student.id) ?? [];

    await writeAuditLog({
      actorUserId: userId,
      action: "advisor.student-history.view",
      entityType: "User",
      entityId: student.id,
      description: formatAuditMetadata({ op: "view_advisee_history" }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      student: {
        id: student.id,
        studentId: formatStudentIdForResponse(student.studentId),
        name: student.name,
        image: getUserInitials(student.name, "นศ"),
        year: inferStudyYear(student.studentId, student.studyYear),
        section: student.section?.trim() || null,
        email: student.email,
        phone: student.phone,
        guardianPhone: student.guardianPhone,
        riskLevel: normalizeLatestRiskLevel(latestSurvey?.riskLevel ?? latestAssessment?.riskLevel),
        lastAssessment: latestSurvey?.assessedAt ?? latestAssessment?.assessedAt ?? null,
        careRecordCount: student._count.studentCareRecords,
        behaviorRecordCount: student._count.studentBehaviorRecords,
        latestScore: latestSurvey?.shownScore ?? latestAssessment?.totalScore ?? null,
        latestInstrument: latestSurvey?.instrument ?? latestAssessment?.instrument ?? null,
        wellnessSignals,
        hasCrisisWellnessSignal: hasCrisisWellnessSignal(wellnessSignals),
        crisisContact: crisisContacts.get(student.id) ?? null,
        otherActiveReferrals: otherReferralsByStudentId.get(student.id) ?? [],
        ...careOf(student.id),
      },
      history,
    });
  } catch (error) {
    logger.error("Get student history error:", error);
    res.status(500).json({ message: "Failed to fetch student history" });
  }
};

/** แจ้งนักศึกษาหลังปิดคำขอปรึกษา เรียกหลัง commit เท่านั้น */
async function notifyConsultationsClosed(advisorId: string, requests: Awaited<ReturnType<typeof closeConsultations>>) {
  const label = consultationClosedStatusLabel(ConsultationRequestStatus.CLOSED);
  for (const request of requests) {
    await notifyStudent(request.student, {
      actorUserId: advisorId,
      title: `อัปเดตคำขอปรึกษา: ${label}`,
      message: `${request.topic} — ${label}`,
      sourceType: "ConsultationRequest",
      sourceId: request.id,
    });
  }
}

/** นักศึกษาเห็นข้อความนี้ จึงไม่ระบุหน่วยงานที่ส่งต่อ */
const REFERRED_CONSULTATION_NOTE = "อาจารย์ประสานหน่วยงานที่ดูแลให้ติดต่อคุณต่อแล้ว";

export const createCareRecord = async (req: Request, res: Response): Promise<void> => {
  const advisorId = req.user?.userId;
  const advisorRoles = req.user?.roles ?? (req.user?.role ? [req.user.role] : []);
  if (!advisorId || !isAdvisorRole(advisorRoles)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsedParams = studentParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    res.status(400).json({
      message: "Invalid student id",
      errors: parsedParams.error.flatten(),
    });
    return;
  }

  const parsedBody = createCareRecordSchema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsedBody.error.flatten(),
    });
    return;
  }

  try {
    const canView = await canAccessStudent(Role.ADVISOR, advisorId, parsedParams.data.studentUserId);
    if (!canView) {
      res.status(403).json({ message: "Forbidden" });
      return;
    }

    const student = await resolveStudent(parsedParams.data.studentUserId);
    if (!student) {
      res.status(404).json({ message: "ไม่พบข้อมูลนักศึกษา" });
      return;
    }

    const { record, closedConsultations } = await recordConversation({
      ...parsedBody.data,
      actorUserId: advisorId,
      studentId: student.id,
      ipAddress: getRequestIpAddress(req),
    });
    await notifyConsultationsClosed(advisorId, closedConsultations);

    res.status(201).json({
      message: "บันทึกข้อมูลการดูแลสำเร็จ",
      record,
      advisorRole: "ADVISOR",
    });
  } catch (error) {
    if (error instanceof MatterChangedError) {
      res.status(409).json({ message: error.message });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      logger.error("Create care record prisma error", { code: error.code, err: error });
    } else {
      logger.error("Create care record error", error);
    }

    res.status(500).json({ message: "Failed to create care record" });
  }
};

/** อาจารย์ที่ปรึกษานัดนักศึกษาในความดูแลก่อน โดยไม่ต้องรอคำขอ */
export const createAppointment = async (req: Request, res: Response): Promise<void> => {
  const advisorId = req.user?.userId;
  const roles = req.user?.roles ?? (req.user?.role ? [req.user.role] : []);
  if (!advisorId || !isAdvisorRole(roles)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const params = studentParamSchema.safeParse(req.params);
  const body = advisorAppointmentSchema.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ message: "กรุณาระบุวันเวลา สถานที่ และวิธีพบ" });
    return;
  }
  try {
    const { studentUserId } = params.data;
    if (!await canAccessStudent(Role.ADVISOR, advisorId, studentUserId)) {
      res.status(403).json({ message: "Forbidden" });
      return;
    }
    const student = await resolveStudent(studentUserId);
    if (!student) {
      res.status(404).json({ message: "ไม่พบข้อมูลนักศึกษา" });
      return;
    }
    await ensureAppointmentDayCurrent();
    const result = await createAdvisorAppointment(prisma, {
      ...body.data, advisorId, studentId: student.id, ipAddress: getRequestIpAddress(req),
    });
    if (!result.ok) {
      res.status(result.status).json({ message: result.message });
      return;
    }
    const when = body.data.scheduledAt.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });
    await notifyStudent({ id: student.id, email: student.email }, {
      actorUserId: advisorId,
      title: ADVISOR_APPOINTMENT_TOPIC,
      message: `${when} · ${body.data.scheduleLocation}${result.overlapsOther ? OVERLAPPING_APPOINTMENT_NOTE : ""}`,
      sourceType: "ConsultationRequest",
      sourceId: result.requestId,
    });
    res.status(201).json({ message: "นัดแล้ว ระบบแจ้งนักศึกษาให้แล้ว", requestId: result.requestId });
  } catch (error) {
    logger.error("Create advisor appointment error:", error);
    res.status(500).json({ message: "บันทึกนัดไม่สำเร็จ กรุณาลองใหม่" });
  }
};

export const createReferral = async (req: Request, res: Response): Promise<void> => {
  const advisorId = req.user?.userId;
  const advisorRoles = req.user?.roles ?? (req.user?.role ? [req.user.role] : []);
  if (!advisorId || !isAdvisorRole(advisorRoles)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const consultationParams = consultationRequestParamSchema.safeParse(req.params);
  const parsedParams = studentParamSchema.safeParse(req.params);
  if (!parsedParams.success && !consultationParams.success) {
    res.status(400).json({
      message: "Invalid student id",
      errors: parsedParams.error.flatten(),
    });
    return;
  }

  const parsedBody = createReferralSchema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsedBody.error.flatten(),
    });
    return;
  }

  try {
    const eligibleConsultation = consultationParams.success ? {
      id: consultationParams.data.requestId,
      teacherId: advisorId,
      teacherKind: CareTeacherKind.INSTRUCTOR,
      status: { in: [ConsultationRequestStatus.ACCEPTED, ConsultationRequestStatus.SCHEDULED] },
    } : null;
    const consultation = eligibleConsultation ? await prisma.consultationRequest.findFirst({
      where: eligibleConsultation,
      select: { studentId: true },
    }) : null;
    if (eligibleConsultation && !consultation) {
      res.status(404).json({ message: "ไม่พบคำขอปรึกษาที่ส่งต่อได้" });
      return;
    }
    const studentId = consultation?.studentId ?? (parsedParams.success ? parsedParams.data.studentUserId : "");
    if (!eligibleConsultation && !await canAccessStudent(Role.ADVISOR, advisorId, studentId)) {
      res.status(403).json({ message: "Forbidden" });
      return;
    }

    const student = await resolveStudent(studentId);
    if (!student) {
      res.status(404).json({ message: "ไม่พบข้อมูลนักศึกษา" });
      return;
    }

    const reason = parsedBody.data.reason.trim();
    const isUrgent = Boolean(parsedBody.data.isUrgent);

    let referral: {
      id: string;
      target: ReferralTarget;
      reason: string;
      isUrgent: boolean;
      status: ReferralStatus;
      createdAt: Date;
    } | null;
    let closedConsultations: Awaited<ReturnType<typeof closeConsultations>> = [];

    try {
      referral = await prisma.$transaction(
        async (tx) => {
          const source = eligibleConsultation ? await tx.consultationRequest.findFirst({
            where: eligibleConsultation, select: { id: true, scheduledAt: true },
          }) : null;
          if (eligibleConsultation && !source) return null;
          // ตรวจเคสซ้ำเฉพาะปลายทางเดียวกัน
          const openReferral = await tx.caseReferral.findFirst({
            where: {
              studentId: student.id,
              target: parsedBody.data.target,
              status: { in: blockingReferralStatuses(parsedBody.data.target) },
            },
            select: {
              id: true,
              status: true,
              target: true,
            },
            orderBy: { createdAt: "desc" },
          });

          if (openReferral) {
            const error = new Error(
              advisorReferralConflictMessage(openReferral.status, openReferral.target)
            );
            (error as Error & { code?: string }).code = "ACTIVE_REFERRAL";
            throw error;
          }

          const created = await tx.caseReferral.create({
            data: {
              studentId: student.id,
              advisorId,
              senderTeacherKind: await resolveReferralSenderKind(tx, advisorId),
              ...(eligibleConsultation ? { sourceType: "ConsultationRequest", sourceId: eligibleConsultation.id } : {}),
              target: parsedBody.data.target,
              reason,
              isUrgent,
            },
            select: {
              id: true,
              target: true,
              reason: true,
              isUrgent: true,
              status: true,
              createdAt: true,
            },
          });
          const now = new Date();
          // ทีมที่รับเรื่องเป็นผู้ติดตามต่อ อาจารย์จึงไม่ถูกเตือนตามวันเดิม
          if (!eligibleConsultation) await closeAdvisorFollowUps(tx, student.id, now);
          const closing = { actorUserId: advisorId, studentId: student.id, now, ipAddress: getRequestIpAddress(req) };
          await closeIncomingAlerts(tx, {
            ...closing, ids: parsedBody.data.closeAlertIds ?? [], note: `ส่งต่อให้${mapReferralTargetLabel(created.target)}แล้ว`,
          });
          // นัดที่ยังไม่ถึงเวลาต้องคงไว้ เพราะนักศึกษายังรอพบอาจารย์ตามนัด
          closedConsultations = source && !(source.scheduledAt && source.scheduledAt > now)
            ? await closeConsultations(tx, { ...closing, ids: [source.id], studentNote: REFERRED_CONSULTATION_NOTE, where: eligibleConsultation! })
            : [];
          return created;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) {
        res.status(409).json({ message: "มีการส่งต่อหรืออัปเดตเรื่องนี้แล้ว กรุณาตรวจสอบรายการก่อนลองใหม่" });
        return;
      }
      if (error instanceof MatterChangedError) {
        res.status(409).json({ message: error.message });
        return;
      }
      if (
        error instanceof Error &&
        (error as Error & { code?: string }).code === "ACTIVE_REFERRAL"
      ) {
        res.status(409).json({ message: error.message });
        return;
      }
      throw error;
    }

    if (!referral) {
      res.status(409).json({ message: "คำขอปรึกษานี้ส่งต่อไม่ได้แล้ว" });
      return;
    }

    await notifyReferralReceived({ ...referral, studentId: student.id }, advisorId);
    await notifyConsultationsClosed(advisorId, closedConsultations);

    await writeAuditLog({
      actorUserId: advisorId,
      action: "advisor.referral.create",
      entityType: "CaseReferral",
      entityId: referral.id,
      description: formatAuditMetadata({ op: "create_referral" }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(201).json({
      message: "ส่งต่อสำเร็จ",
      referral: {
        ...referral,
        reason: referral.target === ReferralTarget.STUDENT_DEVELOPMENT ? WELFARE_REFERRAL_LABEL : referral.reason,
      },
      advisorRole: "ADVISOR",
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      logger.error("Create referral prisma error", { code: error.code, err: error });
    } else {
      logger.error("Create referral error", error);
    }

    res.status(500).json({ message: "Failed to create referral" });
  }
};

export const createObservationSchema = z
  .object({
    studentId: z.string().trim().min(1),
    observedAt: z.string().trim().min(1),
    category: z.string().trim().min(1).max(120),
    details: z.string().trim().min(1).max(4000),
    severity: z.nativeEnum(BehaviorSeverity),
  })
  .strict();

/** ค้นหานิสิตสำหรับแจ้งข้อสังเกต — ไม่รวมนิสิตในสังกัดผู้แจ้ง */
export const searchObservationStudents = async (req: Request, res: Response): Promise<void> => {
  const advisorId = req.user?.userId;
  if (!advisorId || !isAdvisorRole(req.user?.roles ?? req.user?.role)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = listStudentsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid query", errors: parsed.error.flatten() });
    return;
  }

  try {
    const students = await searchStudentsForObservation(parsed.data.search, advisorId);
    res.status(200).json({ students });
  } catch (error) {
    logger.error("Search observation students error:", error);
    res.status(500).json({ message: "Failed to search students" });
  }
};

/** ประวัติข้อสังเกตที่ที่ปรึกษาคนนี้เป็นผู้แจ้ง */
export const listObservationRecords = async (req: Request, res: Response): Promise<void> => {
  const advisorId = req.user?.userId;
  if (!advisorId || !isAdvisorRole(req.user?.roles ?? req.user?.role)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    const records = await listReporterObservations(advisorId);
    res.status(200).json({ records });
  } catch (error) {
    logger.error("List observation records error:", error);
    res.status(500).json({ message: "Failed to list observation records" });
  }
};

/** แจ้งข้อสังเกตนิสิตของอาจารย์ท่านอื่น — สัญญาณเข้าที่ปรึกษาของนิสิตคนนั้น */
export const createObservationRecord = async (req: Request, res: Response): Promise<void> => {
  const advisorId = req.user?.userId;
  if (!advisorId || !isAdvisorRole(req.user?.roles ?? req.user?.role)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = createObservationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid payload", errors: parsed.error.flatten() });
    return;
  }

  try {
    const target = await assertObservationReportTarget(advisorId, parsed.data.studentId);
    if (!target.ok) {
      res.status(target.status).json({ message: target.message, code: target.code });
      return;
    }

    const observedAt = new Date(parsed.data.observedAt);
    if (Number.isNaN(observedAt.getTime())) {
      res.status(400).json({ message: "รูปแบบวันที่ไม่ถูกต้อง" });
      return;
    }

    const saved = await createStudentObservation({
      reporterUserId: advisorId,
      studentId: parsed.data.studentId,
      observedAt,
      category: parsed.data.category,
      details: parsed.data.details,
      severity: parsed.data.severity,
    });

    await writeAuditLog({
      actorUserId: advisorId,
      action: "advisor.observation.create",
      entityType: "BehaviorRecord",
      entityId: saved.behaviorRecord.id,
      description: formatAuditMetadata({ op: "observation_report" }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(201).json({
      message: observationSavedMessage(saved),
      behaviorRecord: saved.behaviorRecord,
      notifiedAdvisorCount: saved.notifiedAdvisorCount,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "OWN_ADVISEE_NOT_ALLOWED") {
      res.status(400).json({
        message:
          "ไม่สามารถแจ้งข้อสังเกตนักศึกษาในสังกัดตัวเองได้ — ใช้เมนูนี้สำหรับแจ้งนักศึกษาของอาจารย์ท่านอื่น",
        code: "OWN_ADVISEE_NOT_ALLOWED",
      });
      return;
    }
    logger.error("Create observation record error:", error);
    res.status(500).json({ message: "Failed to create observation record" });
  }
};
