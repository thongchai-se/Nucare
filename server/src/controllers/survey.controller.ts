import {
  Prisma,
  RiskLevel,
  Role,
  SurveyAudienceType,
  SurveyFrequency,
  SurveyInstrumentCode,
  SurveyQuestionType,
  SurveyScheduleUnit,
  SurveyStatus,
  SurveyWaveKind,
  SurveyWaveStatus,
  WellnessTrendSignalCode,
} from "@prisma/client";
import { Request, Response } from "express";
import { z } from "zod";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { formatAuditMetadata } from "../lib/audit-metadata";
import { describeHealthConsent, latestHealthConsent } from "../lib/health-data-consent";
import { resolveFormValidationMessage } from "../lib/http-error-message";
import { prisma } from "../lib/prisma";
import { requireHealthDataConsentForWrite, sendHealthDataConsentError } from "../lib/health-data-consent";
import { readStudentAnnouncement, toStudentAnnouncementDto } from "../lib/site-announcements";
import { getOrCreateSiteSettings } from "../lib/site-settings";
import { createSurveyScreeningAlerts } from "../lib/screening";
import { adminRetainedAnswerWhere, buildRetainedSurveyAnswer, CARE_TEAM_ANSWER_AUDIENCE, EXECUTIVE_ANSWER_AUDIENCE, listRetainedSurveyAnswers, retainedAnswerSelect, serializeRetainedSurveyAnswers } from "../lib/survey-answer-retention";
import {
  ensureStudentAssignmentIfEligible,
  syncWaveAssignments,
  toEligibilityRuleInput,
} from "../lib/survey-eligibility-service";
import { notifyOpenWaveStudents } from "../lib/survey-wave-open-notify";
import { assignInstruments, findNextAssessment, listSelfAssessments, repeatAvailableFrom, shouldAlertFollowUp } from "../lib/survey-follow-up";
import { FOLLOW_UP_INSTRUMENTS, isFollowUpInstrument, nextInstruments, selectGroupResult, SELF_START_INSTRUMENTS } from "../lib/survey-instruments";
import { validateCustomSchedule } from "../lib/survey-schedule";
import {
  buildStudentFacingSurveyResult,
  calculateSurveyMaxScore,
  calculateSurveyResponseScore,
  calculateSurveyScorePercent,
  enrichSurveyResponseScores,
  getGhq28DistressLevel,
  getSurveyInstrumentLabel,
  getSurveyRiskLevel,
  isGhq28SurveyTitle,
  isSurveySupportRecommended,
  needsLegacySurveyScore,
  parseSurveyScoringRules,
  isHelpRequestAnswer,
  isRiskAssessed,
  readSurveyResultLabel,
  readSymptomCount,
  surveyScoringRulesSchema,
} from "../lib/survey-scoring";
import { serializeStudentFacingSurvey } from "../lib/survey-student-serialize";
import {
  buildScoringSnapshot,
  duplicateSurvey,
  ensureVersionForWave,
  publishSurveyVersion,
  questionsForSurveyWave,
  serializeVersionQuestionsForPreview,
  serializeVersionSummary,
  SurveyScoringRulesError,
} from "../lib/survey-versioning";
import { hasAssignedRole } from "../lib/roles";
import { formatStudentIdForResponse } from "../lib/user-format";
import { closeExpiredOpenWaves } from "../lib/survey-wave-lifecycle";
import { syncSurveyActiveFromWaves } from "./survey-wave.controller";
import { logger } from "../lib/logger";

const MAX_SURVEY_QUESTIONS = 100;
const MAX_QUESTION_OPTIONS = 50;

const surveyQuestionOptionSchema = z.object({
  label: z.string().trim().min(1).max(200),
  score: z.preprocess((value) => value === "" || value == null ? null : value, z.coerce.number().int().min(-100000).max(100000).nullable()).optional(),
  value: z.string().trim().min(1).max(120),
});

const surveyQuestionInputSchema = z
  .object({
    id: z.string().trim().min(1).optional(),
    type: z.nativeEnum(SurveyQuestionType),
    prompt: z.string().trim().min(1).max(800),
    description: z.union([z.string().trim().max(1200), z.literal(""), z.null()]).optional(),
    isRequired: z.boolean().default(true),
    retainAnswer: z.boolean().default(false),
    pointsWhenAnswered: z.number().int().min(-100000).max(100000).nullable().optional(),
    order: z.coerce.number().int().min(1).max(MAX_SURVEY_QUESTIONS).optional(),
    options: z.array(surveyQuestionOptionSchema).max(MAX_QUESTION_OPTIONS).optional(),
    minValue: z.union([z.coerce.number().int(), z.literal(""), z.null(), z.undefined()]).optional(),
    maxValue: z.union([z.coerce.number().int(), z.literal(""), z.null(), z.undefined()]).optional(),
  })
  .strict()
  .superRefine((question, context) => {
    const requiresOptions =
      question.type === SurveyQuestionType.SINGLE_CHOICE ||
      question.type === SurveyQuestionType.MULTIPLE_CHOICE;

    if (requiresOptions && (!question.options || question.options.length < 2)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["options"],
        message: "คำถามแบบเลือกตอบต้องมีอย่างน้อย 2 ตัวเลือก",
      });
    }

    if (question.options) {
      const optionValues = new Set(question.options.map((option) => option.value));
      if (optionValues.size !== question.options.length) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["options"],
          message: "ตัวเลือกในข้อเดียวกันต้องมีค่าที่ไม่ซ้ำกัน",
        });
      }
    }

    const hasRange =
      question.type === SurveyQuestionType.SCALE ||
      question.type === SurveyQuestionType.NUMBER;

    if (hasRange) {
      const minValue = normalizeNullableNumber(question.minValue);
      const maxValue = normalizeNullableNumber(question.maxValue);

      if (minValue !== null && maxValue !== null && minValue >= maxValue) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["maxValue"],
          message: "ค่าสูงสุดต้องมากกว่าค่าต่ำสุด",
        });
      }
    }
  });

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

const surveyPayloadSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    description: z.union([z.string().trim().max(4000), z.literal(""), z.null()]).optional(),
    status: z.nativeEnum(SurveyStatus).default(SurveyStatus.DRAFT),
    isActive: z.boolean().default(false),
    startsAt: nullableDateSchema.optional().default(null),
    endsAt: nullableDateSchema.optional().default(null),
    frequency: z.nativeEnum(SurveyFrequency).default(SurveyFrequency.ONE_SHOT),
    scheduleEvery: z.union([z.coerce.number().int().min(1).max(365), z.null()]).optional().default(null),
    scheduleUnit: z.nativeEnum(SurveyScheduleUnit).nullable().optional().default(null),
    audienceType: z.nativeEnum(SurveyAudienceType).default(SurveyAudienceType.ALL_STUDENTS),
    instrumentCode: z.nativeEnum(SurveyInstrumentCode).optional(),
    eligibilityRule: eligibilityRuleSchema.nullable().optional(),
    questions: z.array(surveyQuestionInputSchema).min(1).max(MAX_SURVEY_QUESTIONS),
  })
  .superRefine((survey, context) => {
    if (survey.startsAt && survey.endsAt && survey.startsAt >= survey.endsAt) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endsAt"],
        message: "วันและเวลาปิดรับคำตอบต้องอยู่หลังเวลาเปิด",
      });
    }

    const scheduleError = validateCustomSchedule({
      frequency: survey.frequency,
      scheduleEvery: survey.scheduleEvery ?? null,
      scheduleUnit: survey.scheduleUnit ?? null,
    });
    if (scheduleError) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scheduleEvery"],
        message: scheduleError,
      });
    }
  });

const resolveInstrumentCode = (
  title: string,
  explicit?: SurveyInstrumentCode
): SurveyInstrumentCode => {
  if (explicit) {
    return explicit;
  }
  return isGhq28SurveyTitle(title) ? SurveyInstrumentCode.GHQ28 : SurveyInstrumentCode.CUSTOM;
};

const upsertEligibilityRule = async (
  tx: Prisma.TransactionClient,
  surveyId: string,
  audienceType: SurveyAudienceType,
  rule: z.infer<typeof eligibilityRuleSchema> | null | undefined
) => {
  if (audienceType === SurveyAudienceType.ALL_STUDENTS) {
    await tx.surveyEligibilityRule.deleteMany({ where: { surveyId } });
    return;
  }

  if (!rule) {
    return;
  }

  await tx.surveyEligibilityRule.upsert({
    where: { surveyId },
    create: {
      surveyId,
      priorRiskLevels: rule.priorRiskLevels,
      wellnessSignalCodes: rule.wellnessSignalCodes,
      studyYears: rule.studyYears,
      sections: rule.sections.map((item) => item.trim()).filter(Boolean),
    },
    update: {
      priorRiskLevels: rule.priorRiskLevels,
      wellnessSignalCodes: rule.wellnessSignalCodes,
      studyYears: rule.studyYears,
      sections: rule.sections.map((item) => item.trim()).filter(Boolean),
    },
  });
};

