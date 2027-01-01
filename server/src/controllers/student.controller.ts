import { escalationHours } from "../lib/escalation-config";
import { recordFollowUp } from "../lib/follow-up-notification";
import { ACTIVE_CONSULTATION_STATUSES } from "../lib/active-consultation";
import { openDueSpecialistRequests, specialistRoleWhere } from "../lib/specialist-request-escalation";
import {
  AlertPriority,
  AlertStatus,
  AlertType,
  AssessmentInstrument,
  CareTeacherKind,
  ConsultationOfferStatus,
  ConsultationPreferredChannel,
  ConsultationRequestStatus,
  MentalHealthAppointmentStatus,
  Prisma,
  ReferralStatus,
  ReferralTarget,
  Role,
} from "@prisma/client";
import { Request, Response } from "express";
import { z } from "zod";
import { ADVISOR_APPOINTMENT_TOPIC } from "../lib/advisor-appointment";
import { displayAccountImage, readAccountProfileMetadata } from "../lib/account-profile-storage";
import { writeAuditLog, getRequestIpAddress } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { consultationTeacherWhere } from "../lib/care-teacher";
import { listStudentCarePlanSteps } from "../lib/care-plan";
import { listStudentLearningPlans } from "../lib/learning-issues";
import {
  canStudentCancelConsultation,
  consultationChannelLabel,
  isStudentRequestChannel,
  studentRequestChannelOptions,
  type StudentRequestChannel,
} from "../lib/consultation-channels";
import {
  formatStudentCancelRequestNote,
  isStudentCancelReason,
} from "../lib/consultation-close";
import {
  mapConsultationScheduleOffer,
  pickLatestPendingOffer,
} from "../lib/consultation-schedule-offers";
import { buildStudentCounselingRequestEmail } from "../lib/email/messages";
import { serializeMentalHealthAppointment } from "../lib/mental-health-appointments";
import {
  mapMentalHealthScheduleOffer,
  pickLatestPendingMentalHealthOffer,
} from "../lib/mental-health-schedule-offers";
import { notifyManyUsers } from "../lib/notify-batch";
import { notifyUser } from "../lib/notify-user";
import { CONSULTATION_NOTICE_SOURCE, notifyStaffOfConsultation, sendConsultationRequestEmail } from "../lib/consultation-reminder";
import { notifyCareTeamOfRequest } from "../lib/student-development-request";
import { prisma } from "../lib/prisma";
import { requireHealthDataConsentForWrite, sendHealthDataConsentError } from "../lib/health-data-consent";
import { ensureAppointmentDayCurrent } from "../lib/appointment-lifecycle";
import { buildUserHasRoleWhere, hasAssignedRole } from "../lib/roles";
import {
  createScreeningAlerts,
  getRiskLevelForAssessment,
  shouldEscalateToAdvancedAssessment,
} from "../lib/screening";
import {
  ACTIVE_REFERRAL_STATUSES,
  SELECTED_SPECIALIST_REQUEST_LABEL,
  STUDENT_COUNSELING_SOURCE,
  createCounselingRequestSchema,
  findOpenAdvisorConsultation,
  blockingCounselingReferralWhere,
  findStudentConsultationConflict,
  planStudentCounselingRequest,
} from "../lib/student-counseling-request";
import { parseStudentContactPhones } from "../lib/student-contact-phones";
import { latestAdvisorAssignmentOrder } from "../lib/student-care";
import { formatStudentIdForResponse, getUserInitials } from "../lib/user-format";
import { logger } from "../lib/logger";

const assessmentAnswerSchema = z.object({
  questionCode: z.string().trim().min(1).max(40),
  questionText: z.string().trim().min(1).max(500),
  answerValue: z.string().trim().min(1).max(200),
});

export const submitAssessmentSchema = z
  .object({
    instrument: z.nativeEnum(AssessmentInstrument),
    answers: z.array(assessmentAnswerSchema).min(1).max(20),
  })
  .strict();

const updateStudentContactsSchema = z
  .object({
    phone: z.string().max(32).optional().default(""),
    guardianPhone: z.string().max(32).optional().default(""),
  })
  .strict();

const consultationTopics = [
  "การเรียนและผลการเรียน",
  "การฝึกปฏิบัติ/ขึ้นวอร์ด",
  "สุขภาพใจและความเครียด",
  "ทุนการศึกษาและค่าใช้จ่าย",
  "ความสัมพันธ์และครอบครัว",
  "การปรับตัวในมหาวิทยาลัย",
  "อื่น ๆ",
] as const;

const listConsultationTeachersQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  group: z.literal("instructors").optional(),
}).strict();

export const createConsultationRequestSchema = z
  .object({
    teacherId: z.string().trim().min(1),
    teacherKind: z.nativeEnum(CareTeacherKind).default(CareTeacherKind.ADVISOR),
    topic: z.enum(consultationTopics),
    preferredChannel: z
      .string()
      .trim()
      .refine(isStudentRequestChannel, { message: "เลือกได้เฉพาะออนไลน์หรือออนไซต์" })
      .default(ConsultationPreferredChannel.IN_PERSON),
    note: z.string().trim().max(1200).optional(),
  })
  .strict();

const consultationRequestParamSchema = z.object({
  requestId: z.string().trim().min(1),
});

const consultationTeacherRoleWhere = buildUserHasRoleWhere(Role.ADVISOR);

type ConsultationTeacherRecord = {
  id: string;
  name: string;
  employeeId: string | null;
  image: string | null;
  role: Role;
  additionalRoles: Role[];
};

const hasConsultationTeacherRole = (
  teacher: Pick<ConsultationTeacherRecord, "role" | "additionalRoles">,
  role: Role
): boolean => teacher.role === role || teacher.additionalRoles.includes(role);

const mapConsultationTeacher = (
  teacher: ConsultationTeacherRecord,
  isAssignedAdvisor: boolean
) => ({
  id: teacher.id,
  name: teacher.name,
  employeeId: teacher.employeeId,
  image: displayAccountImage(teacher.id, teacher.image),
  initials: getUserInitials(teacher.name, "อจ"),
  roleLabels: [
    hasConsultationTeacherRole(teacher, Role.ADVISOR) ? "อาจารย์ที่ปรึกษา" : null,
    hasConsultationTeacherRole(teacher, Role.INSTRUCTOR) ? "อาจารย์ผู้สอน" : null,
  ].filter(Boolean),
  isAssignedAdvisor,
});