const submitSurveyResponseSchema = z
  .object({
    waveId: z.string().trim().min(1).optional(),
    retainedAnswerAudience: z.enum([CARE_TEAM_ANSWER_AUDIENCE, EXECUTIVE_ANSWER_AUDIENCE]).optional(),
    answers: z
      .array(
        z
          .object({
            questionId: z.string().trim().min(1),
            value: z.unknown(),
            retainAnswer: z.boolean().optional(),
          })
          .strict()
      )
      .min(1)
      .max(MAX_SURVEY_QUESTIONS),
  })
  .strict();

type SurveyQuestionInput = z.infer<typeof surveyQuestionInputSchema>;
type SurveyPayload = z.infer<typeof surveyPayloadSchema>;
type SurveyQuestionOption = z.infer<typeof surveyQuestionOptionSchema>;

/** เก็บค่าช่วงกำหนดเองเฉพาะเมื่อเลือก CUSTOM_INTERVAL */
const normalizeSurveyScheduleFields = (payload: SurveyPayload) => {
  if (payload.frequency !== SurveyFrequency.CUSTOM_INTERVAL) {
    return {
      scheduleEvery: null as number | null,
      scheduleUnit: null as SurveyScheduleUnit | null,
    };
  }
  return {
    scheduleEvery: payload.scheduleEvery ?? null,
    scheduleUnit: payload.scheduleUnit ?? null,
  };
};

type SurveyQuestionForValidation = {
  id: string;
  type: SurveyQuestionType;
  prompt: string;
  isRequired: boolean;
  options: Prisma.JsonValue | null;
  minValue: number | null;
  maxValue: number | null;
};

type ScoredSurveyQuestionOption = {
  label: string;
  score: number | null;
  value: string;
};

const normalizeNullableNumber = (value: unknown): number | null => {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const normalizeDescription = (value?: string | null): string | null => {
  const normalized = value?.trim() || "";
  return normalized.length > 0 ? normalized : null;
};

const normalizeSurveyStatus = (payload: SurveyPayload): SurveyStatus =>
  payload.isActive ? SurveyStatus.PUBLISHED : payload.status;

const normalizeSurveyIsActive = (payload: SurveyPayload): boolean =>
  payload.isActive && normalizeSurveyStatus(payload) === SurveyStatus.PUBLISHED;

const normalizeQuestionOptions = (
  question: SurveyQuestionInput
): SurveyQuestionOption[] | undefined => {
  if (
    question.type !== SurveyQuestionType.SINGLE_CHOICE &&
    question.type !== SurveyQuestionType.MULTIPLE_CHOICE
  ) {
    return undefined;
  }

  return (question.options || []).map((option) => ({
    label: option.label.trim(),
    score: normalizeNullableNumber(option.score),
    value: option.value.trim(),
  }));
};

const normalizeQuestionForWrite = (question: SurveyQuestionInput, index: number) => ({
  type: question.type,
  prompt: question.prompt.trim(),
  description: normalizeDescription(question.description),
  isRequired: question.isRequired,
  retainAnswer: question.retainAnswer,
  pointsWhenAnswered: question.type === SurveyQuestionType.SINGLE_CHOICE || question.type === SurveyQuestionType.MULTIPLE_CHOICE
    ? null : question.pointsWhenAnswered ?? null,
  order: question.order ?? index + 1,
  options: normalizeQuestionOptions(question),
  minValue: normalizeNullableNumber(question.minValue),
  maxValue: normalizeNullableNumber(question.maxValue),
});

const serializeQuestion = (question: {
  id: string;
  type: SurveyQuestionType;
  prompt: string;
  description: string | null;
  isRequired: boolean;
  retainAnswer: boolean;
  pointsWhenAnswered: number | null;
  order: number;
  options: Prisma.JsonValue | null;
  minValue: number | null;
  maxValue: number | null;
}) => ({
  ...question,
  options: Array.isArray(question.options) ? question.options : [],
});

const serializeSurvey = (survey: {
  id: string;
  title: string;
  description: string | null;
  status: SurveyStatus;
  isActive: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  frequency?: SurveyFrequency;
  scheduleEvery?: number | null;
  scheduleUnit?: SurveyScheduleUnit | null;
  audienceType?: SurveyAudienceType;
  instrumentCode?: SurveyInstrumentCode;
  createdAt: Date;
  updatedAt: Date;
  createdBy?: {
    id: string;
    name: string;
  } | null;
  eligibilityRule?: {
    priorRiskLevels: RiskLevel[];
    wellnessSignalCodes: WellnessTrendSignalCode[];
    studyYears: number[];
    sections: string[];
  } | null;
  waves?: Array<{
    id: string;
    label: string;
    status: SurveyWaveStatus;
    opensAt: Date;
    closesAt: Date | null;
    termKey: string | null;
    _count?: { assignments?: number; responses?: number };
  }>;
  questions?: Array<{
    id: string;
    type: SurveyQuestionType;
    prompt: string;
    description: string | null;
    isRequired: boolean;
    retainAnswer: boolean;
    pointsWhenAnswered: number | null;
    order: number;
    options: Prisma.JsonValue | null;
    minValue: number | null;
    maxValue: number | null;
  }>;
  _count?: {
    questions?: number;
    responses?: number;
  };
}) => ({
  id: survey.id,
  title: survey.title,
  description: survey.description,
  status: survey.status,
  isActive: survey.isActive,
  startsAt: survey.startsAt,
  endsAt: survey.endsAt,
  frequency: survey.frequency ?? SurveyFrequency.ONE_SHOT,
  scheduleEvery: survey.scheduleEvery ?? null,
  scheduleUnit: survey.scheduleUnit ?? null,
  audienceType: survey.audienceType ?? SurveyAudienceType.ALL_STUDENTS,
  instrumentCode: survey.instrumentCode ?? SurveyInstrumentCode.CUSTOM,
  eligibilityRule: survey.eligibilityRule
    ? {
        priorRiskLevels: survey.eligibilityRule.priorRiskLevels,
        wellnessSignalCodes: survey.eligibilityRule.wellnessSignalCodes,
        studyYears: survey.eligibilityRule.studyYears,
        sections: survey.eligibilityRule.sections,
      }
    : null,
  waves: (survey.waves || []).map((wave) => ({
    id: wave.id,
    label: wave.label,
    status: wave.status,
    opensAt: wave.opensAt,
    closesAt: wave.closesAt,
    termKey: wave.termKey,
    assignmentCount: wave._count?.assignments ?? 0,
    responseCount: wave._count?.responses ?? 0,
  })),
  createdAt: survey.createdAt,
  updatedAt: survey.updatedAt,
  createdBy: survey.createdBy || null,
  questionCount: survey._count?.questions ?? survey.questions?.length ?? 0,
  responseCount: survey._count?.responses ?? 0,
  questions: survey.questions?.map(serializeQuestion) || [],
});

const getChoiceOptions = (question: SurveyQuestionForValidation): ScoredSurveyQuestionOption[] => {
  if (!Array.isArray(question.options)) {
    return [];
  }

  return question.options.flatMap((option) => {
    if (typeof option !== "object" || option === null || Array.isArray(option)) {
      return [];
    }

    const record = option as Record<string, unknown>;
    const label = typeof record.label === "string" ? record.label.trim() : "";
    const value = typeof record.value === "string" ? record.value.trim() : "";
    const score = normalizeNullableNumber(record.score);

    return label && value ? [{ label, score, value }] : [];
  });
};

const isBlankAnswer = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  (typeof value === "string" && value.trim().length === 0) ||
  (Array.isArray(value) && value.length === 0);

const normalizeTextAnswer = (
  value: unknown,
  maxLength: number
): Prisma.InputJsonValue | null => {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim();
  if (normalized.length > maxLength) {
    return null;
  }

  return normalized;
};

const normalizeChoiceAnswer = (
  question: SurveyQuestionForValidation,
  value: unknown
): Prisma.InputJsonValue | null => {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim();
  const optionValues = new Set(getChoiceOptions(question).map((option) => option.value));

  return optionValues.has(normalized) ? normalized : null;
};

const normalizeMultiChoiceAnswer = (
  question: SurveyQuestionForValidation,
  value: unknown
): Prisma.InputJsonValue | null => {
  if (!Array.isArray(value)) {
    return null;
  }

  const selectedValues = value.map((item) => String(item).trim()).filter(Boolean);
  const uniqueValues = Array.from(new Set(selectedValues));

  if (selectedValues.length !== uniqueValues.length) {
    return null;
  }

  const optionValues = new Set(getChoiceOptions(question).map((option) => option.value));
  if (uniqueValues.some((item) => !optionValues.has(item))) {
    return null;
  }

  return uniqueValues;
};

const normalizeNumericAnswer = (
  question: SurveyQuestionForValidation,
  value: unknown,
  requireInteger: boolean
): Prisma.InputJsonValue | null => {
  const parsed = typeof value === "number" ? value : Number(value);

  if (!Number.isFinite(parsed)) {
    return null;
  }

  if (requireInteger && !Number.isInteger(parsed)) {
    return null;
  }

  const minValue = question.minValue ?? (question.type === SurveyQuestionType.SCALE ? 1 : null);
  const maxValue = question.maxValue ?? (question.type === SurveyQuestionType.SCALE ? 5 : null);

  if (minValue !== null && parsed < minValue) {
    return null;
  }

  if (maxValue !== null && parsed > maxValue) {
    return null;
  }

  return parsed;
};

const normalizeDateAnswer = (value: unknown): Prisma.InputJsonValue | null => {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return null;
  }

  const parsed = new Date(`${normalized}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return normalized;
};

const normalizeAnswerForQuestion = (
  question: SurveyQuestionForValidation,
  value: unknown
): Prisma.InputJsonValue | null => {
  switch (question.type) {
    case SurveyQuestionType.TEXT:
      return normalizeTextAnswer(value, 2000);
    case SurveyQuestionType.TEXTAREA:
      return normalizeTextAnswer(value, 8000);
    case SurveyQuestionType.SINGLE_CHOICE:
      return normalizeChoiceAnswer(question, value);
    case SurveyQuestionType.MULTIPLE_CHOICE:
      return normalizeMultiChoiceAnswer(question, value);
    case SurveyQuestionType.SCALE:
      return normalizeNumericAnswer(question, value, true);
    case SurveyQuestionType.NUMBER:
      return normalizeNumericAnswer(question, value, false);
    case SurveyQuestionType.DATE:
      return normalizeDateAnswer(value);
    default:
      return null;
  }
};

const buildStudentSurveyWhere = (surveyId?: string) => {
  const now = new Date();

  return {
    ...(surveyId ? { id: surveyId } : {}),
    status: SurveyStatus.PUBLISHED,
    isActive: true,
    AND: [
      {
        OR: [{ startsAt: null }, { startsAt: { lte: now } }],
      },
      {
        OR: [{ endsAt: null }, { endsAt: { gte: now } }],
      },
    ],
  };
};

export const listAdminSurveys = async (req: Request, res: Response): Promise<void> => {
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  try {
    await closeExpiredOpenWaves();

    const surveys = await prisma.survey.findMany({
      orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }],
      include: {
        createdBy: {
          select: {
            id: true,
            name: true,
          },
        },
        waves: {
          where: { status: SurveyWaveStatus.OPEN },
          orderBy: [{ opensAt: "desc" }, { createdAt: "desc" }],
        },
        _count: {
          select: {
            questions: true,
            responses: true,
          },
        },
      },
    });

    res.status(200).json({
      surveys: surveys.map(serializeSurvey),
    });
  } catch (error) {
    logger.error("List admin surveys error:", error);
    res.status(500).json({ message: "โหลดรายการแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** สรุปผลตามแบบสอบถามจากคะแนนที่บันทึกไว้ โดยไม่คืนข้อมูลผู้ตอบหรือคำตอบรายข้อ */
export const listAdminSurveyOverview = async (req: Request, res: Response): Promise<void> => {
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  try {
    // รวมผลในฐานข้อมูลครั้งเดียวเพื่อไม่ต้องส่งหรือโหลดข้อมูลทีละแบบสอบถาม
    const summaries = await prisma.$queryRaw<Array<{
      surveyId: string;
      responseCount: number;
      scoredCount: number;
      averageScore: number | null;
      maxScore: number | null;
      scorePercentSum: number;
      latestSubmittedAt: Date;
    }>>`
      WITH scores AS (
        SELECT "surveyId", "submittedAt", "totalScore", "maxScore",
          CASE WHEN "totalScore" IS NOT NULL AND "maxScore" > 0 THEN
            COALESCE("scorePercent", GREATEST(0, LEAST(100,
              ROUND("totalScore"::numeric * 100 / NULLIF("maxScore", 0))
            )))
          END AS percent
        FROM "SurveyResponse"
      )
      SELECT "surveyId",
        COUNT(*)::int AS "responseCount",
        COUNT(percent)::int AS "scoredCount",
        CASE WHEN MIN("maxScore") FILTER (WHERE percent IS NOT NULL)
                = MAX("maxScore") FILTER (WHERE percent IS NOT NULL)
          THEN AVG("totalScore") FILTER (WHERE percent IS NOT NULL)
        END::double precision AS "averageScore",
        CASE WHEN MIN("maxScore") FILTER (WHERE percent IS NOT NULL)
                = MAX("maxScore") FILTER (WHERE percent IS NOT NULL)
          THEN MAX("maxScore") FILTER (WHERE percent IS NOT NULL)
        END AS "maxScore",
        COALESCE(SUM(percent), 0)::double precision AS "scorePercentSum",
        MAX("submittedAt") AS "latestSubmittedAt"
      FROM scores
      GROUP BY "surveyId"
    `;

    res.set("Cache-Control", "private, no-store").status(200).json({ summaries });
  } catch (error) {
    logger.error("List admin survey overview error:", error);
    res.status(500).json({ message: "โหลดภาพรวมผลแบบสอบถามไม่สำเร็จ" });
  }
};

export const getAdminSurvey = async (req: Request, res: Response): Promise<void> => {
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  try {
    const survey = await prisma.survey.findUnique({
      where: { id: req.params.id },
      include: {
        createdBy: {
          select: {
            id: true,
            name: true,
          },
        },
        eligibilityRule: true,
        waves: {
          orderBy: [{ opensAt: "desc" }, { createdAt: "desc" }],
          include: {
            _count: {
              select: {
                assignments: true,
                responses: true,
              },
            },
          },
        },
        questions: {
          orderBy: { order: "asc" },
        },
        _count: {
          select: {
            questions: true,
            responses: true,
          },
        },
      },
    });

    if (!survey) {
      res.status(404).json({ message: "ไม่พบแบบสอบถามนี้ กรุณากลับไปเลือกรายการอีกครั้ง" });
      return;
    }

    res.status(200).json({
      survey: serializeSurvey(survey),
    });
  } catch (error) {
    logger.error("Get admin survey error:", error);
    res.status(500).json({ message: "โหลดรายละเอียดแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** แจ้งนักศึกษาหลังบันทึก เมื่อแบบประเมินมีรอบเปิดอยู่ */
async function notifySurveyOpenWave(waves: { id: string; status: SurveyWaveStatus }[], actorUserId?: string) {
  const openWave = waves.find(({ status }) => status === SurveyWaveStatus.OPEN);
  if (openWave) await notifyOpenWaveStudents({ waveId: openWave.id, actorUserId });
}

export const createAdminSurvey = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  const parsed = surveyPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      message: resolveFormValidationMessage(parsed.error.issues, "กรุณาตรวจข้อมูลแบบสอบถามแล้วลองบันทึกอีกครั้ง"),
      errors: parsed.error.flatten(),
    });
    return;
  }

  const status = normalizeSurveyStatus(parsed.data);
  const isActive = normalizeSurveyIsActive(parsed.data);
  const instrumentCode = resolveInstrumentCode(parsed.data.title, parsed.data.instrumentCode);
  const scheduleFields = normalizeSurveyScheduleFields(parsed.data);

  try {
    const survey = await prisma.$transaction(async (tx) => {
      const createdSurvey = await tx.survey.create({
        data: {
          title: parsed.data.title.trim(),
          description: normalizeDescription(parsed.data.description),
          status,
          isActive,
          startsAt: parsed.data.startsAt,
          endsAt: parsed.data.endsAt,
          frequency: parsed.data.frequency,
          scheduleEvery: scheduleFields.scheduleEvery,
          scheduleUnit: scheduleFields.scheduleUnit,
          audienceType: parsed.data.audienceType,
          instrumentCode,
          createdById: actorUserId,
          questions: {
            create: parsed.data.questions.map((question, index) =>
              normalizeQuestionForWrite(question, index)
            ),
          },
        },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
            },
          },
          eligibilityRule: true,
          waves: {
            include: {
              _count: { select: { assignments: true, responses: true } },
            },
          },
          questions: {
            orderBy: { order: "asc" },
          },
          _count: {
            select: {
              questions: true,
              responses: true,
            },
          },
        },
      });

      await upsertEligibilityRule(
        tx,
        createdSurvey.id,
        parsed.data.audienceType,
        parsed.data.eligibilityRule
      );

      if (isActive) {
        const version = await ensureVersionForWave(createdSurvey.id, actorUserId, tx);
        const wave = await tx.surveyWave.create({
          data: {
            surveyId: createdSurvey.id,
            versionId: version.id,
            label: "รอบเปิดแรก",
            opensAt: parsed.data.startsAt ?? new Date(),
            closesAt: parsed.data.endsAt,
            status: SurveyWaveStatus.OPEN,
          },
        });
        await syncWaveAssignments({
          waveId: wave.id,
          audienceType: parsed.data.audienceType,
          rule: toEligibilityRuleInput(
            parsed.data.eligibilityRule
              ? {
                  priorRiskLevels: parsed.data.eligibilityRule.priorRiskLevels,
                  wellnessSignalCodes: parsed.data.eligibilityRule.wellnessSignalCodes,
                  studyYears: parsed.data.eligibilityRule.studyYears,
                  sections: parsed.data.eligibilityRule.sections,
                }
              : null
          ),
          db: tx,
        });
        await syncSurveyActiveFromWaves(tx, createdSurvey.id);
      }

      return tx.survey.findUniqueOrThrow({
        where: { id: createdSurvey.id },
        include: {
          createdBy: { select: { id: true, name: true } },
          eligibilityRule: true,
          waves: {
            orderBy: [{ opensAt: "desc" }],
            include: { _count: { select: { assignments: true, responses: true } } },
          },
          questions: { orderBy: { order: "asc" } },
          _count: { select: { questions: true, responses: true } },
        },
      });
    });

    await notifySurveyOpenWave(survey.waves, actorUserId);
    await writeAuditLog({
      actorUserId,
      action: "admin.survey.create",
      entityType: "Survey",
      entityId: survey.id,
      description: formatAuditMetadata({ op: "create" }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(201).json({
      message: "Survey created successfully",
      survey: serializeSurvey(survey),
    });
  } catch (error) {
    logger.error("Create admin survey error:", error);
    res.status(500).json({ message: "สร้างแบบสอบถามไม่สำเร็จ กรุณาลองบันทึกอีกครั้ง" });
  }
};

export const updateAdminSurvey = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  const parsed = surveyPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      message: resolveFormValidationMessage(parsed.error.issues, "กรุณาตรวจข้อมูลแบบสอบถามแล้วลองบันทึกอีกครั้ง"),
      errors: parsed.error.flatten(),
    });
    return;
  }

  const instrumentCode = resolveInstrumentCode(parsed.data.title, parsed.data.instrumentCode);

  try {
    const existingSurvey = await prisma.survey.findUnique({
      where: { id: req.params.id },
      include: {
        questions: {
          select: {
            id: true,
            type: true,
          },
        },
        _count: {
          select: {
            responses: true,
          },
        },
      },
    });

    if (!existingSurvey) {
      res.status(404).json({ message: "ไม่พบแบบสอบถามนี้ กรุณากลับไปเลือกรายการอีกครั้ง" });
      return;
    }

    // แบบติดตามผลส่งตามคะแนนเท่านั้น เปิดให้ทุกคนไม่ได้และคงสถานะเดิมไว้
    const followUpOnly = isFollowUpInstrument(existingSurvey.instrumentCode);
    const status = followUpOnly ? existingSurvey.status : normalizeSurveyStatus(parsed.data);
    const isActive = !followUpOnly && normalizeSurveyIsActive(parsed.data);

    const hasResponses = existingSurvey._count.responses > 0;
    const existingQuestionTypeById = new Map(existingSurvey.questions.map((question) => [question.id, question.type]));
    const questionIds = parsed.data.questions.flatMap((question) => question.id ? [question.id] : []);
    const submittedQuestionIds = new Set(questionIds);
    if (submittedQuestionIds.size !== questionIds.length || questionIds.some((id) => !existingQuestionTypeById.has(id))) {
      res.status(400).json({ message: "รายการคำถามไม่ตรงกับแบบสอบถาม กรุณาเปิดฟอร์มแก้ไขใหม่" });
      return;
    }

    if (hasResponses) {
      const missingQuestion = existingSurvey.questions.find((question) => !submittedQuestionIds.has(question.id));

      if (missingQuestion) {
        res.status(409).json({
          message: "ลบคำถามเดิมไม่ได้ เพราะมีผู้ตอบแบบสอบถามนี้แล้ว หากต้องการลบ ให้ทำสำเนาแบบสอบถามแล้วแก้ในสำเนา",
        });
        return;
      }

      const changedTypeQuestion = parsed.data.questions.find(
        (question) => question.id && existingQuestionTypeById.get(question.id) !== question.type
      );

      if (changedTypeQuestion) {
        res.status(409).json({
          message: "เปลี่ยนชนิดคำถามไม่ได้ เพราะมีผู้ตอบแบบสอบถามนี้แล้ว หากต้องการเปลี่ยน ให้ทำสำเนาแบบสอบถามแล้วแก้ในสำเนา",
        });
        return;
      }
    }

    const scheduleFields = normalizeSurveyScheduleFields(parsed.data);

    const survey = await prisma.$transaction(async (tx) => {
      await tx.survey.update({
        where: { id: existingSurvey.id },
        data: {
          title: parsed.data.title.trim(),
          description: normalizeDescription(parsed.data.description),
          status,
          isActive,
          startsAt: parsed.data.startsAt,
          endsAt: parsed.data.endsAt,
          frequency: parsed.data.frequency,
          scheduleEvery: scheduleFields.scheduleEvery,
          scheduleUnit: scheduleFields.scheduleUnit,
          audienceType: parsed.data.audienceType,
          // แบบที่ระบบใช้ทำต่อจากผลต้องคงรหัสเดิม ไม่เช่นนั้นการทำต่อจะหยุดเงียบ ๆ
          instrumentCode: isFollowUpInstrument(existingSurvey.instrumentCode) ? existingSurvey.instrumentCode : instrumentCode,
        },
      });

      await upsertEligibilityRule(
        tx,
        existingSurvey.id,
        parsed.data.audienceType,
        parsed.data.eligibilityRule
      );

      if (!hasResponses) {
        await tx.surveyQuestion.deleteMany({
          where: {
            surveyId: existingSurvey.id,
            id: { notIn: questionIds },
          },
        });
      }
      for (const [index, question] of parsed.data.questions.entries()) {
        const data = normalizeQuestionForWrite(question, index);
        if (question.id) await tx.surveyQuestion.update({ where: { id: question.id, surveyId: existingSurvey.id }, data });
        else await tx.surveyQuestion.create({ data: { surveyId: existingSurvey.id, ...data } });
      }

      if (isActive) {
        let openWave = await tx.surveyWave.findFirst({
          where: { surveyId: existingSurvey.id, kind: SurveyWaveKind.ROUND, status: SurveyWaveStatus.OPEN },
          orderBy: { opensAt: "desc" },
        });

        // คลื่นที่เปิดอยู่และมีคำตอบแล้วคงเวอร์ชันเดิม (ต้องเผยแพร่เวอร์ชันใหม่ผ่าน publish-version)
        const openWaveHasResponses = openWave
          ? (await tx.surveyResponse.count({ where: { waveId: openWave.id } })) > 0
          : false;
        const version =
          openWave && openWaveHasResponses && openWave.versionId
            ? null
            : await ensureVersionForWave(existingSurvey.id, actorUserId, tx);

        if (!openWave) {
          openWave = await tx.surveyWave.create({
            data: {
              surveyId: existingSurvey.id,
              versionId: version?.id ?? null,
              label: "รอบที่เปิด",
              opensAt: parsed.data.startsAt ?? new Date(),
              closesAt: parsed.data.endsAt,
              status: SurveyWaveStatus.OPEN,
            },
          });
        } else {
          openWave = await tx.surveyWave.update({
            where: { id: openWave.id },
            data: {
              opensAt: parsed.data.startsAt ?? openWave.opensAt,
              closesAt: parsed.data.endsAt,
              ...(version ? { versionId: version.id } : {}),
            },
          });
        }

        await syncWaveAssignments({
          waveId: openWave.id,
          audienceType: parsed.data.audienceType,
          rule: toEligibilityRuleInput(
            parsed.data.eligibilityRule
              ? {
                  priorRiskLevels: parsed.data.eligibilityRule.priorRiskLevels,
                  wellnessSignalCodes: parsed.data.eligibilityRule.wellnessSignalCodes,
                  studyYears: parsed.data.eligibilityRule.studyYears,
                  sections: parsed.data.eligibilityRule.sections,
                }
              : null
          ),
          db: tx,
        });
        await syncSurveyActiveFromWaves(tx, existingSurvey.id);
      } else {
        await tx.surveyWave.updateMany({
          where: { surveyId: existingSurvey.id, kind: SurveyWaveKind.ROUND, status: SurveyWaveStatus.OPEN },
          data: { status: SurveyWaveStatus.CLOSED, closesAt: new Date() },
        });
      }

      return tx.survey.findUniqueOrThrow({
        where: { id: existingSurvey.id },
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
            },
          },
          eligibilityRule: true,
          waves: {
            orderBy: [{ opensAt: "desc" }],
            include: { _count: { select: { assignments: true, responses: true } } },
          },
          questions: {
            orderBy: { order: "asc" },
          },
          _count: {
            select: {
              questions: true,
              responses: true,
            },
          },
        },
      });
    });

    await notifySurveyOpenWave(survey.waves, actorUserId);
    await writeAuditLog({
      actorUserId,
      action: "admin.survey.update",
      entityType: "Survey",
      entityId: survey.id,
      description: formatAuditMetadata({ op: "update" }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      message: "Survey updated successfully",
      survey: serializeSurvey(survey),
    });
  } catch (error) {
    logger.error("Update admin survey error:", error);
    res.status(500).json({ message: "บันทึกแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

export const deleteAdminSurvey = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  const force = req.query.force === "true";

  try {
    const survey = await prisma.survey.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        title: true,
        _count: {
          select: {
            responses: true,
          },
        },
      },
    });

    if (!survey) {
      res.status(404).json({ message: "ไม่พบแบบสอบถามนี้ กรุณากลับไปเลือกรายการอีกครั้ง" });
      return;
    }

    if (survey._count.responses > 0 && !force) {
      res.status(409).json({
        message: "แบบสอบถามนี้มีผู้ตอบแล้ว เลือกเก็บถาวรได้หากต้องการหยุดใช้งานและเก็บคำตอบไว้",
      });
      return;
    }

    if (survey._count.responses > 0 && force) {
      await prisma.$transaction(async (tx) => {
        await tx.surveyAnswer.deleteMany({
          where: { response: { surveyId: survey.id } },
        });
        await tx.surveyResponse.deleteMany({
          where: { surveyId: survey.id },
        });
        await tx.surveyQuestion.deleteMany({
          where: { surveyId: survey.id },
        });
        await tx.survey.delete({
          where: { id: survey.id },
        });
      });
    } else {
      await prisma.survey.delete({
        where: { id: survey.id },
      });
    }

    await writeAuditLog({
      actorUserId,
      action: "admin.survey.delete",
      entityType: "Survey",
      entityId: survey.id,
      description: formatAuditMetadata({
        op: force ? "force_delete" : "delete",
        responseCount: survey._count.responses,
      }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      message: "Survey deleted successfully",
    });
  } catch (error) {
    logger.error("Delete admin survey error:", error);
    res.status(500).json({ message: "ลบแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

const publishVersionBodySchema = z
  .object({
    scoringRules: surveyScoringRulesSchema.nullable().optional(),
  })
  .strict();

/** รายการเวอร์ชันของแบบประเมิน (ใหม่ → เก่า) พร้อมจำนวนคำถาม/คลื่น/คำตอบ — ผู้ดูแลระบบเท่านั้น */
export const listAdminSurveyVersions = async (req: Request, res: Response): Promise<void> => {
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  try {
    const survey = await prisma.survey.findUnique({
      where: { id: req.params.id },
      select: { id: true },
    });
    if (!survey) {
      res.status(404).json({ message: "ไม่พบแบบสอบถามนี้ กรุณากลับไปเลือกรายการอีกครั้ง" });
      return;
    }

    const versions = await prisma.surveyVersion.findMany({
      where: { surveyId: survey.id },
      orderBy: { version: "desc" },
      include: { _count: { select: { questions: true, waves: true, responses: true } } },
    });

    res.status(200).json({ versions: versions.map(serializeVersionSummary) });
  } catch (error) {
    logger.error("List admin survey versions error:", error);
    res.status(500).json({ message: "โหลดเวอร์ชันของแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/**
 * freeze คำถามปัจจุบันของแบบประเมินเป็นเวอร์ชัน PUBLISHED ใหม่ (ใช้เมื่อแก้เนื้อหาหลังมีคำตอบ)
 * รับช่วงคะแนนของแต่ละเวอร์ชัน โดยเกณฑ์สำรองแบบเปอร์เซ็นต์ใช้กับ CUSTOM เท่านั้น
 */
export const publishAdminSurveyVersion = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  const parsed = publishVersionBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ message: resolveFormValidationMessage(parsed.error.issues, "กรุณาตรวจช่วงคะแนนและชื่อผลก่อนเผยแพร่") });
    return;
  }

  try {
    const survey = await prisma.survey.findUnique({
      where: { id: req.params.id },
      select: { id: true, title: true, instrumentCode: true, _count: { select: { questions: true } } },
    });
    if (!survey) {
      res.status(404).json({ message: "ไม่พบแบบสอบถามนี้ กรุณากลับไปเลือกรายการอีกครั้ง" });
      return;
    }
    if (survey._count.questions === 0) {
      res.status(400).json({ message: "เพิ่มคำถามอย่างน้อย 1 ข้อก่อนเผยแพร่" });
      return;
    }

    const isGhq28 =
      survey.instrumentCode === SurveyInstrumentCode.GHQ28 || isGhq28SurveyTitle(survey.title);
    if (isGhq28 && parsed.data.scoringRules?.riskCutoffs) {
      res.status(400).json({ message: "GHQ-28 ตั้งเกณฑ์เองได้ด้วยช่วงคะแนนรวม" });
      return;
    }

    if (isFollowUpInstrument(survey.instrumentCode) && parsed.data.scoringRules !== undefined
      && !parsed.data.scoringRules?.scoreBands?.length) {
      res.status(400).json({ message: "แบบประเมินนี้ต้องมีช่วงคะแนนเพื่อแปลผล" });
      return;
    }

    const version = await publishSurveyVersion(
      survey.id,
      actorUserId,
      parsed.data.scoringRules
    );

    await writeAuditLog({
      actorUserId,
      action: "admin.survey.version.publish",
      entityType: "SurveyVersion",
      entityId: version.id,
      description: formatAuditMetadata({
        op: "publish_version",
        surveyId: survey.id,
        version: version.version,
      }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(201).json({
      message: "Survey version published successfully",
      version: serializeVersionSummary({ ...version, _count: undefined }),
    });
  } catch (error) {
    if (error instanceof SurveyScoringRulesError) {
      res.status(400).json({ message: "เกณฑ์คะแนนไม่ถูกต้อง กรุณาตรวจช่วงคะแนนอีกครั้ง" });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2025")) {
      res.status(409).json({ message: "มีการเผยแพร่เวอร์ชันพร้อมกัน กรุณาลองอีกครั้ง" });
      return;
    }

    logger.error("Publish admin survey version error:", error);
    res.status(500).json({ message: "เผยแพร่เวอร์ชันไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** ทำสำเนาแบบประเมินเป็นแบบใหม่สถานะ DRAFT ไม่เปิดใช้งาน (คำถาม + เกณฑ์กลุ่มเป้าหมาย) */
export const duplicateAdminSurvey = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  try {
    const copy = await duplicateSurvey(req.params.id, actorUserId);
    if (!copy) {
      res.status(404).json({ message: "ไม่พบแบบสอบถามนี้ กรุณากลับไปเลือกรายการอีกครั้ง" });
      return;
    }

    const survey = await prisma.survey.findUniqueOrThrow({
      where: { id: copy.id },
      include: {
        createdBy: { select: { id: true, name: true } },
        eligibilityRule: true,
        waves: { include: { _count: { select: { assignments: true, responses: true } } } },
        questions: { orderBy: { order: "asc" } },
        _count: { select: { questions: true, responses: true } },
      },
    });

    await writeAuditLog({
      actorUserId,
      action: "admin.survey.duplicate",
      entityType: "Survey",
      entityId: survey.id,
      description: formatAuditMetadata({ op: "duplicate", sourceSurveyId: req.params.id }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(201).json({
      message: "Survey duplicated successfully",
      survey: serializeSurvey(survey),
    });
  } catch (error) {
    logger.error("Duplicate admin survey error:", error);
    res.status(500).json({ message: "ทำสำเนาแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** พรีวิวแบบประเมินจากคำถามปัจจุบัน ในมุมมองนักศึกษา (ตัดคะแนน/เกณฑ์ออก) — ผู้ดูแลระบบเท่านั้น ไม่เขียนข้อมูล */
export const previewAdminSurvey = async (req: Request, res: Response): Promise<void> => {
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }

  try {
    const survey = await prisma.survey.findUnique({
      where: { id: req.params.id },
      include: { questions: { orderBy: { order: "asc" } } },
    });
    if (!survey) {
      res.status(404).json({ message: "ไม่พบแบบสอบถามนี้ กรุณากลับไปเลือกรายการอีกครั้ง" });
      return;
    }

    res.status(200).json({
      preview: {
        id: survey.id,
        title: survey.title,
        description: survey.description,
        questions: serializeVersionQuestionsForPreview(survey.questions),
      },
    });
  } catch (error) {
    logger.error("Preview admin survey error:", error);
    res.status(500).json({ message: "เปิดตัวอย่างแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** โหลดผลของแบบสอบถามสำหรับหน้าสรุปและไฟล์ส่งออกด้วยกติกาคะแนนเดียวกัน */
async function loadAdminSurveyResponses(db: Prisma.TransactionClient, surveyId: string) {
  const survey = await db.survey.findUnique({
    where: { id: surveyId },
    include: {
      questions: {
        orderBy: { order: "asc" },
      },
      responses: {
        orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          wave: { select: { label: true } },
          submittedAt: true,
          totalScore: true,
          maxScore: true,
          scorePercent: true,
          riskLevel: true,
          instrument: true,
          scoredAt: true,
          scoringSnapshot: true,
          _count: { select: { answers: { where: adminRetainedAnswerWhere } } },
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
      },
    },
  });

  if (!survey) return null;

  const fallbackMaxScore = calculateSurveyMaxScore(survey.questions, survey.title);
  const needsRescoreIds = survey.responses
    .filter(needsLegacySurveyScore)
    .map((response) => response.id);

  const answersByResponseId = new Map<
    string,
    Array<{ questionId: string; value: unknown }>
  >();
  if (needsRescoreIds.length > 0) {
    const answerRows = await db.surveyAnswer.findMany({
      where: { responseId: { in: needsRescoreIds } },
      select: { responseId: true, questionId: true, value: true },
    });
    for (const row of answerRows) {
      const list = answersByResponseId.get(row.responseId) ?? [];
      list.push({ questionId: row.questionId, value: row.value });
      answersByResponseId.set(row.responseId, list);
    }
  }

  return {
    survey: serializeSurvey({
      ...survey,
      _count: {
        questions: survey.questions.length,
        responses: survey.responses.length,
      },
    }),
    responses: survey.responses.map((response) => {
      const needsRescore = needsLegacySurveyScore(response);
      const maxScore = needsRescore && response.maxScore <= 0 ? fallbackMaxScore : response.maxScore;
      const totalScore =
        needsRescore
          ? calculateSurveyResponseScore(
              survey.questions,
              answersByResponseId.get(response.id) ?? [],
              survey.title
            )
          : response.totalScore;
      const scorePercent =
        response.scorePercent ?? calculateSurveyScorePercent(totalScore, maxScore);
      const instrument = response.instrument ?? getSurveyInstrumentLabel(survey.title);
      const riskLevel =
        needsRescore
          ? getSurveyRiskLevel(survey.title, totalScore, maxScore)
          : response.riskLevel;
      const resultLabel = readSurveyResultLabel(response.scoringSnapshot);
      const distress = !resultLabel && (response.instrument === "GHQ-28" || isGhq28SurveyTitle(survey.title))
        ? getGhq28DistressLevel(totalScore, riskLevel)
        : null;

      return {
        id: response.id,
        waveLabel: response.wave.label,
        submittedAt: response.submittedAt,
        totalScore,
        maxScore,
        scorePercent,
        riskLevel,
        riskAssessed: isRiskAssessed({ instrument, scoringSnapshot: response.scoringSnapshot }),
        instrument,
        distressLevel: distress?.level ?? null,
        distressLabel: distress?.labelTh ?? null,
        resultLabel,
        symptomCount: readSymptomCount(response.scoringSnapshot),
        scoredAt: response.scoredAt ?? response.submittedAt,
        hasRetainedAnswers: response._count.answers > 0,
        student: {
          ...response.student,
          studentId: formatStudentIdForResponse(response.student.studentId),
        },
      };
    }),
  };
}

export const listAdminSurveyResponses = async (req: Request, res: Response): Promise<void> => {
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }
  try {
    const result = await loadAdminSurveyResponses(prisma, req.params.id);
    if (!result) {
      res.status(404).json({ message: "ไม่พบแบบสอบถามนี้ กรุณากลับไปเลือกรายการอีกครั้ง" });
      return;
    }
    res.status(200).json(result);
  } catch (error) {
    logger.error("List admin survey responses error:", error);
    res.status(500).json({ message: "โหลดผลแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** ส่งข้อมูลของแบบเดียวสำหรับทำ CSV พร้อมบันทึกการเข้าถึงโดยไม่ลงเนื้อหาคำตอบ */
export const exportAdminSurveyResponses = async (req: Request, res: Response): Promise<void> => {
  res.set("Cache-Control", "private, no-store");
  const actorUserId = req.user?.userId;
  if (!actorUserId || !hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "ไม่มีสิทธิ์ดาวน์โหลดคำตอบนี้" });
    return;
  }
  const params = z.object({ id: z.string().trim().min(1).max(120) }).strict().safeParse(req.params);
  if (!params.success || Object.keys(req.query).length) {
    res.status(400).json({ message: "ดาวน์โหลดคำตอบไม่ได้ กรุณาเลือกแบบสอบถามอีกครั้ง" });
    return;
  }

  try {
    const result = await prisma.$transaction(async (db) => {
      const data = await loadAdminSurveyResponses(db, params.data.id);
      if (!data) return null;
      const answers = await listRetainedSurveyAnswers(db, { surveyId: params.data.id }, "admin");
      const { id, title, instrumentCode } = data.survey;
      return { survey: { id, title, instrumentCode }, responses: data.responses, answers };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    if (!result) {
      res.status(404).json({ message: "ไม่พบแบบสอบถามนี้" });
      return;
    }
    await writeAuditLog({
      actorUserId,
      action: "admin.survey.answers.export",
      entityType: "Survey",
      entityId: params.data.id,
      description: formatAuditMetadata({ op: "export" }),
      ipAddress: getRequestIpAddress(req),
    });
    res.status(200).json(result);
  } catch {
    logger.error("[survey] Failed to export retained survey answers");
    res.status(500).json({ message: "ดาวน์โหลดคำตอบไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** อ่านคำตอบที่เลือกเก็บเฉพาะผลของแบบประเมินที่ระบุ โดยบันทึกการเปิดดูใน audit log */
export const getAdminRetainedSurveyAnswers = async (req: Request, res: Response): Promise<void> => {
  if (!hasAssignedRole(req.user, Role.STUDENT_DEVELOPMENT)) {
    res.status(403).json({ message: "Forbidden" });
    return;
  }
  const params = z.object({ id: z.string().min(1).max(120), responseId: z.string().min(1).max(120) }).strict().safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ message: "เปิดคำตอบไม่ได้ กรุณาเลือกรายชื่อผู้ตอบอีกครั้ง" });
    return;
  }

  try {
    const response = await prisma.surveyResponse.findUnique({
      where: { id: params.data.responseId, surveyId: params.data.id },
      select: {
        id: true,
        answers: {
          where: adminRetainedAnswerWhere,
          select: retainedAnswerSelect,
        },
      },
    });
    if (!response) {
      res.status(404).json({ message: "ไม่พบคำตอบนี้ กรุณาตรวจรายชื่อผู้ตอบอีกครั้ง" });
      return;
    }

    await writeAuditLog({
      actorUserId: req.user?.userId,
      action: "admin.survey.answers.read",
      entityType: "SurveyResponse",
      entityId: response.id,
      description: formatAuditMetadata({ op: "view", surveyId: params.data.id }),
      ipAddress: getRequestIpAddress(req),
    });
    res.set("Cache-Control", "private, no-store").status(200).json({ answers: serializeRetainedSurveyAnswers(response.answers) });
  } catch {
    logger.error("[survey] Failed to read retained survey answers");
    res.status(500).json({ message: "โหลดคำตอบที่บันทึกไว้ไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

const STUDENT_RESULT_HISTORY_LIMIT = 30;

/** ผลประเมินย้อนหลังของนักศึกษาเอง ใช้ข้อความและเกณฑ์เดียวกับผลหลังส่ง */
export const getMySurveyResults = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  try {
    const rows = await prisma.surveyResponse.findMany({
      where: { studentId: userId },
      orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      take: STUDENT_RESULT_HISTORY_LIMIT,
      select: {
        id: true, submittedAt: true, totalScore: true, maxScore: true, riskLevel: true, instrument: true, scoringSnapshot: true,
        survey: { select: { title: true, instrumentCode: true } }, version: { select: { title: true } }, wave: { select: { label: true, kind: true } },
      },
    });
    res.set("Cache-Control", "private, no-store").status(200).json({
      results: rows.map((row) => {
        const surveyTitle = row.version?.title ?? row.survey.title;
        return {
          surveyTitle,
          waveLabel: row.wave.kind === SurveyWaveKind.FOLLOW_UP ? "" : row.wave.label,
          ...buildStudentFacingSurveyResult({
            id: row.id, submittedAt: row.submittedAt, totalScore: row.totalScore, maxScore: row.maxScore, surveyTitle,
            riskLevel: isRiskAssessed({ ...row, surveyTitle }) ? row.riskLevel : null,
            resultLabel: readSurveyResultLabel(row.scoringSnapshot),
            instrumentCode: row.survey.instrumentCode,
          }),
        };
      }),
    });
  } catch {
    logger.error("[survey] Failed to load own survey results");
    res.status(500).json({ message: "โหลดผลย้อนหลังไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

export const getActiveStudentSurvey = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    await closeExpiredOpenWaves();
    const now = new Date();
    const [siteSettings, openWaves, consent] = await Promise.all([
      req.query.home === "1" ? getOrCreateSiteSettings() : null,
      prisma.surveyWave.findMany({
        where: {
          status: SurveyWaveStatus.OPEN,
          opensAt: { lte: now },
          OR: [{ closesAt: null }, { closesAt: { gte: now } }],
          AND: [{ OR: [{ kind: SurveyWaveKind.ROUND }, { assignments: { some: { studentId: userId } } }] }],
          survey: {
            status: SurveyStatus.PUBLISHED,
          },
        },
        orderBy: [{ opensAt: "desc" }],
        include: {
          version: { select: { title: true, description: true, questions: { orderBy: { order: "asc" } } } },
          survey: {
            include: {
              questions: { orderBy: { order: "asc" } },
              eligibilityRule: true,
            },
          },
        },
      }),
      latestHealthConsent(prisma, userId),
    ]);

    // แบบต่อเนื่องขึ้นก่อน เรียงตามลำดับที่ควรทำ
    const followUpOrder = (code: SurveyInstrumentCode) => (FOLLOW_UP_INSTRUMENTS as readonly SurveyInstrumentCode[]).indexOf(code);
    openWaves.sort((left, right) => {
      const first = followUpOrder(left.survey.instrumentCode);
      const second = followUpOrder(right.survey.instrumentCode);
      return first === second ? 0 : first < 0 ? 1 : second < 0 ? -1 : first - second;
    });

    const surveysPayload: Array<ReturnType<typeof serializeStudentFacingSurvey>> = [];
    const instrumentSurveyIds = new Set<string>();
    const completedWaves: { facing: ReturnType<typeof serializeStudentFacingSurvey>; instrumentCode: SurveyInstrumentCode }[] = [];
    let primaryResponse: ReturnType<typeof buildStudentFacingSurveyResult> | null = null;
    let primaryHasSubmitted = false;
    let primarySurvey: ReturnType<typeof serializeStudentFacingSurvey> | null = null;

    for (const wave of openWaves) {
      let assignment = await prisma.surveyAssignment.findUnique({
        where: {
          waveId_studentId: {
            waveId: wave.id,
            studentId: userId,
          },
        },
      });

      if (!assignment) {
        const granted = await ensureStudentAssignmentIfEligible({
          studentId: userId,
          waveId: wave.id,
          audienceType: wave.survey.audienceType,
          rule: toEligibilityRuleInput(wave.survey.eligibilityRule),
        });
        if (!granted) {
          continue;
        }
        assignment = await prisma.surveyAssignment.findUnique({
          where: {
            waveId_studentId: {
              waveId: wave.id,
              studentId: userId,
            },
          },
        });
      }

      if (!assignment) {
        continue;
      }

      const facing = serializeStudentFacingSurvey({
        id: wave.survey.id,
        title: wave.version?.title ?? wave.survey.title,
        description: wave.version ? wave.version.description : wave.survey.description,
        questions: questionsForSurveyWave(wave.survey.questions, wave.version?.questions),
        waveId: wave.id,
        waveLabel: wave.kind === SurveyWaveKind.FOLLOW_UP ? "" : wave.label,
        closesAt: wave.closesAt,
      });
      if (wave.survey.instrumentCode !== SurveyInstrumentCode.CUSTOM) instrumentSurveyIds.add(wave.survey.id);

      if (assignment.completedAt) {
        completedWaves.push({ facing, instrumentCode: wave.survey.instrumentCode });
        continue;
      }

      surveysPayload.push(facing);
    }
    primarySurvey = surveysPayload[0] ?? null;

    if (!primarySurvey && completedWaves.length) {
      const responses = await prisma.surveyResponse.findMany({
        where: { studentId: userId, waveId: { in: completedWaves.map(({ facing }) => facing.waveId) } },
        select: {
          id: true, waveId: true, submittedAt: true, totalScore: true, maxScore: true, riskLevel: true, instrument: true, scoringSnapshot: true,
        },
      });
      const waveById = new Map(completedWaves.map((wave) => [wave.facing.waveId, wave]));
      const results = responses.flatMap((response) => {
        const wave = waveById.get(response.waveId);
        return wave ? [{
          ...response, ...wave, assessed: isRiskAssessed({ ...response, surveyTitle: wave.facing.title }),
        }] : [];
      });
      // แสดงผลที่ใช้จัดกลุ่ม คำแนะนำจึงตรงกับกลุ่มแม้แบบสุดท้ายได้คะแนนต่ำ
      const assessed = results.filter((result) => result.assessed);
      const shown = selectGroupResult(assessed.length ? assessed : results);
      primarySurvey = shown?.facing ?? completedWaves[0].facing;
      primaryHasSubmitted = true;
      primaryResponse = shown ? buildStudentFacingSurveyResult({
        id: shown.id, submittedAt: shown.submittedAt, totalScore: shown.totalScore, maxScore: shown.maxScore,
        surveyTitle: shown.facing.title, riskLevel: shown.assessed ? shown.riskLevel : null,
        resultLabel: readSurveyResultLabel(shown.scoringSnapshot), instrumentCode: shown.instrumentCode,
      }) : null;
    }

    // ยังดูรายการและผลเดิมได้หลังถอน โดยซ่อนตัวคำถามจนกว่าจะยินยอมอีกครั้ง
    const canTakeSurvey = describeHealthConsent(consent).granted;
    const pendingIds = new Set(surveysPayload.map(({ id }) => id));
    const [selfAssessments, lastSubmissions] = await Promise.all([
      listSelfAssessments(userId, pendingIds, now),
      prisma.surveyResponse.groupBy({
        by: ["surveyId"],
        where: { studentId: userId, surveyId: { in: [...pendingIds].filter((id) => instrumentSurveyIds.has(id)) } },
        _max: { submittedAt: true },
      }),
    ]);
    const lastBySurvey = new Map(lastSubmissions.map((row) => [row.surveyId, row._max.submittedAt]));
    const toPayload = ({ questions, ...survey }: NonNullable<typeof primarySurvey>) => ({
      ...survey, questions: canTakeSurvey ? questions : [], questionCount: questions.length,
      availableFrom: repeatAvailableFrom(lastBySurvey.get(survey.id), now)?.toISOString() ?? null,
    });
    // รองรับ client เดิม: survey เดี่ยว + hasSubmitted และเพิ่ม surveys[] สำหรับหลายคลื่น
    res.status(200).json({
      survey: primarySurvey ? toPayload(primarySurvey) : null,
      surveys: (surveysPayload.length > 0 ? surveysPayload : primarySurvey ? [primarySurvey] : []).map(toPayload),
      response: primaryResponse,
      hasSubmitted: primaryHasSubmitted && surveysPayload.length === 0,
      selfAssessments,
      ...(siteSettings ? {
        studentAnnouncement: toStudentAnnouncementDto(readStudentAnnouncement(siteSettings.studentAnnouncement), surveysPayload),
      } : {}),
    });
  } catch (error) {
    logger.error("Get active student survey error:", error);
    res.status(500).json({ message: "โหลดแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

const selfStartSchema = z.object({ instrument: z.enum(SELF_START_INSTRUMENTS) }).strict();

/** นักศึกษาเริ่มแบบประเมินเอง ถ้ามีรอบที่รออยู่แล้วจะพาไปรอบนั้น */
export const startSelfAssessment = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const parsed = selfStartSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "กรุณาเลือกแบบประเมินอีกครั้ง" });
    return;
  }
  try {
    const [waveId] = await prisma.$transaction((tx) =>
      assignInstruments(tx, { studentId: userId, instruments: [parsed.data.instrument], now: new Date() }));
    if (!waveId) {
      res.status(409).json({ message: "ยังเริ่มแบบนี้ไม่ได้ ทำแบบเดิมซ้ำได้เมื่อครบ 1 สัปดาห์" });
      return;
    }
    res.status(201).json({ waveId });
  } catch (error) {
    logger.error("survey.self_start_failed", { err: error });
    res.status(500).json({ message: "เปิดแบบประเมินไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

export const submitStudentSurveyResponse = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || !hasAssignedRole(req.user, Role.STUDENT)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const parsed = submitSurveyResponseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      message: "กรุณาตรวจคำตอบแล้วลองส่งแบบสอบถามอีกครั้ง",
      errors: parsed.error.flatten(),
    });
    return;
  }

  try {
    const now = new Date();
    const requestedWaveId = parsed.data.waveId?.trim() || undefined;

    const openWave = await prisma.surveyWave.findFirst({
      where: {
        surveyId: req.params.id,
        ...(requestedWaveId ? { id: requestedWaveId } : {}),
        status: SurveyWaveStatus.OPEN,
        opensAt: { lte: now },
        OR: [{ closesAt: null }, { closesAt: { gte: now } }],
        survey: { status: SurveyStatus.PUBLISHED },
      },
      include: {
        version: {
          select: {
            id: true, version: true, title: true, instrumentCode: true, scoringRulesJson: true,
            questions: { orderBy: { order: "asc" } },
          },
        },
        survey: {
          include: {
            questions: { orderBy: { order: "asc" } },
            eligibilityRule: true,
          },
        },
      },
      orderBy: { opensAt: "desc" },
    });

    if (!openWave) {
      res.status(404).json({ message: "ตอนนี้ทำแบบสอบถามรอบนี้ไม่ได้ กรุณากลับไปดูรายการแบบสอบถาม" });
      return;
    }

    let assignment = await prisma.surveyAssignment.findUnique({
      where: {
        waveId_studentId: {
          waveId: openWave.id,
          studentId: userId,
        },
      },
    });

    if (!assignment) {
      // รอบรายบุคคลทำได้เฉพาะคนที่ระบบมอบให้
      const granted = openWave.kind === SurveyWaveKind.ROUND && await ensureStudentAssignmentIfEligible({
        studentId: userId,
        waveId: openWave.id,
        audienceType: openWave.survey.audienceType,
        rule: toEligibilityRuleInput(openWave.survey.eligibilityRule),
      });
      if (!granted) {
        res.status(404).json({ message: "ตอนนี้ทำแบบสอบถามรอบนี้ไม่ได้ กรุณากลับไปดูรายการแบบสอบถาม" });
        return;
      }
      assignment = await prisma.surveyAssignment.findUnique({
        where: {
          waveId_studentId: {
            waveId: openWave.id,
            studentId: userId,
          },
        },
      });
    }

    if (!assignment || assignment.completedAt) {
      res.status(409).json({ message: "ส่งแบบสอบถามรอบนี้ไปแล้ว กลับไปที่หน้าประเมินได้เลย" });
      return;
    }

    const survey = openWave.survey;
    if (survey.instrumentCode !== SurveyInstrumentCode.CUSTOM) {
      const last = await prisma.surveyResponse.findFirst({
        where: { studentId: userId, surveyId: survey.id }, orderBy: { submittedAt: "desc" }, select: { submittedAt: true },
      });
      const availableFrom = repeatAvailableFrom(last?.submittedAt, now);
      if (availableFrom) {
        res.status(409).json({ message: "ทำแบบเดิมซ้ำได้เมื่อครบ 1 สัปดาห์", availableFrom: availableFrom.toISOString() });
        return;
      }
    }
    const pinnedVersion = openWave.version;
    const questions = questionsForSurveyWave(survey.questions, pinnedVersion?.questions);

    const answerByQuestionId = new Map<string, (typeof parsed.data.answers)[number]>();
    for (const answer of parsed.data.answers) {
      if (answerByQuestionId.has(answer.questionId)) {
        res.status(400).json({ message: "พบคำตอบซ้ำในข้อเดียวกัน กรุณาเปิดแบบสอบถามใหม่แล้วลองส่งอีกครั้ง" });
        return;
      }

      answerByQuestionId.set(answer.questionId, answer);
    }

    const normalizedAnswers: Array<{
      questionId: string;
      value: Prisma.InputJsonValue;
    }> = [];
    const retainedAnswers: NonNullable<ReturnType<typeof buildRetainedSurveyAnswer>>[] = [];

    for (const question of questions) {
      const answer = answerByQuestionId.get(question.id);
      const rawAnswer = answer?.value;

      if (isBlankAnswer(rawAnswer)) {
        if (question.isRequired) {
          res.status(400).json({
            message: `กรุณาตอบข้อ «${question.prompt}» ก่อนส่งแบบสอบถาม`,
          });
          return;
        }

        continue;
      }

      const normalizedValue = normalizeAnswerForQuestion(question, rawAnswer);
      if (normalizedValue === null) {
        res.status(400).json({
          message: `กรุณาตรวจคำตอบของข้อ «${question.prompt}» แล้วลองส่งอีกครั้ง`,
        });
        return;
      }

      normalizedAnswers.push({
        questionId: question.id,
        value: normalizedValue,
      });
      const retained = buildRetainedSurveyAnswer(
        question, normalizedValue, answer?.retainAnswer === true, parsed.data.retainedAnswerAudience,
      );
      if (retained) retainedAnswers.push(retained);
    }

    const questionIds = new Set(questions.map((question) => question.id));
    if (Array.from(answerByQuestionId.keys()).some((questionId) => !questionIds.has(questionId))) {
      res.status(400).json({ message: "รายการคำถามมีการเปลี่ยนแปลง กรุณาเปิดแบบสอบถามใหม่แล้วลองส่งอีกครั้ง" });
      return;
    }

    // กฎคะแนนมาจากเวอร์ชันที่ผูกกับคลื่นเท่านั้น (ไม่รับจาก client)
    const scoringTitle = pinnedVersion?.title ?? survey.title;
    const scoringInstrumentCode = pinnedVersion?.instrumentCode ?? survey.instrumentCode;
    const scoringRules = parseSurveyScoringRules(pinnedVersion?.scoringRulesJson);
    const { totalScore, maxScore, scorePercent, riskLevel, resultLabel, urgent, symptomCount, riskAssessed } = enrichSurveyResponseScores(
      scoringTitle,
      questions,
      normalizedAnswers,
      { scoringRules, instrumentCode: scoringInstrumentCode }
    );
    // แจ้งได้เฉพาะข้อความที่บันทึกไว้และบอกนักศึกษาแล้วว่างานพัฒนานักศึกษาจะเห็น
    const questionById = new Map(questions.map((question) => [question.id, question]));
    const helpRequested = scoringInstrumentCode === SurveyInstrumentCode.GHQ28
      && retainedAnswers.some(({ questionId, value }) => isHelpRequestAnswer(questionById.get(questionId)!, value));
    const scoringSnapshot = buildScoringSnapshot({
      versionId: pinnedVersion?.id ?? null,
      version: pinnedVersion?.version ?? null,
      instrumentCode: scoringInstrumentCode,
      rules: scoringRules,
      riskAssessed,
      resultLabel,
      urgent,
      symptomCount,
      helpRequested,
    });
    const instrument = getSurveyInstrumentLabel(scoringTitle, scoringInstrumentCode);
    const scoredAt = new Date();
    const effectiveInstrument = isGhq28SurveyTitle(scoringTitle) ? SurveyInstrumentCode.GHQ28 : scoringInstrumentCode;

    const { surveyResponse, sendEmail, nextAssessment } = await prisma.$transaction(async (tx) => {
      await requireHealthDataConsentForWrite(tx, userId);
      const created = await tx.surveyResponse.create({
        data: {
          surveyId: survey.id,
          waveId: openWave.id,
          studentId: userId,
          totalScore,
          maxScore,
          scorePercent,
          riskLevel,
          instrument,
          scoredAt,
          versionId: pinnedVersion?.id ?? null,
          scoringSnapshot,
          answers: {
            create: retainedAnswers,
          },
        },
      });

      await tx.surveyAssignment.update({
        where: { id: assignment!.id },
        data: { completedAt: scoredAt },
      });

      const shouldAlert = await shouldAlertFollowUp(tx, {
        studentId: userId, instrumentCode: effectiveInstrument, riskLevel, urgent, now: created.submittedAt,
      });
      const sendEmail = await createSurveyScreeningAlerts(tx, {
        studentId: userId,
        responseId: created.id,
        riskLevel: shouldAlert ? riskLevel : RiskLevel.NORMAL,
        urgent,
        helpRequested,
      });
      await assignInstruments(tx, {
        studentId: userId,
        instruments: nextInstruments({ instrumentCode: effectiveInstrument, totalScore, symptomCount, urgent }),
        now: scoredAt,
      });
      const nextAssessment = await findNextAssessment(tx, userId, scoredAt);
      await writeAuditLog({
        actorUserId: userId,
        action: "student.survey.submit",
        entityType: "SurveyResponse",
        entityId: created.id,
        description: formatAuditMetadata({ op: "submit", surveyId: survey.id }),
        ipAddress: getRequestIpAddress(req),
      }, tx);
      return { surveyResponse: created, sendEmail, nextAssessment };
    });

    // ส่งสรุปผลให้นิสิตดูหลังทำแบบ (ตามเกณฑ์ในคำอธิบายแบบประเมิน)
    res.status(201).json({
      message: "Survey response submitted successfully",
      supportRecommended: isSurveySupportRecommended(surveyResponse.riskLevel),
      // บอกเพียงว่าจะมีคนติดต่อ ไม่บอกระดับ
      followUpExpected: helpRequested || surveyResponse.riskLevel !== RiskLevel.NORMAL,
      helpRequested,
      nextAssessment,
      response: buildStudentFacingSurveyResult({
        id: surveyResponse.id,
        submittedAt: surveyResponse.submittedAt,
        totalScore: surveyResponse.totalScore,
        maxScore: surveyResponse.maxScore,
        surveyTitle: scoringTitle,
        riskLevel: riskAssessed ? surveyResponse.riskLevel : null,
        resultLabel,
        instrumentCode: effectiveInstrument,
      }),
    });
    // อีเมลเสริมเริ่มหลัง commit และไม่เปลี่ยนผลการส่งแบบประเมิน
    void sendEmail?.().catch(() => logger.error("screening.email_failed"));
  } catch (error) {
    if (sendHealthDataConsentError(error, res)) return;
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      res.status(409).json({ message: "ส่งแบบสอบถามรอบนี้ไปแล้ว กลับไปที่หน้าประเมินได้เลย" });
      return;
    }

    logger.error("[survey] Failed to submit survey response", {
      code: error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "unknown_error",
    });
    res.status(500).json({ message: "ส่งแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};