type StudentConsultationOfferRecord = {
  id: string;
  proposedAt: Date;
  location: string;
  note: string | null;
  status: "PENDING" | "ACCEPTED" | "SUPERSEDED" | "CANCELLED";
  createdAt: Date;
  proposedById: string;
  proposedBy: { id: string; name: string };
};

type StudentConsultationRequestRecord = {
  id: string;
  studentId?: string;
  teacherKind?: CareTeacherKind | null;
  topic: string;
  preferredChannel: ConsultationPreferredChannel;
  note: string | null;
  status: string;
  advisorNote: string | null;
  scheduledAt: Date | null;
  scheduleLocation?: string | null;
  acceptedAt: Date | null;
  closedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  alertId: string | null;
  teacher: ConsultationTeacherRecord;
  scheduleOffers?: StudentConsultationOfferRecord[];
};

const consultationOfferSelect = {
  orderBy: { createdAt: "desc" as const },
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
};

const DASHBOARD_CONSULTATION_LIMIT = 10;
const dashboardConsultationSelect = {
  id: true,
  teacherKind: true,
  studentId: true,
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
  teacher: {
    select: {
      id: true,
      name: true,
      employeeId: true,
      image: true,
      role: true,
      additionalRoles: true,
    },
  },
  scheduleOffers: consultationOfferSelect,
} satisfies Prisma.ConsultationRequestSelect;

/** แปลงคำขอปรึกษาของนิสิต พร้อมข้อเสนอนัดที่รอตอบ */
const mapStudentConsultationRequest = (request: StudentConsultationRequestRecord) => {
  const studentId = request.studentId ?? "";
  const offers = (request.scheduleOffers ?? []).map((offer) =>
    mapConsultationScheduleOffer(offer, studentId, request.teacher.id)
  );
  const latestPendingOffer = pickLatestPendingOffer(offers);

  return {
    id: request.id,
    topic: request.topic,
    preferredChannel: request.preferredChannel,
    preferredChannelLabel: consultationChannelLabel(request.preferredChannel),
    note: request.note,
    status: request.status,
    advisorNote: request.advisorNote,
    scheduledAt: request.scheduledAt,
    scheduleLocation: request.scheduleLocation ?? null,
    acceptedAt: request.acceptedAt,
    closedAt: request.closedAt,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    alertId: request.alertId,
    teacher: request.teacherKind === CareTeacherKind.INSTRUCTOR
      ? { ...mapConsultationTeacher(request.teacher, false), employeeId: null, roleLabels: ["อาจารย์ผู้สอน"] }
      : mapConsultationTeacher(request.teacher, false),
    latestPendingOffer,
    scheduleOffers: offers,
  };
};

const answerValueScoreMap = new Map<string, number>([
  ["0", 0],
  ["1", 1],
  ["2", 2],
  ["3", 3],
  ["ไม่", 0],
  ["ไม่เลย", 0],
  ["ไม่มี", 0],
  ["ไม่มีเลย", 0],
  ["no", 0],
  ["none", 0],
  ["never", 0],
  ["เป็นบางวัน", 1],
  ["บางวัน", 1],
  ["several days", 1],
  ["เป็นบ่อย", 2],
  ["บ่อย", 2],
  ["มากกว่าครึ่ง", 2],
  ["more than half the days", 2],
  ["เป็นประจำ", 3],
  ["เกือบทุกวัน", 3],
  ["nearly every day", 3],
]);

const normalizeAnswerValue = (value: string): string =>
  value.trim().toLowerCase().replace(/\s+/g, " ");

const deriveAnswerScore = (answerValue: string): number | null => {
  const normalized = normalizeAnswerValue(answerValue);
  const numericValue = Number.parseInt(normalized, 10);

  if (/^\d+$/.test(normalized) && Number.isInteger(numericValue) && numericValue >= 0 && numericValue <= 3) {
    return numericValue;
  }

  return answerValueScoreMap.get(normalized) ?? null;
};

export const getStudentDashboard = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    await ensureAppointmentDayCurrent();
    await openDueSpecialistRequests(new Date(), { studentId: userId });
    const [
      student,
      latestAssessments,
      alerts,
      emergencyCases,
      advisorAssignments,
      consultationRequests,
      mentalHealthAppointments,
      mentalHealthAppointmentHistory,
      openCounselingReferral,
      learningPlans,
      carePlanSteps,
    ] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          studentId: true,
          email: true,
          studyYear: true,
          section: true,
        },
      }),
      prisma.studentAssessment.findMany({
        where: { studentId: userId },
        orderBy: { assessedAt: "desc" },
        take: 5,
        select: {
          id: true,
          instrument: true,
          totalScore: true,
          riskLevel: true,
          assessedAt: true,
        },
      }),
      prisma.alert.findMany({
        where: {
          recipientUserId: userId,
          status: AlertStatus.OPEN,
          type: { not: AlertType.CHAT_MESSAGE },
        },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
      prisma.emergencyCase.findMany({
        where: { studentId: userId },
        orderBy: { openedAt: "desc" },
        take: 5,
      }),
      prisma.studentAdvisorAssignment.findMany({
        where: {
          studentId: userId,
          isActive: true,
          advisor: { isActive: true, ...consultationTeacherRoleWhere },
        },
        orderBy: {
          assignedAt: "desc",
        },
        take: 5,
        select: {
          advisor: {
            select: {
              id: true,
              name: true,
              employeeId: true,
              image: true,
              role: true,
              additionalRoles: true,
            },
          },
        },
      }),
      prisma.consultationRequest.findMany({
        where: {
          studentId: userId,
        },
        orderBy: { updatedAt: "desc" },
        take: DASHBOARD_CONSULTATION_LIMIT,
        select: dashboardConsultationSelect,
      }),
      prisma.mentalHealthAppointment.findMany({
        where: {
          studentId: userId,
          status: MentalHealthAppointmentStatus.SCHEDULED,
        },
        orderBy: {
          scheduledAt: "asc",
        },
        take: 10,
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
      // แยกประวัติออกจากปฏิทินเพื่อไม่ให้นัดเก่าเบียดนัดถัดไป
      prisma.mentalHealthAppointment.findMany({
        where: { studentId: userId, status: { not: MentalHealthAppointmentStatus.SCHEDULED } },
        orderBy: { scheduledAt: "desc" },
        take: 10,
        select: {
          id: true, status: true, scheduledAt: true, updatedAt: true,
          mentalHealthUser: { select: { name: true } },
        },
      }),
      prisma.caseReferral.findFirst({
        where: blockingCounselingReferralWhere(userId),
        select: {
          id: true,
          status: true,
          reason: true,
          createdAt: true,
          advisorId: true,
          advisor: { select: { id: true, name: true } },
          studentRequestChannel: true,
          sourceType: true,
          acceptedBy: {
            select: {
              id: true,
              name: true,
            },
          },
          openedToTeamAt: true,
          requestedSpecialist: { select: { id: true, name: true } },
          mentalHealthScheduleOffers: {
            where: {
              status: ConsultationOfferStatus.PENDING,
            },
            orderBy: {
              createdAt: "desc",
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
        },
        orderBy: { updatedAt: "desc" },
      }),
      listStudentLearningPlans(userId),
      listStudentCarePlanSteps(prisma, userId),
    ]);

    // รายการข้างบนเรียงแบบเดียวกันอยู่แล้ว ค้นเพิ่มเฉพาะเมื่อยังมีคำขอเก่ากว่าที่ไม่ได้โหลดมา
    const listedOpen = consultationRequests.find(({ status }) => ACTIVE_CONSULTATION_STATUSES.includes(status));
    const openAdvisorConsultation = listedOpen
      ? { id: listedOpen.id, status: listedOpen.status }
      : consultationRequests.length < DASHBOARD_CONSULTATION_LIMIT ? null : await findOpenAdvisorConsultation(prisma, userId);
    if (openAdvisorConsultation && !consultationRequests.some(({ id }) => id === openAdvisorConsultation.id)) {
      const openRequest = await prisma.consultationRequest.findUnique({
        where: { id: openAdvisorConsultation.id, studentId: userId },
        select: dashboardConsultationSelect,
      });
      if (openRequest) consultationRequests.unshift(openRequest);
    }

    const mentalHealthScheduleOffers =
      openCounselingReferral?.mentalHealthScheduleOffers.map((offer) =>
        mapMentalHealthScheduleOffer(offer, userId)
      ) ?? [];

    // นัดพบจากงานพัฒนานักศึกษา แสดงในปฏิทินจนพ้นวันนัด
    const staffMeetings = await prisma.studentMeeting.findMany({
      where: { studentId: userId, cancelledAt: null, meetAt: { gt: new Date(Date.now() - 12 * 60 * 60 * 1000) } },
      orderBy: { meetAt: "asc" },
      take: 10,
      select: { id: true, meetAt: true, place: true },
    });

    res.status(200).json({
      staffMeetings: staffMeetings.map(({ id, meetAt, place }) => ({ id, scheduledAt: meetAt, location: place })),
      student: student
        ? {
            ...student,
            studentId: formatStudentIdForResponse(student.studentId),
            studyYear: student.studyYear ?? null,
            section: student.section ?? null,
          }
        : null,
      latestAssessments,
      alerts,
      emergencyCases,
      careTeam: advisorAssignments.map((assignment) =>
        mapConsultationTeacher(assignment.advisor, true)
      ),
      consultationRequests: consultationRequests.map(mapStudentConsultationRequest),
      mentalHealthAppointmentHistory: mentalHealthAppointmentHistory.map(({ mentalHealthUser, ...appointment }) => ({
        ...appointment,
        providerName: mentalHealthUser.name,
      })),
      mentalHealthAppointments: mentalHealthAppointments.map((appointment) => {
        const serialized = serializeMentalHealthAppointment(appointment);
        return {
          id: serialized.id,
          kind: "MENTAL_HEALTH" as const,
          scheduledAt: serialized.scheduledAt,
          location: serialized.location,
          note: serialized.note,
          providerName: serialized.providerName,
        };
      }),
      mentalHealthScheduleOffers,
      openAdvisorConsultation,
      learningPlans,
      carePlanSteps,
      openCounselingReferral: openCounselingReferral
        ? {
            id: openCounselingReferral.id,
            status: openCounselingReferral.status,
            /** ผู้ที่ส่งเรื่องให้ null = นักศึกษาขอเอง ไม่ส่งเหตุผลที่บุคลากรเขียน */
            sentBy: openCounselingReferral.sourceType === STUDENT_COUNSELING_SOURCE ? null : openCounselingReferral.advisor,
            createdAt: openCounselingReferral.createdAt,
            preferredChannel: openCounselingReferral.studentRequestChannel,
            provider: openCounselingReferral.acceptedBy ?? (openCounselingReferral.openedToTeamAt ? null : openCounselingReferral.requestedSpecialist),
            openedToTeamAt: openCounselingReferral.openedToTeamAt,
            canCancel: openCounselingReferral.advisorId === null || openCounselingReferral.sourceType === STUDENT_COUNSELING_SOURCE,
            latestPendingScheduleOffer:
              pickLatestPendingMentalHealthOffer(mentalHealthScheduleOffers),
            scheduleOffers: mentalHealthScheduleOffers,
          }
        : null,
      // นัดที่อาจารย์เป็นคนเริ่มไม่กั้นการขอพบผู้เชี่ยวชาญ ต้องตรงกับ findStudentConsultationConflict
      canRequestExpertCounseling: !openCounselingReferral && !consultationRequests.some(
        ({ status, topic }) => ACTIVE_CONSULTATION_STATUSES.includes(status) && topic !== ADVISOR_APPOINTMENT_TOPIC,
      ),
      nextRecommendedInstruments: [
        AssessmentInstrument.Q2,
        AssessmentInstrument.ST5,
      ],
    });
  } catch (error) {
    logger.error("student.dashboard_failed");
    res.status(500).json({ message: "Failed to fetch student dashboard" });
  }
};

export const submitAssessment = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = submitAssessmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsed.error.flatten(),
    });
    return;
  }

  const scoredAnswers = parsed.data.answers.map((answer) => {
    const score = deriveAnswerScore(answer.answerValue);

    if (score === null) {
      return null;
    }

    return {
      ...answer,
      score,
    };
  });

  if (scoredAnswers.some((answer) => answer === null)) {
    res.status(400).json({ message: "Invalid assessment answer value" });
    return;
  }

  const trustedAnswers = scoredAnswers as Array<z.infer<typeof assessmentAnswerSchema> & { score: number }>;

  try {
    const totalScore = trustedAnswers.reduce((sum, answer) => sum + answer.score, 0);
    const riskLevel = getRiskLevelForAssessment(parsed.data.instrument, totalScore);

    const { assessment, sendEmail } = await prisma.$transaction(async (tx) => {
      await requireHealthDataConsentForWrite(tx, userId);
      const assessment = await tx.studentAssessment.create({
        data: {
          studentId: userId,
          instrument: parsed.data.instrument,
          totalScore,
          riskLevel,
          assessedAt: new Date(),
          answers: {
            create: trustedAnswers.map((answer) => ({
              questionCode: answer.questionCode,
              questionText: answer.questionText,
              answerValue: answer.answerValue,
              score: answer.score,
            })),
          },
        },
        include: {
          answers: true,
        },
      });
      const sendEmail = await createScreeningAlerts(tx, assessment.id, userId, totalScore, parsed.data.instrument);
      return { assessment, sendEmail };
    });

    void sendEmail?.().catch(() => logger.error("screening.email_failed"));
    await writeAuditLog({
      actorUserId: userId,
      action: "student.assessment.submit",
      entityType: "StudentAssessment",
      entityId: assessment.id,
      description: formatAuditMetadata({
        instrument: parsed.data.instrument,
      }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(201).json({
      message: "บันทึกแบบประเมินสำเร็จ",
      assessment,
      nextStep: shouldEscalateToAdvancedAssessment(parsed.data.instrument, totalScore)
        ? {
            requiresAdvancedAssessment: true,
            recommendedInstruments: [AssessmentInstrument.Q9, AssessmentInstrument.Q8],
          }
        : {
            requiresAdvancedAssessment: false,
            recommendedInstruments: [],
          },
    });
  } catch (error) {
    if (sendHealthDataConsentError(error, res)) return;
    logger.error("student.assessment_failed");
    res.status(500).json({ message: "Failed to submit assessment" });
  }
};

export const listConsultationTeachers = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsedQuery = listConsultationTeachersQuerySchema.safeParse(req.query);
  if (!parsedQuery.success) {
    res.status(400).json({
      message: "Invalid query",
      errors: parsedQuery.error.flatten(),
    });
    return;
  }

  const search = parsedQuery.data.search?.trim();

  try {
    const searchFilter = search ? { name: { contains: search, mode: "insensitive" as const } } : {};
    if (parsedQuery.data.group === "instructors") {
      const instructors = await prisma.user.findMany({
        where: { AND: [consultationTeacherWhere(userId, CareTeacherKind.INSTRUCTOR), searchFilter] },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: 30,
        select: { id: true, name: true, image: true },
      });
      res.json({ instructors: instructors.map((teacher) => ({
        id: teacher.id, name: teacher.name, image: displayAccountImage(teacher.id, teacher.image),
      })) });
      return;
    }
    const [teachers, specialists] = await Promise.all([
      prisma.user.findMany({
        where: { AND: [consultationTeacherWhere(userId, CareTeacherKind.ADVISOR), searchFilter] },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, name: true, employeeId: true, image: true, role: true, additionalRoles: true, officeRoom: true },
      }),
      prisma.user.findMany({
        where: { AND: [specialistRoleWhere, searchFilter] },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, name: true, image: true, officeRoom: true },
      }),
    ]);

    const contactPhone = async (provider: Pick<ConsultationTeacherRecord, "id" | "image">) =>
      (await readAccountProfileMetadata(provider.id, provider.image)).phone;
    const [advisorCards, specialistCards] = await Promise.all([
      Promise.all(teachers.map(async (teacher) => ({
        ...mapConsultationTeacher(teacher, true),
        phone: await contactPhone(teacher),
        officeRoom: teacher.officeRoom,
      }))),
      Promise.all(specialists.map(async (specialist) => ({
        id: specialist.id,
        name: specialist.name,
        image: displayAccountImage(specialist.id, specialist.image),
        phone: await contactPhone(specialist),
        officeRoom: specialist.officeRoom,
      }))),
    ]);
    res.status(200).json({
      teachers: advisorCards,
      specialists: specialistCards,
      specialistRequestEscalationHours: escalationHours().specialist,
      topics: consultationTopics,
      preferredChannels: studentRequestChannelOptions(),
    });
  } catch (error) {
    logger.error("List consultation teachers error:", error);
    res.status(500).json({ message: "Failed to list consultation teachers" });
  }
};

export const listConsultationRequests = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    await ensureAppointmentDayCurrent();
    const requests = await prisma.consultationRequest.findMany({
      where: {
        studentId: userId,
      },
      orderBy: {
        createdAt: "desc",
      },
      take: 100,
      select: {
        id: true,
        teacherKind: true,
        studentId: true,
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
        teacher: {
          select: {
            id: true,
            name: true,
            employeeId: true,
            image: true,
            role: true,
            additionalRoles: true,
          },
        },
        scheduleOffers: consultationOfferSelect,
      },
    });

    res.status(200).json({
      requests: requests.map(mapStudentConsultationRequest),
    });
  } catch (error) {
    logger.error("List consultation requests error:", error);
    res.status(500).json({ message: "Failed to list consultation requests" });
  }
};

export const createConsultationRequest = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = createConsultationRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsed.error.flatten(),
    });
    return;
  }

  try {
    await ensureAppointmentDayCurrent();
    const [student, teacher] = await Promise.all([
      prisma.user.findUnique({
        where: {
          id: userId,
        },
        select: {
          id: true,
          name: true,
          studentId: true,
        },
      }),
      prisma.user.findFirst({
        where: {
          id: parsed.data.teacherId,
          ...consultationTeacherWhere(userId, parsed.data.teacherKind),
        },
        select: {
          id: true,
          name: true,
          email: true,
          employeeId: true,
          image: true,
          role: true,
          additionalRoles: true,
        },
      }),
    ]);

    if (!student) {
      res.status(404).json({ message: "ไม่พบข้อมูลนักศึกษา" });
      return;
    }

    if (!teacher) {
      res.status(404).json({ message: "ไม่พบอาจารย์ที่เลือก หรือบัญชีอาจารย์ไม่พร้อมใช้งาน" });
      return;
    }

    const note = parsed.data.note?.trim();
    const preferredChannelLabel = consultationChannelLabel(
      parsed.data.preferredChannel as ConsultationPreferredChannel
    );
    const message = [
      `นักศึกษา: ${student.name}${student.studentId ? ` (${formatStudentIdForResponse(student.studentId)})` : ""}`,
      `ประเด็นที่ต้องการปรึกษา: ${parsed.data.topic}`,
      `ช่องทางที่สะดวก: ${preferredChannelLabel}`,
      note ? `รายละเอียดเพิ่มเติม: ${note}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    await openDueSpecialistRequests(new Date(), { studentId: userId });
    const outcome = await prisma.$transaction(async (tx) => {
      // ล็อกแถวบัญชีนิสิตก่อนตรวจคำขอ เพื่อให้คำขอพร้อมกันเห็นผลที่บันทึกแล้ว
      await requireHealthDataConsentForWrite(tx, userId);
      const eligibleTeacher = await tx.user.findFirst({
        where: { id: teacher.id, ...consultationTeacherWhere(userId, parsed.data.teacherKind) },
        select: { id: true },
      });
      if (!eligibleTeacher) return { kind: "unassigned" } as const;
      const conflict = await findStudentConsultationConflict(tx, userId, "advisor");
      if (conflict) return { kind: "conflict", conflict } as const;

      const request = await tx.consultationRequest.create({
        data: {
          studentId: userId,
          teacherId: teacher.id,
          teacherKind: parsed.data.teacherKind,
          topic: parsed.data.topic,
          preferredChannel: parsed.data.preferredChannel,
          note: note || null,
        },
        select: {
          id: true,
        },
      });

      const alert = await tx.alert.create({
        data: {
          recipientUserId: teacher.id,
          actorUserId: userId,
          studentId: userId,
          type: AlertType.ADVISOR_FOLLOW_UP,
          priority: AlertPriority.MEDIUM,
          title: "นักศึกษาขอรับคำปรึกษา",
          message,
          sourceType: "ConsultationRequest",
          sourceId: request.id,
        },
        select: {
          id: true,
        },
      });

      const consultationRequest = await tx.consultationRequest.update({
        where: {
          id: request.id,
        },
        data: {
          alertId: alert.id,
        },
        select: {
          id: true,
          teacherKind: true,
          studentId: true,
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
          teacher: {
            select: {
              id: true,
              name: true,
              employeeId: true,
              image: true,
              role: true,
              additionalRoles: true,
            },
          },
          scheduleOffers: consultationOfferSelect,
        },
      });
      await writeAuditLog({
        actorUserId: userId,
        action: "student.consultation-request.create",
        entityType: "ConsultationRequest",
        entityId: consultationRequest.id,
        description: formatAuditMetadata({ teacherId: teacher.id, channel: parsed.data.preferredChannel }),
        ipAddress: getRequestIpAddress(req),
      }, tx);
      const requester = { id: userId, name: student.name };
      const staff = await notifyStaffOfConsultation(tx, { id: request.id, student: requester, teacher });
      const sendSpecialists = await notifyCareTeamOfRequest(tx, {
        requestId: request.id, student: requester, requested: "อาจารย์", exceptIds: [teacher.id, ...staff.staffIds], parties: ["SPECIALIST"],
      });
      return { kind: "created", consultationRequest, sends: [staff.send, sendSpecialists] } as const;
    }, { timeout: 15000 });

    if (outcome.kind === "unassigned") {
      res.status(404).json({ message: "อาจารย์คนนี้ไม่ได้อยู่ในรายชื่อที่ปรึกษาของคุณแล้ว" });
      return;
    }
    if (outcome.kind === "conflict") {
      res.status(409).json(outcome.conflict);
      return;
    }
    const { consultationRequest } = outcome;
    sendConsultationRequestEmail(teacher);
    for (const send of outcome.sends) void send().catch(() => logger.error("consultation.staff_email_failed"));

    res.status(201).json({
      message: "ส่งคำขอรับคำปรึกษาสำเร็จ",
      request: mapStudentConsultationRequest(consultationRequest),
    });
  } catch (error) {
    if (sendHealthDataConsentError(error, res)) return;
    logger.error("Create consultation request error:", error);
    res.status(500).json({ message: "Failed to create consultation request" });
  }
};

const cancelConsultationBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(200),
  })
  .strict();

/** นิสิตยกเลิกคำขอหรือนัดของตนและปิดการแจ้งเตือนเดิมทันที */
export const cancelConsultationRequest = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsedParams = consultationRequestParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    res.status(400).json({ message: "Invalid consultation request id" });
    return;
  }

  const parsedBody = cancelConsultationBodySchema.safeParse(req.body ?? {});
  if (!parsedBody.success) {
    res.status(400).json({ message: "กรุณาเลือกเหตุผลในการยกเลิก", code: "CANCEL_REASON_REQUIRED" });
    return;
  }

  if (!isStudentCancelReason(parsedBody.data.reason)) {
    res.status(400).json({ message: "เหตุผลไม่ถูกต้อง", code: "CANCEL_REASON_INVALID" });
    return;
  }

  const cancelNote = formatStudentCancelRequestNote(parsedBody.data.reason);

  try {
    await ensureAppointmentDayCurrent();
    const existing = await prisma.consultationRequest.findFirst({
      where: {
        id: parsedParams.data.requestId,
        studentId: userId,
      },
      select: {
        id: true,
        status: true,
        scheduledAt: true,
        teacherId: true,
        topic: true,
        alertId: true,
        teacher: { select: { id: true, name: true, email: true } },
        student: { select: { id: true, name: true } },
      },
    });

    if (!existing) {
      res.status(404).json({ message: "ไม่พบคำขอปรึกษา" });
      return;
    }

    const now = new Date();
    const cancelAppointment = existing.status === ConsultationRequestStatus.SCHEDULED;
    if (!cancelAppointment && !canStudentCancelConsultation(existing.status)) {
      res.status(400).json({
        message: "ไม่สามารถยกเลิกเคสนี้ได้",
        code: "CANCEL_NOT_ALLOWED",
      });
      return;
    }

    const noticeTitle = cancelAppointment ? "นักศึกษายกเลิกนัดหมาย" : "นักศึกษายกเลิกคำขอปรึกษา";
    const updated = await prisma.$transaction(async (tx) => {
      const claimed = await tx.consultationRequest.updateMany({
        where: { id: existing.id, studentId: userId, status: existing.status, scheduledAt: existing.scheduledAt },
        data: {
          status: ConsultationRequestStatus.CANCELLED,
          closedAt: now,
          advisorNote: cancelNote,
        },
      });
      if (!claimed.count) return null;

      await tx.consultationScheduleOffer.updateMany({
        where: {
          requestId: existing.id,
          status: ConsultationOfferStatus.PENDING,
        },
        data: { status: ConsultationOfferStatus.CANCELLED },
      });

      if (existing.alertId) {
        await tx.alert.updateMany({
          where: { id: existing.alertId, recipientUserId: existing.teacherId },
          data: { status: AlertStatus.CLOSED, closedAt: now },
        });
      }

      await notifyUser({
        tx,
        recipientUserId: existing.teacher.id,
        channels: { inApp: true },
        alert: {
          actorUserId: userId,
          studentId: userId,
          type: AlertType.ADVISOR_FOLLOW_UP,
          priority: AlertPriority.MEDIUM,
          title: noticeTitle,
          message: `${existing.student.name} ${cancelAppointment ? "ยกเลิกนัด" : "ยกเลิกคำขอปรึกษา"} เรื่อง "${existing.topic}" — ${parsedBody.data.reason}`,
          sourceType: "ConsultationRequest",
          sourceId: existing.id,
        },
      });
      await writeAuditLog({
        actorUserId: userId,
        action: cancelAppointment ? "student.consultation-request.cancel-appointment" : "student.consultation-request.cancel-request",
        entityType: "ConsultationRequest",
        entityId: existing.id,
        description: formatAuditMetadata({ reasonCode: parsedBody.data.reason }),
        ipAddress: getRequestIpAddress(req),
      }, tx);

      return tx.consultationRequest.findUniqueOrThrow({
        where: { id: existing.id },
        select: {
          id: true,
          studentId: true,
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
          teacher: {
            select: {
              id: true,
              name: true,
              employeeId: true,
              image: true,
              role: true,
              additionalRoles: true,
            },
          },
          scheduleOffers: consultationOfferSelect,
        },
      });
    });

    if (!updated) {
      res.status(409).json({ message: "สถานะนัดเปลี่ยนแล้ว กรุณาโหลดข้อมูลล่าสุด", code: "CONSULTATION_CHANGED" });
      return;
    }

    await notifyUser({
      recipientUserId: existing.teacher.id,
      recipientEmail: existing.teacher.email,
      channels: { inApp: false, email: Boolean(existing.teacher.email) },
      email: {
        subject: `NuCare: ${noticeTitle}`,
        text: `เรียน ${existing.teacher.name}\n\nนักศึกษา ${existing.student.name} ${cancelAppointment ? "ยกเลิกนัดหมาย" : "ยกเลิกคำขอปรึกษา"} เรื่อง "${existing.topic}"\nเหตุผล: ${parsedBody.data.reason}\n\nดูประวัติได้ใน NuCare`,
      },
    }).catch(() => {
      logger.warn("[consultation] cancellation email failed");
    });

    res.status(200).json({
      message: cancelAppointment ? "ยกเลิกนัดแล้ว" : "ยกเลิกคำขอแล้ว",
      request: mapStudentConsultationRequest(updated),
    });
  } catch (error) {
    logger.error("Cancel consultation request error:", error);
    res.status(500).json({ message: "Failed to cancel consultation request" });
  }
};

/** ให้นิสิตยกเลิกเฉพาะนัดสุขภาพจิตของตน และแจ้งผู้ดูแลเจ้าของนัด */
export const cancelStudentMentalHealthAppointment = async (req: Request, res: Response): Promise<void> => {
  const studentId = req.user?.userId;
  if (!studentId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const params = z.object({ appointmentId: z.string().trim().min(1).max(100) }).safeParse(req.params);
  if (!params.success || !z.object({}).strict().safeParse(req.body ?? {}).success) {
    res.status(400).json({ message: "ข้อมูลนัดไม่ถูกต้อง" });
    return;
  }
  try {
    await ensureAppointmentDayCurrent();
    const now = new Date();
    const sendEmail = await prisma.$transaction(async (tx) => {
      const [appointment] = await tx.mentalHealthAppointment.updateManyAndReturn({
        where: { id: params.data.appointmentId, studentId, status: MentalHealthAppointmentStatus.SCHEDULED, scheduledAt: { gt: now } },
        data: { status: MentalHealthAppointmentStatus.CANCELLED, cancelledAt: now },
        select: {
          id: true, scheduledAt: true, student: { select: { name: true } },
          mentalHealthUser: { select: { id: true, email: true } },
        },
      });
      if (!appointment) return null;
      // แจ้งเตือนเรื่องนัดนี้ที่นิสิตยังไม่อ่านไม่มีผลแล้ว
      await tx.alert.updateMany({
        where: {
          recipientUserId: studentId, status: AlertStatus.OPEN, sourceType: "MentalHealthAppointment", sourceId: appointment.id,
        },
        data: { status: AlertStatus.CLOSED, closedAt: now },
      });
      const when = appointment.scheduledAt.toLocaleString("th-TH", {
        dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok",
      });
      const send = await recordFollowUp(tx, [appointment.mentalHealthUser], {
        actorUserId: studentId, studentId, type: AlertType.ADVISOR_FOLLOW_UP,
        title: "นักศึกษายกเลิกนัดหมาย", message: `${appointment.student.name} ยกเลิกนัด ${when} เคสยังเปิดอยู่ นัดใหม่ได้จากเคส`,
        sourceType: "MentalHealthAppointment", sourceId: appointment.id,
      }, { subject: "[NUCare] มีการยกเลิกนัดหมาย", text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูรายละเอียด" });
      await writeAuditLog({ actorUserId: studentId, action: "student.mental-health-appointment.cancel", entityType: "MentalHealthAppointment",
        entityId: appointment.id, description: formatAuditMetadata({ op: "cancel" }), ipAddress: getRequestIpAddress(req) }, tx);
      return send;
    });
    if (!sendEmail) {
      res.status(404).json({ message: "ไม่พบนัดที่ยกเลิกได้" });
      return;
    }
    void sendEmail().catch(() => logger.error("appointment.cancel_email_failed"));
    res.status(200).json({ message: "ยกเลิกนัดแล้ว" });
  } catch {
    res.status(500).json({ message: "ไม่สามารถยกเลิกนัดได้" });
  }
};

/** ยกเลิกเคสผู้เชี่ยวชาญที่นิสิตส่งเองและปิดนัดที่ผูกกับเคสในธุรกรรมเดียว */
export const cancelStudentCounselingRequest = async (req: Request, res: Response): Promise<void> => {
  const studentId = req.user?.userId;
  if (!studentId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const params = z.object({ referralId: z.string().trim().min(1).max(100) }).safeParse(req.params);
  if (!params.success || !z.object({}).strict().safeParse(req.body ?? {}).success) {
    res.status(400).json({ message: "ข้อมูลคำขอปรึกษาไม่ถูกต้อง" });
    return;
  }

  const { referralId } = params.data;
  try {
    await ensureAppointmentDayCurrent();
    const closed = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${studentId} FOR UPDATE`;
      const [referral] = await tx.caseReferral.updateManyAndReturn({
        where: {
          id: referralId,
          studentId,
          target: ReferralTarget.COUNSELING_CENTER,
          status: { in: ACTIVE_REFERRAL_STATUSES },
          OR: [{ advisorId: null }, { sourceType: STUDENT_COUNSELING_SOURCE }],
        },
        data: { status: ReferralStatus.CLOSED, closedReason: "นักศึกษายกเลิกคำขอปรึกษา" },
        select: { acceptedByUserId: true, requestedSpecialistId: true, openedToTeamAt: true },
      });
      if (!referral) return false;

      const now = new Date();
      await tx.mentalHealthAppointment.updateMany({
        where: { referralId, studentId, status: MentalHealthAppointmentStatus.SCHEDULED },
        data: { status: MentalHealthAppointmentStatus.CANCELLED, cancelledAt: now },
      });
      await tx.alert.updateMany({
        where: {
          sourceId: referralId,
          OR: [{ sourceType: "CaseReferral", type: AlertType.REFERRAL_RECEIVED }, { sourceType: CONSULTATION_NOTICE_SOURCE }],
          status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] },
        },
        data: { status: AlertStatus.CLOSED, closedAt: now },
      });
      const providerId = referral.acceptedByUserId ?? (referral.openedToTeamAt ? null : referral.requestedSpecialistId);
      if (providerId) {
        await notifyUser({
          tx,
          recipientUserId: providerId,
          channels: { inApp: true },
          alert: {
            actorUserId: studentId,
            studentId,
            type: AlertType.ADVISOR_FOLLOW_UP,
            title: "นักศึกษายกเลิกเคสปรึกษา",
            message: "เคสปรึกษาถูกปิดและนัดหมายของเคสนี้ถูกยกเลิกแล้ว",
            sourceType: "CaseReferral",
            sourceId: referralId,
          },
        });
      }
      await writeAuditLog({
        actorUserId: studentId,
        action: "student.counseling-request.cancel",
        entityType: "CaseReferral",
        entityId: referralId,
        description: formatAuditMetadata({ op: "cancel" }),
        ipAddress: getRequestIpAddress(req),
      }, tx);
      return true;
    }, { timeout: 15000 });
    if (!closed) {
      res.status(404).json({ message: "ไม่พบเคสปรึกษาที่คุณยกเลิกได้" });
      return;
    }
    res.status(200).json({ message: "ยกเลิกเคสปรึกษาแล้ว" });
  } catch (error) {
    logger.error("Cancel student counseling request failed", {
      code: error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined,
    });
    res.status(500).json({ message: "ไม่สามารถยกเลิกเคสปรึกษาได้" });
  }
};

/** บันทึกคำขอถึงผู้เชี่ยวชาญที่เลือกและส่งอีเมลหลัง commit */
async function requestSelectedSpecialist(
  req: Request,
  res: Response,
  studentId: string,
  { specialistId, note, preferredChannel }: { specialistId: string; note?: string; preferredChannel?: StudentRequestChannel },
): Promise<void> {
  const result = await prisma.$transaction(async (tx) => {
    await requireHealthDataConsentForWrite(tx, studentId);
    const student = await tx.user.findUnique({
      where: { id: studentId, isActive: true },
      select: { id: true, name: true },
    });
    if (!student) return { kind: "missing" } as const;

    const specialist = await tx.user.findFirst({
      where: { id: specialistId, ...specialistRoleWhere },
      select: { id: true, name: true, email: true },
    });
    if (!specialist) return { kind: "unavailable" } as const;

    const conflict = await findStudentConsultationConflict(tx, student.id, "specialist");
    if (conflict) return { kind: "conflict", conflict } as const;

    const title = SELECTED_SPECIALIST_REQUEST_LABEL;
    const referral = await tx.caseReferral.create({
      data: {
        studentId: student.id,
        requestedSpecialistId: specialist.id,
        sourceType: STUDENT_COUNSELING_SOURCE,
        target: ReferralTarget.COUNSELING_CENTER,
        status: ReferralStatus.PENDING,
        reason: title,
        studentRequestNote: note || null,
        studentRequestChannel: preferredChannel,
      },
      select: { id: true, status: true, reason: true, createdAt: true },
    });
    const sendEmail = await recordFollowUp(tx, [specialist], {
      actorUserId: student.id,
      studentId: student.id,
      type: AlertType.REFERRAL_RECEIVED,
      title,
      message: "กรุณาเข้าสู่ระบบ NUCare เพื่อตรวจสอบคำขอปรึกษา",
      sourceType: "CaseReferral",
      sourceId: referral.id,
    });
    const sendNotice = await notifyCareTeamOfRequest(tx, {
      requestId: referral.id, student, requested: "ผู้เชี่ยวชาญ", exceptIds: [specialist.id], parties: ["ADVISOR", "STUDENT_DEVELOPMENT"],
    });
    await writeAuditLog({
      actorUserId: student.id,
      action: "student.counseling-request.create",
      entityType: "CaseReferral",
      entityId: referral.id,
      description: formatAuditMetadata({ op: "counseling_request" }),
      ipAddress: getRequestIpAddress(req),
    }, tx);
    const provider = { id: specialist.id, name: specialist.name };
    return {
      kind: "created", sendEmail, sendNotice,
      referral: { ...referral, preferredChannel: preferredChannel ?? null, provider, canCancel: true },
    } as const;
  }, { timeout: 15000 });

  if (result.kind === "missing" || result.kind === "unavailable") {
    res.status(404).json({
      message: result.kind === "missing" ? "ไม่พบข้อมูลนักศึกษา" : "ผู้เชี่ยวชาญที่เลือกไม่พร้อมรับคำขอแล้ว",
    });
    return;
  }
  if (result.kind === "conflict") {
    res.status(409).json(result.conflict);
    return;
  }

  for (const send of [result.sendEmail, result.sendNotice]) void send().catch(() => logger.error("specialist_request.email_failed"));
  res.status(201).json({ message: "ส่งคำขอปรึกษาแล้ว", referral: result.referral });
}

/** นิสิตขอนัดผู้เชี่ยวชาญสุขภาพจิต — สร้างคิว COUNSELING_CENTER ให้ทีม MH รับเคส */
export const createStudentCounselingRequest = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = createCounselingRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsed.error.flatten(),
    });
    return;
  }

  try {
    await ensureAppointmentDayCurrent();
    await openDueSpecialistRequests(new Date(), { studentId: userId });
    const { specialistId, preferredChannel } = parsed.data;
    if (specialistId) {
      await requestSelectedSpecialist(req, res, userId, { specialistId, note: parsed.data.note, preferredChannel });
      return;
    }

    const [student, assignment] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, studentId: true },
      }),
      prisma.studentAdvisorAssignment.findFirst({
        where: { studentId: userId, isActive: true },
        orderBy: latestAdvisorAssignmentOrder,
        select: { advisorId: true },
      }),
    ]);

    if (!student) {
      res.status(404).json({ message: "ไม่พบข้อมูลนักศึกษา" });
      return;
    }

    const note = parsed.data.note?.trim() || null;
    const plan = planStudentCounselingRequest({
      assignedAdvisorId: assignment?.advisorId ?? null,
      hasActiveCounselingReferral: false,
      note,
    });

    if (plan.action === "reject") {
      res.status(400).json({
        message: plan.message,
        code: plan.reason.toUpperCase(),
      });
      return;
    }

    const outcome = await prisma.$transaction(async (tx) => {
      await requireHealthDataConsentForWrite(tx, userId);
      const conflict = await findStudentConsultationConflict(tx, userId, "specialist");
      if (conflict) return { kind: "conflict", conflict } as const;
      const referral = await tx.caseReferral.create({
        data: {
          studentId: userId,
          // ข้อความของนักศึกษาอยู่ใน studentRequestNote ซึ่งเห็นเฉพาะทีมสุขภาพจิต ที่ปรึกษารู้เพียงว่าขอนัด
          sourceType: STUDENT_COUNSELING_SOURCE,
          target: ReferralTarget.COUNSELING_CENTER,
          reason: SELECTED_SPECIALIST_REQUEST_LABEL,
          studentRequestNote: note || null,
          isUrgent: plan.isUrgent,
          status: ReferralStatus.PENDING,
        },
        select: { id: true, reason: true, status: true, createdAt: true },
      });
      const sendNotice = await notifyCareTeamOfRequest(tx, {
        requestId: referral.id, student, requested: "ผู้เชี่ยวชาญ", exceptIds: [], parties: ["ADVISOR", "STUDENT_DEVELOPMENT"],
      });
      return { kind: "created", referral, sendNotice } as const;
    }, { timeout: 15000 });
    if (outcome.kind === "conflict") {
      res.status(409).json(outcome.conflict);
      return;
    }
    const { referral } = outcome;
    void outcome.sendNotice().catch(() => logger.error("specialist_request.email_failed"));

    const mentalHealthUsers = await prisma.user.findMany({
      where: specialistRoleWhere,
      select: { id: true, email: true },
    });

    const emailCopy = buildStudentCounselingRequestEmail({
      studentName: student.name,
      studentIdLabel: formatStudentIdForResponse(student.studentId),
      note,
    });

    await notifyManyUsers({
      recipients: mentalHealthUsers.map((mhUser) => ({
        userId: mhUser.id,
        email: mhUser.email,
      })),
      channels: { inApp: true, email: true },
      alert: {
        actorUserId: userId,
        studentId: userId,
        type: AlertType.REFERRAL_RECEIVED,
        priority: AlertPriority.HIGH,
        title: "นักศึกษาขอนัดผู้เชี่ยวชาญสุขภาพจิต",
        message: plan.reason,
        sourceType: "CaseReferral",
        sourceId: referral.id,
      },
      email: emailCopy,
    });

    await writeAuditLog({
      actorUserId: userId,
      action: "student.counseling-request.create",
      entityType: "CaseReferral",
      entityId: referral.id,
      description: formatAuditMetadata({ op: "counseling_request" }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(201).json({
      message: "ส่งคำขอพบผู้เชี่ยวชาญแล้ว ทีมสุขภาพจิตจะติดต่อนัดหมาย",
      referral,
      notifiedCount: mentalHealthUsers.length,
    });
  } catch (error) {
    if (sendHealthDataConsentError(error, res)) return;
    logger.error("student.counseling_request_failed");
    res.status(500).json({ message: "Failed to create counseling request" });
  }
};

/** นิสิตอัปเดตเบอร์โทรตัวเองและผู้ปกครองเท่านั้น — ห้ามแก้ฟิลด์อื่นผ่าน endpoint นี้ */
export const updateStudentContacts = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = updateStudentContactsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      message: "ข้อมูลไม่ถูกต้อง",
      errors: parsed.error.flatten(),
    });
    return;
  }

  const phones = parseStudentContactPhones(parsed.data);
  if (!phones.ok) {
    res.status(400).json({ message: phones.message });
    return;
  }

  try {
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        phone: phones.value.phone,
        guardianPhone: phones.value.guardianPhone,
      },
      select: {
        id: true,
        phone: true,
        guardianPhone: true,
        updatedAt: true,
      },
    });

    await writeAuditLog({
      actorUserId: userId,
      action: "student.contacts.update",
      entityType: "User",
      entityId: userId,
      description: formatAuditMetadata({
        phone: updated.phone ? "set" : "cleared",
        guardianPhone: updated.guardianPhone ? "set" : "cleared",
      }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      message: "บันทึกเบอร์ติดต่อแล้ว",
      contacts: {
        phone: updated.phone,
        guardianPhone: updated.guardianPhone,
        updatedAt: updated.updatedAt,
      },
    });
  } catch (error) {
    logger.error("Update student contacts error:", error);
    res.status(500).json({ message: "ไม่สามารถบันทึกเบอร์ติดต่อได้" });
  }
};
