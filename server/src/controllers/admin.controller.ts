import { Prisma, Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { Request, Response } from "express";
import { z } from "zod";
import { importOnboardingHint, issuedCredential } from "../lib/issued-credential";
import { officeRoomSchema } from "../lib/account-profile";
import { getRequestIpAddress, writeAuditLog } from "../lib/audit-log";
import { deleteAdminManagedAccount } from "../lib/admin-account-deletion";
import { isLastActiveAdmin, lockActiveAdminChanges } from "../lib/active-admin-lock";
import { adminRosterQuerySchema, buildAdminRosterWhere } from "../lib/admin-roster";
import { formatAuditMetadata, getAdminUserAuditMetadata } from "../lib/audit-metadata";
import { buildExecutiveDashboardStats } from "../lib/executive-analytics";
import { loadMemberReport } from "../lib/member-report";
import { normalizePersonNameForRole } from "../lib/name-prefix";
import { prisma } from "../lib/prisma";
import { openDueSpecialistRequests } from "../lib/specialist-request-escalation";
import { accountStatusData, scheduledDeletionDate } from "../lib/account-retention";
import {
  buildUserHasRoleWhere,
  getAssignedRoles,
  hasAssignedRole,
  managedStaffRoleValues,
  ManagedStaffRole,
  splitPrimaryAndAdditionalStaffRoles,
} from "../lib/roles";
import { normalizeStudentPhoneInput } from "../lib/student-contact-phones";
import { MAX_STUDY_YEAR, MIN_STUDY_YEAR, normalizeStudyYear } from "../lib/study-year";
import {
  planStudyYearPromotion,
  promoteStudyYears,
  STUDY_YEAR_PROMOTION_ACTION,
  studyYearPromotionSchema,
} from "../lib/study-year-promotion";
import { generateNextStaffEmployeeId } from "../lib/staff-employee-id";
import { createTemporaryPassword } from "../lib/temporary-password";
import { formatStudentIdForResponse } from "../lib/user-format";
import {
  buildAuditLogCreatedAtFilter,
  listAuditLogsQuerySchema,
} from "../validators/audit-logs";
import { logger } from "../lib/logger";
import { latestAdvisorAssignmentOrder } from "../lib/student-care";
import { notifyOrphanedCases } from "../lib/case-takeover";

const DEFAULT_IMPORT_BCRYPT_ROUNDS = 10;
const DEFAULT_IMPORT_CONCURRENCY = 12;
const ADMIN_LIST_MAX_RESULTS = 2500;
const STUDENT_ID_PATTERN = /^\d{9}-\d$/;
const STUDENT_ID_FORMAT_MESSAGE = "Student ID must be in the format 663380696-6";
const SECTION_REQUIRED_MESSAGE = "Section is required";
const SECTION_LENGTH_MESSAGE = "Section must be 50 characters or fewer";

const parsePositiveIntFromEnv = (value: string | undefined, fallback: number): number => {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
};

const IMPORT_BCRYPT_ROUNDS = parsePositiveIntFromEnv(
  process.env.STUDENT_IMPORT_BCRYPT_ROUNDS,
  DEFAULT_IMPORT_BCRYPT_ROUNDS
);

const IMPORT_CONCURRENCY = Math.max(
  1,
  Math.min(
    parsePositiveIntFromEnv(process.env.STUDENT_IMPORT_CONCURRENCY, DEFAULT_IMPORT_CONCURRENCY),
    32
  )
);

const runWithConcurrency = async <T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> => {
  if (items.length === 0) {
    return;
  }

  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const currentIndex = nextIndex;
      nextIndex += 1;

      if (currentIndex >= items.length) {
        return;
      }

      await worker(items[currentIndex], currentIndex);
    }
  });

  await Promise.all(runners);
};

const PROGRAM_MAX_LENGTH = 120;
const importStudentRowSchema = z.object({
  studentId: z.string().trim().min(1),
  name: z.string().trim().min(2).max(120),
  email: z.union([z.string().trim().email(), z.literal(""), z.undefined()]).optional(),
  studyYear: z.coerce.number().int().min(MIN_STUDY_YEAR).max(MAX_STUDY_YEAR),
  section: z.string().trim().min(1).max(50),
  phone: z.string().trim().max(32).optional(),
  guardianPhone: z.string().trim().max(32).optional(),
  program: z.string().trim().max(PROGRAM_MAX_LENGTH).optional(),
});

const importStudentsSchema = z.object({
  rows: z.array(importStudentRowSchema).min(1).max(2000),
});

const checkExistingStudentsSchema = z.object({
  studentIds: z.array(z.string().trim().min(1)).min(1).max(2000),
  emails: z.array(z.string().trim().max(320)).max(2000).optional(),
});

const listStudentsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
});

const listUsersQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
});


const studentStatusSchema = z.enum(["active", "inactive"]);
const managedRoleSchema = z.nativeEnum(Role);
const managedStaffRoleSchema = z.enum(managedStaffRoleValues);

const instructorIdsSchema = z.array(z.string().trim().min(1)).max(20);

const createStudentSchema = z
  .object({
    studentId: z.string().trim().min(1),
    name: z.string().trim().min(2).max(120),
    email: z.union([z.string().trim().email(), z.literal(""), z.undefined()]).optional(),
    studyYear: z.coerce.number().int().min(MIN_STUDY_YEAR).max(MAX_STUDY_YEAR),
    section: z.string().trim().min(1).max(50),
    status: studentStatusSchema,
  })
  .strict();

const managedUserSchema = z
  .object({
    role: managedRoleSchema.optional(),
    roles: z.array(managedStaffRoleSchema).min(1).max(managedStaffRoleValues.length).optional(),
    studentId: z.string().trim().optional(),
    employeeId: z.string().trim().optional(),
    advisorId: z.union([z.string().trim(), z.literal(""), z.null(), z.undefined()]).optional(),
    instructorIds: instructorIdsSchema.optional(),
    studyYear: z.coerce.number().int().min(MIN_STUDY_YEAR).max(MAX_STUDY_YEAR).nullable().optional(),
    section: z.union([z.string().trim().max(50), z.literal(""), z.null(), z.undefined()]).optional(),
    program: z.string().trim().max(PROGRAM_MAX_LENGTH).nullable().optional(),
    officeRoom: officeRoomSchema.optional(),
    name: z.string().trim().min(2).max(120),
    email: z.union([z.string().trim().email(), z.literal(""), z.undefined()]).optional(),
    status: studentStatusSchema,
  })
  .strict()
  .superRefine((data, context) => {
    const explicitRole = data.role;
    const selectedRoles = data.roles || (explicitRole ? [explicitRole as ManagedStaffRole] : []);

    if (selectedRoles.length === 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["roles"],
        message: "At least one role is required",
      });
      return;
    }

    const containsStudentRole = selectedRoles.includes(Role.STUDENT as never);

    if (containsStudentRole && selectedRoles.length > 1) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["roles"],
        message: "Student accounts cannot have multiple roles",
      });
    }
  });

const updateStudentSchema = z
  .object({
    studentId: z.string().trim().min(1),
    name: z.string().trim().min(2).max(120),
    email: z.union([z.string().trim().email(), z.literal(""), z.undefined()]).optional(),
    studyYear: z.coerce.number().int().min(MIN_STUDY_YEAR).max(MAX_STUDY_YEAR),
    section: z.string().trim().min(1).max(50),
    status: studentStatusSchema,
  })
  .strict();

const assignAdvisorStudentsSchema = z
  .object({
    advisorId: z.string().trim().min(1),
    studentIds: z.array(z.string().trim().min(1)).min(1).max(500),
  })
  .strict();

const importStaffRowSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email(),
    roles: z.array(managedStaffRoleSchema).min(1).max(managedStaffRoleValues.length),
    officeRoom: officeRoomSchema.optional(),
  })
  .strict();

const importStaffUsersSchema = z
  .object({
    rows: z.array(importStaffRowSchema).min(1).max(2000),
  })
  .strict();

const checkExistingStaffUsersSchema = z
  .object({
    emails: z.array(z.string().trim().email()).min(1).max(2000),
  })
  .strict();

type StudentRecord = {
  id: string;
  studentId: string | null;
  name: string;
  email: string | null;
  studyYear: number | null;
  section: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type ImportStudentRow = {
  studentId: string;
  name: string;
  /** null = ไฟล์ไม่มีอีเมล (ไม่ลบค่าเดิม) */
  email: string | null;
  studyYear: number;
  section: string;
  /** undefined = ไม่ได้ส่งมา (ไม่แก้ค่าเดิม) */
  phone?: string;
  guardianPhone?: string;
  program?: string;
};

type ImportStaffRow = {
  name: string;
  email: string;
  roles: ManagedStaffRole[];
  /** undefined = ไฟล์ไม่ได้กรอก คงค่าเดิมไว้ */
  officeRoom?: string;
};

type ImportAuditOutcome = "success" | "partial" | "failed";

type ImportAuditSummary = {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
};

const resolveImportAuditOutcome = (summary: ImportAuditSummary): ImportAuditOutcome => {
  const completedCount = summary.created + summary.updated + summary.skipped;

  if (summary.failed <= 0) {
    return "success";
  }

  return completedCount > 0 ? "partial" : "failed";
};

const summarizeImportFailureReasons = (
  failures: Array<{ reason: string }>,
  limit = 2
): string | null => {
  if (failures.length === 0) {
    return null;
  }

  const counts = new Map<string, number>();

  for (const failure of failures) {
    const normalizedReason = failure.reason.replace(/[|\r\n]+/g, " ").trim();
    counts.set(normalizedReason, (counts.get(normalizedReason) || 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([reason, count]) => `${count}x ${reason}`)
    .join("; ");
};

const buildImportAuditDescription = (
  batch: "student" | "staff",
  summary: ImportAuditSummary,
  failures: Array<{ reason: string }> = [],
  failedUnexpected = false
): string => {
  return formatAuditMetadata({
    batch,
    outcome: resolveImportAuditOutcome(summary),
    total: summary.total,
    created: summary.created,
    updated: summary.updated,
    skipped: summary.skipped,
    failed: summary.failed,
    issueKinds: summarizeImportFailureReasons(failures) || undefined,
    unexpectedError: failedUnexpected || undefined,
  });
};

const normalizeStudentId = (raw: string): string => {
  const normalized = raw.trim();
  if (!STUDENT_ID_PATTERN.test(normalized)) {
    throw new Error(STUDENT_ID_FORMAT_MESSAGE);
  }

  return normalized;
};

const normalizeEmail = (raw?: string | null): string | null => {
  if (!raw) {
    return null;
  }

  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.toLowerCase() : null;
};

const normalizeSection = (raw?: string | null): string => {
  const trimmed = raw?.trim() || "";
  if (!trimmed) {
    throw new Error(SECTION_REQUIRED_MESSAGE);
  }

  if (trimmed.length > 50) {
    throw new Error(SECTION_LENGTH_MESSAGE);
  }

  return trimmed;
};

const normalizeComparableSection = (raw?: string | null): string => (raw?.trim() || "").toLowerCase();

const normalizeAdvisorId = (raw?: string | null): string | null => {
  const trimmed = raw?.trim() || "";
  return trimmed.length > 0 ? trimmed : null;
};

const normalizeInstructorIds = (raw?: string[] | null): string[] =>
  Array.from(new Set((raw || []).map((value) => value.trim()).filter(Boolean)));

const activeInstructorAssignmentSelect = {
  where: {
    isActive: true,
  },
  select: {
    instructor: {
      select: {
        id: true,
        name: true,
      },
    },
  },
} as const;

const syncStudentAdvisorAssignment = async (
  tx: Prisma.TransactionClient,
  studentId: string,
  advisorId: string | null
): Promise<{ advisorId: string | null; advisorName: string | null }> => {
  await tx.studentAdvisorAssignment.updateMany({
    where: {
      studentId,
      isActive: true,
    },
    data: {
      isActive: false,
    },
  });

  if (!advisorId) {
    return {
      advisorId: null,
      advisorName: null,
    };
  }

  const advisor = await tx.user.findFirst({
    where: {
      id: advisorId,
      ...buildUserHasRoleWhere(Role.ADVISOR),
      isActive: true,
    },
    select: {
      id: true,
      name: true,
    },
  });

  if (!advisor) {
    throw new Error("Advisor not found");
  }

  await tx.studentAdvisorAssignment.create({
    data: {
      studentId,
      advisorId: advisor.id,
      isActive: true,
    },
  });

  return {
    advisorId: advisor.id,
    advisorName: advisor.name,
  };
};

const syncStudentInstructorAssignments = async (
  tx: Prisma.TransactionClient,
  studentId: string,
  instructorIds: string[]
): Promise<Array<{ id: string; name: string }>> => {
  const uniqueIds = normalizeInstructorIds(instructorIds);
  const instructors =
    uniqueIds.length === 0
      ? []
      : await tx.user.findMany({
          where: {
            id: {
              in: uniqueIds,
            },
            ...buildUserHasRoleWhere(Role.INSTRUCTOR),
            isActive: true,
          },
          select: {
            id: true,
            name: true,
          },
        });

  if (instructors.length !== uniqueIds.length) {
    throw new Error("Instructor not found");
  }

  await tx.studentInstructorAssignment.updateMany({
    where: {
      studentId,
      isActive: true,
      ...(uniqueIds.length > 0
        ? {
            instructorId: {
              notIn: uniqueIds,
            },
          }
        : {}),
    },
    data: {
      isActive: false,
    },
  });

  for (const instructor of instructors) {
    await tx.studentInstructorAssignment.upsert({
      where: {
        studentId_instructorId: {
          studentId,
          instructorId: instructor.id,
        },
      },
      update: {
        isActive: true,
        assignedAt: new Date(),
      },
      create: {
        studentId,
        instructorId: instructor.id,
        isActive: true,
      },
    });
  }

  return instructors.map((instructor) => ({
    id: instructor.id,
    name: instructor.name,
  }));
};

/** ชื่อหลักสูตรที่เว้นวรรคต่างกันถือเป็นหลักสูตรเดียวกัน ค่าว่างเป็น null */
const normalizeProgram = (value?: string | null): string | null => value?.replace(/\s+/g, " ").trim() || null;

const hasStudentProfileChanges = (
  student: Pick<StudentRecord, "name" | "email" | "studyYear" | "section" | "isActive"> & {
    phone?: string | null;
    guardianPhone?: string | null;
    program?: string | null;
  },
  row: ImportStudentRow
): boolean =>
  (row.phone !== undefined && row.phone !== student.phone) ||
  (row.guardianPhone !== undefined && row.guardianPhone !== student.guardianPhone) ||
  (row.program !== undefined && row.program !== student.program) ||
  normalizePersonNameForRole(student.name, Role.STUDENT) !==
  normalizePersonNameForRole(row.name, Role.STUDENT) ||
  (row.email !== null && normalizeEmail(student.email) !== row.email) ||
  student.studyYear !== row.studyYear ||
  normalizeComparableSection(student.section) !== normalizeComparableSection(row.section) ||
  !student.isActive;

const hasStaffProfileChanges = (
  user: {
    name: string;
    email: string | null;
    role: Role;
    additionalRoles?: Role[] | null;
    officeRoom: string | null;
    isActive: boolean;
  },
  row: ImportStaffRow
): boolean => {
  const existingRoles = getAssignedRoles(user);
  const nextRoles = splitPrimaryAndAdditionalStaffRoles(row.roles).assignedRoles;
  const primaryRole = nextRoles[0] ?? Role.ADVISOR;

  return (
    normalizePersonNameForRole(user.name, primaryRole) !==
    normalizePersonNameForRole(row.name, primaryRole) ||
    normalizeEmail(user.email) !== normalizeEmail(row.email) ||
    existingRoles.length !== nextRoles.length ||
    existingRoles.some((role, index) => role !== nextRoles[index]) ||
    (row.officeRoom !== undefined && row.officeRoom !== user.officeRoom) ||
    !user.isActive
  );
};

type ExistingStaffImportUser = {
  id: string;
  name: string;
  email: string | null;
  employeeId: string | null;
  role: Role;
  additionalRoles?: Role[] | null;
  officeRoom: string | null;
  isActive: boolean;
};

const mapStudent = (user: StudentRecord) => ({
  id: user.id,
  studentId: formatStudentIdForResponse(user.studentId),
  name: user.name,
  email: user.email,
  studyYear: user.studyYear ?? null,
  section: user.section ?? null,
  status: user.isActive ? "active" : "inactive",
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

const mapStaff = (user: {
  id: string;
  name: string;
  email: string | null;
  employeeId: string | null;
  role: Role;
  additionalRoles?: Role[];
}) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  employeeId: user.employeeId,
  role: user.role,
  roles: getAssignedRoles({
    role: user.role,
    additionalRoles: user.additionalRoles || [],
  }),
});

const mapManagedUser = (user: {
  id: string;
  name: string;
  email: string | null;
  studentId: string | null;
  employeeId: string | null;
  studyYear: number | null;
  section: string | null;
  program: string | null;
  officeRoom: string | null;
  role: Role;
  additionalRoles?: Role[];
  isActive: boolean;
  deactivatedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  studentAssignments?: Array<{
    advisor: {
      id: string;
      name: string;
    };
  }>;
  studentInstructorAssignments?: Array<{
    instructor: {
      id: string;
      name: string;
    };
  }>;
}) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  studentId: formatStudentIdForResponse(user.studentId),
  employeeId: user.employeeId,
  studyYear: user.studyYear ?? null,
  section: user.section ?? null,
  program: user.program,
  officeRoom: user.officeRoom,
  role: user.role,
  roles: getAssignedRoles({
    role: user.role,
    additionalRoles: user.additionalRoles || [],
  }),
  advisorId: user.studentAssignments?.[0]?.advisor.id ?? null,
  advisorName: user.studentAssignments?.[0]?.advisor.name ?? null,
  instructorIds: (user.studentInstructorAssignments || []).map((assignment) => assignment.instructor.id),
  instructorNames: (user.studentInstructorAssignments || []).map((assignment) => assignment.instructor.name),
  status: user.isActive ? "active" : "inactive",
  deletionDate: scheduledDeletionDate(user),
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

const normalizeEmployeeId = (raw?: string): string | null => {
  const trimmed = raw?.trim() || "";
  return trimmed.length > 0 ? trimmed : null;
};

const parseManagedUserPayload = (
  input: z.infer<typeof managedUserSchema>,
  options?: {
    allowGeneratedEmployeeId?: boolean;
  }
) => {
  const selectedRoles = input.roles?.length
    ? input.roles
    : input.role
      ? [input.role]
      : [];
  const email = normalizeEmail(input.email);
  const employeeId = normalizeEmployeeId(input.employeeId);
  const advisorId = normalizeAdvisorId(input.advisorId);
  const instructorIds = normalizeInstructorIds(input.instructorIds);
  let studentId: string | null = null;
  let studyYear: number | null = null;
  let section: string | null = null;
  let role: Role;
  let roles: Role[] = [];
  let additionalRoles: Role[] = [];

  if (selectedRoles.length === 1 && selectedRoles[0] === Role.STUDENT) {
    role = Role.STUDENT;
    roles = [Role.STUDENT];
    studentId = normalizeStudentId(input.studentId || "");
    studyYear = normalizeStudyYear(input.studyYear ?? Number.NaN);
    section = normalizeSection(input.section);
  } else {
    const resolvedRoles = splitPrimaryAndAdditionalStaffRoles(selectedRoles);
    role = resolvedRoles.primaryRole;
    roles = resolvedRoles.assignedRoles;
    additionalRoles = resolvedRoles.additionalRoles;

    if (!employeeId && !options?.allowGeneratedEmployeeId) {
      throw new Error("Employee ID is required for non-student roles");
    }

    if (!email) {
      throw new Error("Email is required for non-student roles");
    }
  }

  if (role !== Role.STUDENT && !employeeId && !options?.allowGeneratedEmployeeId) {
    throw new Error("Employee ID is required for non-student roles");
  }

  return {
    role,
    roles,
    additionalRoles,
    studentId,
    employeeId: role === Role.STUDENT ? null : employeeId,
    advisorId: role === Role.STUDENT ? advisorId : null,
    instructorIds: role === Role.STUDENT ? instructorIds : [],
    studyYear: role === Role.STUDENT ? studyYear : null,
    section: role === Role.STUDENT ? section : null,
    // undefined = ไม่ได้ส่งมา จึงคงหลักสูตรเดิม
    program: role === Role.STUDENT ? input.program === undefined ? undefined : normalizeProgram(input.program) : null,
    // undefined = ไม่ได้ส่งมา จึงคงห้องพักเดิม
    officeRoom: role === Role.STUDENT || input.officeRoom === undefined ? undefined : input.officeRoom || null,
    name: normalizePersonNameForRole(input.name, role),
    email,
    isActive: input.status === "active",
  };
};

export const listStudents = async (req: Request, res: Response): Promise<void> => {
  const parsed = listStudentsQuerySchema.safeParse(req.query);

  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid query",
      errors: parsed.error.flatten(),
    });
    return;
  }

  const search = parsed.data.search?.trim();

  try {
    const students = await prisma.user.findMany({
      where: {
        role: Role.STUDENT,
        ...(search
          ? {
              OR: [
                { studentId: { contains: search, mode: "insensitive" } },
                { name: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        studentId: true,
        name: true,
        email: true,
        studyYear: true,
        section: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: {
        createdAt: "desc",
      },
      take: ADMIN_LIST_MAX_RESULTS,
    });

    res.status(200).json({
      students: students.map(mapStudent),
      total: students.length,
    });
  } catch (error) {
    logger.error("List students error:", error);
    res.status(500).json({ message: "Failed to list students" });
  }
};

const managedUserSelect = {
  id: true,
  name: true,
  email: true,
  studentId: true,
  employeeId: true,
  studyYear: true,
  section: true,
  program: true,
  officeRoom: true,
  role: true,
  additionalRoles: true,
  isActive: true,
  deactivatedAt: true,
  createdAt: true,
  updatedAt: true,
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
  studentInstructorAssignments: activeInstructorAssignmentSelect,
} satisfies Prisma.UserSelect;

/** ส่งทะเบียนทีละหน้า พร้อมจำนวนจริงและยอดชั้นปีสำหรับการเลื่อนชั้น */
export const listAdminRoster = async (req: Request, res: Response): Promise<void> => {
  const parsed = adminRosterQuerySchema.safeParse(req.query);
  const actorUserId = req.user?.userId;
  if (!actorUserId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid query", errors: parsed.error.flatten() });
    return;
  }

  const query = parsed.data;
  const where = buildAdminRosterWhere(query, actorUserId);
  try {
    const result = await prisma.$transaction(async (tx) => {
      const total = await tx.user.count({ where });
      const page = Math.min(query.page, Math.max(1, Math.ceil(total / query.pageSize)));
      const rows = await tx.user.findMany({
        where,
        select: managedUserSelect,
        orderBy: [{ role: "asc" }, { name: "asc" }, { id: "asc" }],
        skip: (page - 1) * query.pageSize,
        take: query.pageSize,
      });
      const years = query.directory === "students" ? await tx.user.groupBy({
        by: ["studyYear"],
        where: { role: Role.STUDENT, studyYear: { not: null } },
        _count: { _all: true },
        orderBy: { studyYear: "asc" },
      }) : [];
      return { users: rows.map(mapManagedUser), total, page, yearCounts: years.map((year) => ({
        studyYear: year.studyYear,
        count: year._count._all,
      })) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    res.json(result);
  } catch {
    res.status(500).json({ message: "Failed to list directory" });
  }
};

/** ส่งรายชื่อทั้งหมดตามตัวกรองเดียวกับหน้าทะเบียน บันทึกผู้ดาวน์โหลดก่อนส่งข้อมูลทุกครั้ง */
export const exportAdminRoster = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  if (!actorUserId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  const parsed = adminRosterQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "ตัวกรองรายชื่อไม่ถูกต้อง" });
    return;
  }
  try {
    const rows = await prisma.user.findMany({
      where: buildAdminRosterWhere(parsed.data, actorUserId),
      select: managedUserSelect,
      orderBy: [{ role: "asc" }, { name: "asc" }, { id: "asc" }],
    });
    await writeAuditLog({
      actorUserId,
      action: "admin.roster.export",
      entityType: "User",
      description: formatAuditMetadata({ directory: parsed.data.directory, count: rows.length }),
      ipAddress: getRequestIpAddress(req),
    });
    res.json({ users: rows.map(mapManagedUser) });
  } catch {
    logger.error("admin.roster_export_failed");
    res.status(500).json({ message: "ส่งออกรายชื่อไม่สำเร็จ กรุณาลองอีกครั้ง" });
  }
};

/** นับจำนวนบัญชีทั้งระบบจากฐานข้อมูลโดยตรงสำหรับหน้าแรกของแอดมิน */
export const getAdminRosterSummary = async (_req: Request, res: Response): Promise<void> => {
  try {
    const groups = await prisma.user.groupBy({ by: ["role", "isActive"], _count: { _all: true } });
    let students = 0;
    let staff = 0;
    let activeAccounts = 0;
    let activeStudents = 0;
    for (const group of groups) {
      const count = group._count._all;
      if (group.role === Role.STUDENT) {
        students += count;
        if (group.isActive) activeStudents += count;
      } else staff += count;
      if (group.isActive) activeAccounts += count;
    }
    res.json({ students, staff, activeAccounts, activeStudents });
  } catch {
    res.status(500).json({ message: "Failed to count accounts" });
  }
};

export const listUsers = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  const parsed = listUsersQuerySchema.safeParse(req.query);

  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid query",
      errors: parsed.error.flatten(),
    });
    return;
  }

  const search = parsed.data.search?.trim();

  try {
    const where: Prisma.UserWhereInput = {
      ...(actorUserId
        ? {
            id: {
              not: actorUserId,
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              {
                name: {
                  contains: search,
                  mode: "insensitive",
                },
              },
              {
                email: {
                  contains: search,
                  mode: "insensitive",
                },
              },
              {
                studentId: {
                  contains: search,
                  mode: "insensitive",
                },
              },
              {
                employeeId: {
                  contains: search,
                  mode: "insensitive",
                },
              },
            ],
          }
        : {}),
    };

    const users = await prisma.user.findMany({
      where,
      select: managedUserSelect,
      orderBy: [{ role: "asc" }, { name: "asc" }],
      take: ADMIN_LIST_MAX_RESULTS,
    });

    res.status(200).json({
      users: users.map(mapManagedUser),
      total: users.length,
    });
  } catch (error) {
    logger.error("List users error:", error);
    res.status(500).json({ message: "Failed to list users" });
  }
};

export const createStudent = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  const parsed = createStudentSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsed.error.flatten(),
    });
    return;
  }

  let studentId: string;
  try {
    studentId = normalizeStudentId(parsed.data.studentId);
  } catch (error) {
    res.status(400).json({
      message: error instanceof Error ? error.message : "Invalid studentId",
    });
    return;
  }

  const email = normalizeEmail(parsed.data.email);
  const studyYear = normalizeStudyYear(parsed.data.studyYear);
  const section = normalizeSection(parsed.data.section);

  try {
    const conflict = await prisma.user.findFirst({
      where: {
        OR: [{ studentId }, ...(email ? [{ email }] : [])],
      },
      select: {
        id: true,
      },
    });

    if (conflict) {
      res.status(409).json({ message: "Student ID or email already exists" });
      return;
    }

    const temporaryPassword = createTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);

    const created = await prisma.user.create({
      data: {
        studentId,
        name: normalizePersonNameForRole(parsed.data.name, Role.STUDENT),
        email,
        studyYear,
        section,
        role: Role.STUDENT,
        password: passwordHash,
        mustChangePassword: true,
        ...accountStatusData(parsed.data.status === "active"),
      },
      select: {
        id: true,
        studentId: true,
        name: true,
        email: true,
        studyYear: true,
        section: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    const auditMetadata = getAdminUserAuditMetadata(Role.STUDENT);

    await writeAuditLog({
      actorUserId,
      action: `${auditMetadata.actionPrefix}.create`,
      entityType: auditMetadata.entityType,
      entityId: created.id,
      description: formatAuditMetadata({
        op: "create",
        role: Role.STUDENT,
        studentId,
      }),
      ipAddress: getRequestIpAddress(req),
    });

    res.setHeader("Cache-Control", "no-store");
    res.status(201).json({
      message: "Student created successfully",
      student: mapStudent(created),
      ...issuedCredential(temporaryPassword),
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      res.status(409).json({ message: "Student ID or email already exists" });
      return;
    }

    logger.error("Create student error:", error);
    res.status(500).json({ message: "Failed to create student" });
  }
};

export const createUser = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  const parsed = managedUserSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsed.error.flatten(),
    });
    return;
  }

  let payload: ReturnType<typeof parseManagedUserPayload>;
  try {
    payload = parseManagedUserPayload(parsed.data, {
      allowGeneratedEmployeeId: true,
    });
  } catch (error) {
    res.status(400).json({
      message: error instanceof Error ? error.message : "Invalid user payload",
    });
    return;
  }

  try {
    const conflict = await prisma.user.findFirst({
      where: {
        OR: [
          ...(payload.studentId ? [{ studentId: payload.studentId }] : []),
          ...(payload.employeeId ? [{ employeeId: payload.employeeId }] : []),
          ...(payload.email ? [{ email: payload.email }] : []),
        ],
      },
      select: {
        id: true,
      },
    });

    if (conflict) {
      res.status(409).json({ message: "Student ID, employee ID or email already exists" });
      return;
    }

    const temporaryPassword = createTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    const shouldAutoGenerateEmployeeId = payload.role !== Role.STUDENT && !payload.employeeId;
    let created: Parameters<typeof mapManagedUser>[0] | null = null;

    for (let attempt = 0; attempt < (shouldAutoGenerateEmployeeId ? 3 : 1); attempt += 1) {
      try {
        created = await prisma.$transaction(async (tx) => {
          const resolvedEmployeeId =
            payload.role === Role.STUDENT
              ? payload.employeeId
              : payload.employeeId ?? (await generateNextStaffEmployeeId(tx, payload.role));

          const createdUser = await tx.user.create({
            data: {
              name: payload.name,
              email: payload.email,
              role: payload.role,
              additionalRoles: payload.additionalRoles,
              studentId: payload.studentId,
              employeeId: resolvedEmployeeId,
              studyYear: payload.studyYear,
              section: payload.section,
              program: payload.program,
              officeRoom: payload.officeRoom,
              ...accountStatusData(payload.isActive),
              password: passwordHash,
              mustChangePassword: true,
            },
            select: {
              id: true,
            },
          });

          if (payload.role === Role.STUDENT) {
            await syncStudentAdvisorAssignment(tx, createdUser.id, payload.advisorId);
            await syncStudentInstructorAssignments(tx, createdUser.id, payload.instructorIds);
          }

          return tx.user.findUniqueOrThrow({
            where: {
              id: createdUser.id,
            },
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              additionalRoles: true,
              studentId: true,
              employeeId: true,
              studyYear: true,
              section: true,
              program: true,
              officeRoom: true,
              isActive: true,
              createdAt: true,
              updatedAt: true,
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
              studentInstructorAssignments: activeInstructorAssignmentSelect,
            },
          });
        });

        break;
      } catch (error) {
        const shouldRetryGeneratedEmployeeId =
          shouldAutoGenerateEmployeeId &&
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002" &&
          attempt < 2;

        if (shouldRetryGeneratedEmployeeId) {
          continue;
        }

        throw error;
      }
    }

    if (!created) {
      throw new Error("Failed to create user");
    }

    const auditMetadata = getAdminUserAuditMetadata(payload.role);

    await writeAuditLog({
      actorUserId,
      action: `${auditMetadata.actionPrefix}.create`,
      entityType: auditMetadata.entityType,
      entityId: created.id,
      description: formatAuditMetadata({
        op: "create",
        role: payload.role,
        studentId: payload.studentId || undefined,
        employeeId: payload.employeeId || undefined,
      }),
      ipAddress: getRequestIpAddress(req),
    });

    res.setHeader("Cache-Control", "no-store");
    res.status(201).json({
      message: "User created successfully",
      user: mapManagedUser(created),
      ...issuedCredential(temporaryPassword),
    });
  } catch (error) {
    if (error instanceof Error && (error.message === "Advisor not found" || error.message === "Instructor not found")) {
      res.status(404).json({ message: error.message });
      return;
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      res.status(409).json({ message: "Student ID, employee ID or email already exists" });
      return;
    }

    logger.error("Create user error:", error);
    res.status(500).json({ message: "Failed to create user" });
  }
};

export const updateStudent = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  const studentUserId = req.params.id;
  const parsed = updateStudentSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsed.error.flatten(),
    });
    return;
  }

  let studentId: string;
  try {
    studentId = normalizeStudentId(parsed.data.studentId);
  } catch (error) {
    res.status(400).json({
      message: error instanceof Error ? error.message : "Invalid studentId",
    });
    return;
  }

  const email = normalizeEmail(parsed.data.email);
  const studyYear = normalizeStudyYear(parsed.data.studyYear);
  const section = normalizeSection(parsed.data.section);

  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockActiveAdminChanges(tx);
      const existing = await tx.user.findFirst({
        where: {
          id: studentUserId,
          role: Role.STUDENT,
        },
        select: {
          id: true,
          role: true,
          additionalRoles: true,
          isActive: true,
        },
      });

      if (!existing) {
        return { status: 404, message: "Student not found" } as const;
      }

      if (parsed.data.status !== "active" && existing.isActive && hasAssignedRole(existing, Role.ADMIN)) {
        if (actorUserId === studentUserId) {
          return { status: 409, message: "เปลี่ยนสิทธิ์ผู้ดูแลหรือปิดใช้งานบัญชีที่กำลังใช้อยู่ไม่ได้" } as const;
        }
        if (await isLastActiveAdmin(tx, existing)) {
          return { status: 409, message: "ระบบต้องมีบัญชีผู้ดูแลที่เปิดใช้งานอย่างน้อย 1 บัญชี" } as const;
        }
      }

      const conflict = await tx.user.findFirst({
        where: {
          id: { not: studentUserId },
          OR: [{ studentId }, ...(email ? [{ email }] : [])],
        },
        select: {
          id: true,
        },
      });

      if (conflict) {
        return { status: 409, message: "Student ID or email already exists" } as const;
      }

      const updated = await tx.user.update({
        where: { id: studentUserId },
        data: {
          studentId,
          name: normalizePersonNameForRole(parsed.data.name, Role.STUDENT),
          email,
          studyYear,
          section,
          ...accountStatusData(parsed.data.status === "active", existing.isActive),
        },
        select: {
          id: true,
          studentId: true,
          name: true,
          email: true,
          studyYear: true,
          section: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      const auditMetadata = getAdminUserAuditMetadata(Role.STUDENT);

      await writeAuditLog({
        actorUserId,
        action: `${auditMetadata.actionPrefix}.update`,
        entityType: auditMetadata.entityType,
        entityId: updated.id,
        description: formatAuditMetadata({
          op: "update",
          role: Role.STUDENT,
          studentId,
        }),
        ipAddress: getRequestIpAddress(req),
      }, tx);
      return { status: 200, updated } as const;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });

    if (result.status !== 200) {
      res.status(result.status).json({ message: result.message });
      return;
    }

    res.status(200).json({
      message: "Student updated successfully",
      student: mapStudent(result.updated),
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      res.status(409).json({ message: "Student ID or email already exists" });
      return;
    }

    logger.error("Update student error:", error);
    res.status(500).json({ message: "Failed to update student" });
  }
};

export const updateUser = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  const userId = req.params.id;
  const parsed = managedUserSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsed.error.flatten(),
    });
    return;
  }

  let payload: ReturnType<typeof parseManagedUserPayload>;
  try {
    payload = parseManagedUserPayload(parsed.data);
  } catch (error) {
    res.status(400).json({
      message: error instanceof Error ? error.message : "Invalid user payload",
    });
    return;
  }

  try {
    const payloadHasAdmin = hasAssignedRole(
      { role: payload.role, additionalRoles: payload.additionalRoles },
      Role.ADMIN
    );

    const result = await prisma.$transaction(async (tx) => {
      await lockActiveAdminChanges(tx);
      const existing = await tx.user.findUnique({
        where: { id: userId },
        select: {
          role: true, additionalRoles: true, isActive: true, email: true, studentId: true, employeeId: true,
        },
      });
      if (!existing) {
        return { status: 404, message: "User not found" } as const;
      }
      // ข้อมูลระบุตัวตนเปลี่ยน ต้องจับคู่ SSO ใหม่ในการเข้าสู่ระบบครั้งถัดไป
      const identityChanged = (["email", "studentId", "employeeId"] as const)
        .some((field) => (payload[field] || null) !== existing[field]);
      if (!payloadHasAdmin || !payload.isActive) {
        if (actorUserId === userId) {
          return { status: 409, message: "เปลี่ยนสิทธิ์ผู้ดูแลหรือปิดใช้งานบัญชีที่กำลังใช้อยู่ไม่ได้" } as const;
        }
        if (await isLastActiveAdmin(tx, existing)) {
          return { status: 409, message: "ระบบต้องมีบัญชีผู้ดูแลที่เปิดใช้งานอย่างน้อย 1 บัญชี" } as const;
        }
      }
      const conflict = await tx.user.findFirst({
        where: {
          id: { not: userId },
          OR: [
            ...(payload.studentId ? [{ studentId: payload.studentId }] : []),
            ...(payload.employeeId ? [{ employeeId: payload.employeeId }] : []),
            ...(payload.email ? [{ email: payload.email }] : []),
          ],
        },
        select: { id: true },
      });
      if (conflict) {
        return { status: 409, message: "Student ID, employee ID or email already exists" } as const;
      }

      await tx.user.update({
        where: {
          id: userId,
        },
        data: {
          name: payload.name,
          email: payload.email,
          role: payload.role,
          additionalRoles: payload.additionalRoles,
          studentId: payload.studentId,
          employeeId: payload.employeeId,
          studyYear: payload.studyYear,
          section: payload.section,
          program: payload.program,
          officeRoom: payload.officeRoom,
          ...(identityChanged ? { ssoIssuer: null, ssoSubject: null } : {}),
          ...accountStatusData(payload.isActive, existing.isActive),
        },
        select: {
          id: true,
        },
      });

      if (payload.role === Role.STUDENT) {
        await syncStudentAdvisorAssignment(tx, userId, payload.advisorId);
        await syncStudentInstructorAssignments(tx, userId, payload.instructorIds);
      }

      const updated = await tx.user.findUniqueOrThrow({
        where: {
          id: userId,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          additionalRoles: true,
          studentId: true,
          employeeId: true,
          studyYear: true,
          section: true,
          program: true,
          officeRoom: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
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
          studentInstructorAssignments: activeInstructorAssignmentSelect,
        },
      });
      const auditMetadata = getAdminUserAuditMetadata(payload.role);
      await writeAuditLog({
        actorUserId,
        action: `${auditMetadata.actionPrefix}.update`,
        entityType: auditMetadata.entityType,
        entityId: updated.id,
        description: formatAuditMetadata({
          op: "update",
          role: payload.role,
          studentId: payload.studentId || undefined,
          employeeId: payload.employeeId || undefined,
        }),
        ipAddress: getRequestIpAddress(req),
      }, tx);
      const lostSpecialist = existing.isActive && hasAssignedRole(existing, Role.MENTAL_HEALTH) &&
        (!payload.isActive || !hasAssignedRole(payload, Role.MENTAL_HEALTH) || hasAssignedRole(payload, Role.EXECUTIVE));
      return { status: 200, updated, lostSpecialist } as const;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });

    if (result.status !== 200) {
      res.status(result.status).json({ message: result.message });
      return;
    }

    // ตรวจคำขอทันทีหลังปิดบัญชีหรือเปลี่ยนบทบาท งานตามเวลาจะลองใหม่หากล้มเหลว
    if (result.lostSpecialist) {
      await openDueSpecialistRequests(new Date(), { requestedSpecialistId: userId })
        .catch(() => logger.error("specialist_request.scan_failed"));
      await notifyOrphanedCases(userId).catch(() => logger.error("case_takeover.notify_failed"));
    }

    res.status(200).json({
      message: "User updated successfully",
      user: mapManagedUser(result.updated),
    });
  } catch (error) {
    if (error instanceof Error && (error.message === "Advisor not found" || error.message === "Instructor not found")) {
      res.status(404).json({ message: error.message });
      return;
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      res.status(409).json({ message: "Student ID, employee ID or email already exists" });
      return;
    }

    logger.error("Update user error:", error);
    res.status(500).json({ message: "Failed to update user" });
  }
};

const deleteAccountParamsSchema = z.object({ id: z.string().min(1).max(128) }).strict();

/** ??????????????????? audit ?????????????????????????? */
const deleteAccount = (studentOnly: boolean) => async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  if (!actorUserId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  const params = deleteAccountParamsSchema.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ message: "Invalid user ID" });
    return;
  }

  try {
    const result = await deleteAdminManagedAccount(prisma, {
      userId: params.data.id,
      actorUserId,
      studentOnly,
      ipAddress: getRequestIpAddress(req),
    });
    switch (result.outcome) {
      case "not-found":
        res.status(404).json({ message: studentOnly ? "Student not found" : "User not found" });
        return;
      case "self":
        res.status(409).json({ message: "ลบบัญชีผู้ดูแลที่กำลังใช้งานอยู่ไม่ได้" });
        return;
      case "last-admin":
        res.status(409).json({ message: "ระบบต้องมีบัญชีผู้ดูแลที่เปิดใช้งานอย่างน้อย 1 บัญชี" });
        return;
      case "has-records":
        res.status(409).json({
          message: "บัญชีนี้มีข้อมูลที่เชื่อมโยงอยู่ กรุณาปิดใช้งานบัญชีเพื่อเก็บข้อมูลเดิมไว้",
        });
        return;
      case "deleted":
        res.status(200).json({
          message: studentOnly ? "Student deleted successfully" : "User deleted successfully",
          deletedId: result.deletedId,
        });
    }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2003" || error.code === "P2014")) {
      res.status(409).json({
        message: "บัญชีนี้มีข้อมูลที่เชื่อมโยงอยู่ กรุณาปิดใช้งานบัญชีเพื่อเก็บข้อมูลเดิมไว้",
      });
      return;
    }

    logger.error("Delete account error:", {
      code: error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined,
    });
    res.status(500).json({ message: studentOnly ? "Failed to delete student" : "Failed to delete user" });
  }
};

/** ??????????????????????????????????????????? */
export const deleteStudent = deleteAccount(true);
/** ??????????????????????????????????????????????? */
export const deleteUser = deleteAccount(false);

export const checkExistingStudents = async (req: Request, res: Response): Promise<void> => {
  const parsed = checkExistingStudentsSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsed.error.flatten(),
    });
    return;
  }

  const normalizedStudentIds: string[] = [];

  for (let index = 0; index < parsed.data.studentIds.length; index += 1) {
    try {
      normalizedStudentIds.push(normalizeStudentId(parsed.data.studentIds[index]));
    } catch (error) {
      res.status(400).json({
        message: `Row ${index + 1}: ${error instanceof Error ? error.message : "Invalid studentId"}`,
      });
      return;
    }
  }

  const uniqueStudentIds = Array.from(new Set(normalizedStudentIds));
  const normalizedEmails = Array.from(
    new Set(
      (parsed.data.emails || [])
        .map((email) => normalizeEmail(email))
        .filter((email): email is string => Boolean(email))
    )
  );

  try {
    const existingUsers = await prisma.user.findMany({
      where: {
        role: Role.STUDENT,
        OR: [
          {
            studentId: {
              in: uniqueStudentIds,
            },
          },
          ...(normalizedEmails.length > 0
            ? [
                {
                  email: {
                    in: normalizedEmails,
                  },
                },
              ]
            : []),
        ],
      },
      select: {
        id: true,
        studentId: true,
        name: true,
        email: true,
        studyYear: true,
        section: true,
      },
    });

    const matchedByStudentIdCount = existingUsers.filter(
      (user) => user.studentId && uniqueStudentIds.includes(user.studentId)
    ).length;

    const existingStudents = Array.from(
      new Map(
        existingUsers.map((user) => [
          user.id,
          {
            studentId: user.studentId,
            name: user.name,
            email: user.email,
            studyYear: user.studyYear ?? null,
            section: user.section ?? null,
            reason:
              user.studentId && uniqueStudentIds.includes(user.studentId)
                ? "Student already exists in the system"
                : "Email is already used by another student account",
          },
        ])
      ).values()
    );

    res.status(200).json({
      summary: {
        total: uniqueStudentIds.length,
        existing: existingStudents.length,
        available: Math.max(0, uniqueStudentIds.length - matchedByStudentIdCount),
      },
      existingStudents,
    });
  } catch (error) {
    logger.error("Check existing students error:", error);
    res.status(500).json({ message: "Failed to check existing students" });
  }
};

export const importStudents = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  const parsed = importStudentsSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsed.error.flatten(),
    });
    return;
  }

  const normalizedRows: ImportStudentRow[] = [];

  for (let index = 0; index < parsed.data.rows.length; index += 1) {
    const row = parsed.data.rows[index];

    try {
      normalizedRows.push({
        studentId: normalizeStudentId(row.studentId),
        name: normalizePersonNameForRole(row.name, Role.STUDENT),
        email: normalizeEmail(row.email),
        studyYear: normalizeStudyYear(row.studyYear),
        section: normalizeSection(row.section),
        // เบอร์ว่างไม่ลบค่าเดิม — แก้เฉพาะเมื่อไฟล์มีเบอร์
        phone: (row.phone && normalizeStudentPhoneInput(row.phone, "เบอร์โทรศัพท์")) || undefined,
        guardianPhone:
          (row.guardianPhone && normalizeStudentPhoneInput(row.guardianPhone, "เบอร์ผู้ปกครอง")) || undefined,
        // ไฟล์ที่ไม่มีหลักสูตรไม่ลบค่าเดิม
        program: normalizeProgram(row.program) ?? undefined,
      });
    } catch (error) {
      res.status(400).json({
        message: `Row ${index + 2}: ${error instanceof Error ? error.message : "Invalid data"}`,
      });
      return;
    }
  }

  const duplicateInCsv = normalizedRows
    .map((row) => row.studentId)
    .find((studentId, index, all) => all.indexOf(studentId) !== index);

  if (duplicateInCsv) {
    res.status(400).json({
      message: `Duplicate studentId found in CSV: ${duplicateInCsv}`,
    });
    return;
  }

  const duplicateEmailInCsv = normalizedRows
    .map((row) => row.email)
    .find(
      (email, index, all) =>
        Boolean(email) && all.findIndex((candidate) => candidate === email) !== index
    );

  if (duplicateEmailInCsv) {
    res.status(400).json({
      message: `Duplicate email found in CSV: ${duplicateEmailInCsv}`,
    });
    return;
  }

  try {
    const studentIds = normalizedRows.map((row) => row.studentId);
    const emails = normalizedRows
      .map((row) => row.email)
      .filter((email): email is string => Boolean(email));

    const existingUsers = await prisma.user.findMany({
      where: {
        role: Role.STUDENT,
        OR: [
          {
            studentId: {
              in: studentIds,
            },
          },
          ...(emails.length > 0
            ? [
                {
                  email: {
                    in: emails,
                  },
                },
              ]
            : []),
        ],
      },
      select: {
        id: true,
        studentId: true,
        name: true,
        email: true,
        studyYear: true,
        section: true,
        program: true,
        phone: true,
        guardianPhone: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    const existingByStudentId = new Map(
      existingUsers
        .filter((user) => Boolean(user.studentId))
        .map((user) => [user.studentId as string, user] as const)
    );

    const existingByEmail = new Map(
      existingUsers
        .filter((user) => Boolean(user.email))
        .map((user) => [normalizeEmail(user.email) as string, user] as const)
    );

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const failures: Array<{ studentId: string; reason: string }> = [];
    const updatedStudents: Array<{ studentId: string; reason: string }> = [];
    const skippedStudents: Array<{ studentId: string; reason: string }> = [];
    const createdCredentials: Array<{ studentId: string; temporaryPassword?: string }> = [];

    await runWithConcurrency(normalizedRows, IMPORT_CONCURRENCY, async (row) => {
      try {
        const existingById = existingByStudentId.get(row.studentId);
        const emailOwner = row.email ? existingByEmail.get(row.email) : undefined;

        if (emailOwner && (!existingById || emailOwner.id !== existingById.id)) {
          failures.push({
            studentId: row.studentId,
            reason: "Email is already used by another student account",
          });
          return;
        }

        if (existingById) {
          if (!hasStudentProfileChanges(existingById, row)) {
            skipped += 1;
            skippedStudents.push({
              studentId: row.studentId,
              reason: "No changes detected",
            });
            return;
          }

          await prisma.user.update({
            where: { id: existingById.id },
            data: {
              name: row.name,
              ...(row.email ? { email: row.email } : {}),
              studyYear: row.studyYear,
              section: row.section,
              ...(row.program ? { program: row.program } : {}),
              ...(row.phone ? { phone: row.phone } : {}),
              ...(row.guardianPhone ? { guardianPhone: row.guardianPhone } : {}),
              ...accountStatusData(true),
            },
          });

          updated += 1;
          updatedStudents.push({
            studentId: row.studentId,
            reason: "Student profile updated",
          });
          return;
        }

        const temporaryPassword = createTemporaryPassword();
        const passwordHash = await bcrypt.hash(temporaryPassword, IMPORT_BCRYPT_ROUNDS);

        await prisma.user.create({
          data: {
            name: row.name,
            studentId: row.studentId,
            email: row.email,
            studyYear: row.studyYear,
            section: row.section,
            program: row.program ?? null,
            phone: row.phone ?? null,
            guardianPhone: row.guardianPhone ?? null,
            role: Role.STUDENT,
            password: passwordHash,
            mustChangePassword: true,
            isActive: true,
          },
        });

        created += 1;
        createdCredentials.push({
          studentId: row.studentId,
          temporaryPassword: issuedCredential(temporaryPassword).temporaryPassword,
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          failures.push({
            studentId: row.studentId,
            reason: "Unique field conflict while importing student",
          });
          return;
        }

        failures.push({
          studentId: row.studentId,
          reason: "Failed to save this row",
        });
      }
    });

    const importSummary: ImportAuditSummary = {
      total: normalizedRows.length,
      created,
      updated,
      skipped,
      failed: failures.length,
    };
    const auditMetadata = getAdminUserAuditMetadata(Role.STUDENT);

    try {
      await writeAuditLog({
        actorUserId,
        action: "admin.student.import",
        entityType: auditMetadata.entityType,
        description: buildImportAuditDescription("student", importSummary, failures),
        ipAddress: getRequestIpAddress(req),
      });
    } catch (auditError) {
      logger.error("Write audit log after student import error:", auditError);
    }

    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({
      message: "Student import completed",
      summary: {
        ...importSummary,
        outcome: resolveImportAuditOutcome(importSummary),
      },
      failures,
      updatedStudents,
      skippedStudents,
      createdCredentials,
      onboardingHint: importOnboardingHint(),
    });
  } catch (error) {
    logger.error("Import students error:", error);

    try {
      const auditMetadata = getAdminUserAuditMetadata(Role.STUDENT);
      const failedSummary: ImportAuditSummary = {
        total: normalizedRows.length,
        created: 0,
        updated: 0,
        skipped: 0,
        failed: normalizedRows.length,
      };

      await writeAuditLog({
        actorUserId,
        action: "admin.student.import",
        entityType: auditMetadata.entityType,
        description: buildImportAuditDescription("student", failedSummary, [], true),
        ipAddress: getRequestIpAddress(req),
      });
    } catch (auditError) {
      logger.error("Write failed audit log after student import error:", auditError);
    }

    res.status(500).json({ message: "Failed to import students" });
  }
};

/** แสดงผลของการเลื่อนชั้นปีก่อนยืนยัน พร้อมวันที่เลื่อนครั้งล่าสุดที่ยังอยู่ใน audit log */
export const getStudyYearPromotion = async (_req: Request, res: Response): Promise<void> => {
  try {
    const [plan, last] = await Promise.all([
      planStudyYearPromotion(prisma),
      prisma.auditLog.findFirst({
        where: { action: STUDY_YEAR_PROMOTION_ACTION }, orderBy: { createdAt: "desc" }, select: { createdAt: true },
      }),
    ]);
    res.json({ plan, lastPromotedAt: last?.createdAt ?? null });
  } catch (error) {
    logger.error("Plan study year promotion error:", error);
    res.status(500).json({ message: "โหลดข้อมูลชั้นปีไม่สำเร็จ" });
  }
};

/** เลื่อนทุกชั้นปีพร้อมกันและระงับบัญชีปีสุดท้ายที่จบ โดยบันทึก audit ในธุรกรรมเดียวกัน */
export const promoteStudentStudyYears = async (req: Request, res: Response): Promise<void> => {
  const parsed = studyYearPromotionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid payload", errors: parsed.error.flatten() });
    return;
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const moved = await promoteStudyYears(tx, parsed.data);
      if (!moved) return null;
      await writeAuditLog({
        actorUserId: req.user?.userId,
        action: STUDY_YEAR_PROMOTION_ACTION,
        entityType: getAdminUserAuditMetadata(Role.STUDENT).entityType,
        description: formatAuditMetadata({
          op: "promote_all_years", promotedCount: moved.promoted, graduatedCount: moved.graduated,
        }),
        ipAddress: getRequestIpAddress(req),
      }, tx);
      return moved;
    }, { timeout: 30_000 });
    if (!result) {
      res.status(409).json({ message: "จำนวนนักศึกษาเปลี่ยนไปแล้ว กรุณาตรวจจำนวนล่าสุดก่อนยืนยัน" });
      return;
    }
    res.json(result);
  } catch (error) {
    logger.error("Promote study years error:", error);
    res.status(500).json({ message: "เลื่อนชั้นปีไม่สำเร็จ ข้อมูลยังเหมือนเดิม" });
  }
};

export const checkExistingStaffUsers = async (req: Request, res: Response): Promise<void> => {
  const parsed = checkExistingStaffUsersSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsed.error.flatten(),
    });
    return;
  }

  try {
    const normalizedEmails = Array.from(
      new Set(parsed.data.emails.map((email) => normalizeEmail(email)).filter((email): email is string => Boolean(email)))
    );

    if (normalizedEmails.length === 0) {
      res.status(200).json({
        summary: {
          total: 0,
          existing: 0,
          available: 0,
        },
        existingUsers: [],
      });
      return;
    }

    const existingUsers = await prisma.user.findMany({
      where: {
        OR: normalizedEmails.map((email) => ({
          email: {
            equals: email,
            mode: "insensitive",
          },
        })),
      },
      select: {
        name: true,
        email: true,
        employeeId: true,
        role: true,
        additionalRoles: true,
        isActive: true,
      },
      orderBy: [{ role: "asc" }, { name: "asc" }],
      take: ADMIN_LIST_MAX_RESULTS,
    });

    res.status(200).json({
      summary: {
        total: normalizedEmails.length,
        existing: existingUsers.length,
        available: Math.max(0, normalizedEmails.length - existingUsers.length),
      },
      existingUsers: existingUsers.map((user) => ({
        name: user.name,
        email: user.email,
        employeeId: user.employeeId,
        role: user.role,
        roles: getAssignedRoles(user),
        reason:
          user.role === Role.STUDENT
            ? "Email already belongs to a student account"
            : user.isActive
              ? "Staff account already exists in the system"
              : "Inactive staff account will be reactivated",
      })),
    });
  } catch (error) {
    logger.error("Check existing staff users error:", error);
    res.status(500).json({ message: "Failed to check existing staff users" });
  }
};

export const importStaffUsers = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  const parsed = importStaffUsersSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsed.error.flatten(),
    });
    return;
  }

  let normalizedRows: ImportStaffRow[];

  try {
    normalizedRows = parsed.data.rows.map((row) => ({
      name: normalizePersonNameForRole(
        row.name,
        splitPrimaryAndAdditionalStaffRoles(row.roles).primaryRole
      ),
      email: normalizeEmail(row.email) as string,
      roles: splitPrimaryAndAdditionalStaffRoles(row.roles).assignedRoles,
      officeRoom: row.officeRoom || undefined,
    }));
  } catch (error) {
    res.status(400).json({
      message: error instanceof Error ? error.message : "Invalid staff import row",
    });
    return;
  }

  try {
    const existingUsers = await prisma.user.findMany({
      where: {
        OR: normalizedRows.map((row) => ({
          email: {
            equals: row.email,
            mode: "insensitive",
          },
        })),
      },
      select: {
        id: true,
        name: true,
        email: true,
        employeeId: true,
        role: true,
        additionalRoles: true,
        officeRoom: true,
        isActive: true,
      },
    });

    const existingUsersByEmail = new Map<string, ExistingStaffImportUser>();

    for (const user of existingUsers) {
      if (!user.email) {
        continue;
      }

      existingUsersByEmail.set(normalizeEmail(user.email) as string, user);
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const failures: Array<{ email: string; reason: string }> = [];
    const updatedUsers: Array<{ email: string; reason: string }> = [];
    const skippedUsers: Array<{ email: string; reason: string }> = [];
    const createdUsers: Array<{
      email: string;
      employeeId: string;
      role: ManagedStaffRole;
      roles: ManagedStaffRole[];
      temporaryPassword?: string;
    }> = [];

    for (const row of normalizedRows) {
      const existing = existingUsersByEmail.get(row.email);

      if (existing?.role === Role.STUDENT) {
        failures.push({
          email: row.email,
          reason: "Email already belongs to a student account",
        });
        continue;
      }

      try {
        if (existing) {
          if (!hasStaffProfileChanges(existing, row)) {
            skipped += 1;
            skippedUsers.push({
              email: row.email,
              reason: "Staff profile is already up to date",
            });
            continue;
          }

          const result = await prisma.$transaction(async (tx) => {
            await lockActiveAdminChanges(tx);
            const current = await tx.user.findUnique({
              where: { id: existing.id },
              select: { role: true, additionalRoles: true, employeeId: true, isActive: true },
            });
            if (!current || current.role === Role.STUDENT) {
              return { failure: "Staff account changed during import" } as const;
            }
            const nextRoles = splitPrimaryAndAdditionalStaffRoles(row.roles);
            if (!nextRoles.assignedRoles.includes(Role.ADMIN)) {
              if (existing.id === actorUserId) {
                return { failure: "เปลี่ยนสิทธิ์ผู้ดูแลหรือปิดใช้งานบัญชีที่กำลังใช้อยู่ไม่ได้" } as const;
              }
              if (await isLastActiveAdmin(tx, current)) {
                return { failure: "ระบบต้องมีบัญชีผู้ดูแลที่เปิดใช้งานอย่างน้อย 1 บัญชี" } as const;
              }
            }
            const existingRoles = getAssignedRoles(current);
            const roleChanged =
              current.role !== nextRoles.primaryRole ||
              existingRoles.length !== nextRoles.assignedRoles.length ||
              existingRoles.some((role, index) => role !== nextRoles.assignedRoles[index]);
            const employeeId =
              roleChanged || !current.employeeId
                ? await generateNextStaffEmployeeId(tx, nextRoles.primaryRole)
                : current.employeeId;

            const updatedUser = await tx.user.update({
              where: {
                id: existing.id,
              },
              data: {
                name: row.name,
                email: row.email,
                role: nextRoles.primaryRole,
                additionalRoles: nextRoles.additionalRoles,
                employeeId,
                officeRoom: row.officeRoom,
                ...accountStatusData(true),
              },
              select: {
                id: true,
                email: true,
                employeeId: true,
                role: true,
                additionalRoles: true,
                officeRoom: true,
                name: true,
                isActive: true,
              },
            });
            return { updatedUser } as const;
          }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
          if (result.failure !== undefined) {
            failures.push({ email: row.email, reason: result.failure });
            continue;
          }
          const { updatedUser } = result;

          updated += 1;
          updatedUsers.push({
            email: row.email,
            reason:
              existing.role !== updatedUser.role
                ? `Updated profile and reassigned employee ID to ${updatedUser.employeeId}`
                : "Updated existing staff profile",
          });
          if (updatedUser.email) {
            existingUsersByEmail.set(normalizeEmail(updatedUser.email) as string, updatedUser);
          }
          continue;
        }

        const temporaryPassword = createTemporaryPassword();
        const passwordHash = await bcrypt.hash(temporaryPassword, 12);
        const createdUser = await prisma.$transaction(async (tx) => {
          const nextRoles = splitPrimaryAndAdditionalStaffRoles(row.roles);
          const employeeId = await generateNextStaffEmployeeId(tx, nextRoles.primaryRole);

          return tx.user.create({
            data: {
              name: row.name,
              email: row.email,
              role: nextRoles.primaryRole,
              additionalRoles: nextRoles.additionalRoles,
              employeeId,
              officeRoom: row.officeRoom,
              password: passwordHash,
              mustChangePassword: true,
              isActive: true,
            },
            select: {
              id: true,
              email: true,
              employeeId: true,
              role: true,
              additionalRoles: true,
              officeRoom: true,
              name: true,
              isActive: true,
            },
          });
        });

        created += 1;
        createdUsers.push({
          email: row.email,
          employeeId: createdUser.employeeId || "-",
          role: createdUser.role as ManagedStaffRole,
          roles: getAssignedRoles(createdUser) as ManagedStaffRole[],
          temporaryPassword: issuedCredential(temporaryPassword).temporaryPassword,
        });
        if (createdUser.email) {
          existingUsersByEmail.set(normalizeEmail(createdUser.email) as string, createdUser);
        }
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          failures.push({
            email: row.email,
            reason: "Unique field conflict while importing staff",
          });
          continue;
        }

        failures.push({
          email: row.email,
          reason: "Failed to save this row",
        });
      }
    }

    const importSummary: ImportAuditSummary = {
      total: normalizedRows.length,
      created,
      updated,
      skipped,
      failed: failures.length,
    };

    try {
      await writeAuditLog({
        actorUserId,
        action: "admin.user.import",
        entityType: "StaffAccount",
        description: buildImportAuditDescription("staff", importSummary, failures),
        ipAddress: getRequestIpAddress(req),
      });
    } catch (auditError) {
      logger.error("Write audit log after staff import error:", auditError);
    }

    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({
      message: "Staff import completed",
      summary: {
        ...importSummary,
        outcome: resolveImportAuditOutcome(importSummary),
      },
      failures,
      updatedUsers,
      skippedUsers,
      createdUsers,
      onboardingHint: importOnboardingHint(),
    });
  } catch (error) {
    logger.error("Import staff users error:", error);

    try {
      const failedSummary: ImportAuditSummary = {
        total: normalizedRows.length,
        created: 0,
        updated: 0,
        skipped: 0,
        failed: normalizedRows.length,
      };

      await writeAuditLog({
        actorUserId,
        action: "admin.user.import",
        entityType: "StaffAccount",
        description: buildImportAuditDescription("staff", failedSummary, [], true),
        ipAddress: getRequestIpAddress(req),
      });
    } catch (auditError) {
      logger.error("Write failed audit log after staff import error:", auditError);
    }

    res.status(500).json({ message: "Failed to import staff users" });
  }
};

export const listStaffUsers = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  const role = req.query.role;
  if (role !== undefined && role !== Role.ADVISOR) {
    res.status(400).json({ message: "Invalid staff lookup role" });
    return;
  }

  try {
    const staffUsers = await prisma.user.findMany({
      where: {
        ...(actorUserId
          ? {
              id: {
                not: actorUserId,
              },
            }
          : {}),
        role: {
          not: Role.STUDENT,
        },
        ...(role === Role.ADVISOR ? { AND: [buildUserHasRoleWhere(role)] } : {}),
      },
      select: {
        id: true,
        name: true,
        email: true,
        employeeId: true,
        role: true,
        additionalRoles: true,
      },
      orderBy: [{ role: "asc" }, { name: "asc" }],
      take: role === Role.ADVISOR ? undefined : ADMIN_LIST_MAX_RESULTS,
    });

    res.status(200).json({
      staff: staffUsers.map(mapStaff),
    });
  } catch (error) {
    logger.error("List staff users error:", error);
    res.status(500).json({ message: "Failed to list staff users" });
  }
};

export const assignAdvisorStudents = async (req: Request, res: Response): Promise<void> => {
  const actorUserId = req.user?.userId;
  const parsed = assignAdvisorStudentsSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid payload",
      errors: parsed.error.flatten(),
    });
    return;
  }

  try {
    const advisor = await prisma.user.findFirst({
      where: {
        id: parsed.data.advisorId,
        ...buildUserHasRoleWhere(Role.ADVISOR),
      },
      select: {
        id: true,
      },
    });

    if (!advisor) {
      res.status(404).json({ message: "Advisor not found" });
      return;
    }

    const assigned = await prisma.$transaction(async (tx) => {
      // ล็อกบัญชีนิสิตตามลำดับเดียวกันเพื่อให้การเปลี่ยนที่ปรึกษาและการส่งคำร้องรอกัน
      const students = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "User"
        WHERE "id" IN (${Prisma.join(parsed.data.studentIds)}) AND "role" = ${Role.STUDENT}::"Role"
        ORDER BY "id"
        FOR UPDATE
      `;
      if (students.length !== parsed.data.studentIds.length) return false;

      await tx.studentAdvisorAssignment.updateMany({
        where: {
          studentId: {
            in: parsed.data.studentIds,
          },
          isActive: true,
        },
        data: {
          isActive: false,
        },
      });
      // เปลี่ยนเฉพาะความสัมพันธ์ปัจจุบัน คำร้องเดิมยังอยู่กับอาจารย์ผู้รับคำร้อง
      await tx.studentAdvisorAssignment.createMany({
        data: parsed.data.studentIds.map((studentId) => ({
          studentId,
          advisorId: parsed.data.advisorId,
          isActive: true,
        })),
      });
      return true;
    });

    if (!assigned) {
      res.status(400).json({ message: "One or more student ids are invalid" });
      return;
    }

    await writeAuditLog({
      actorUserId,
      action: "admin.advisor-assignment.assign",
      entityType: "StudentAdvisorAssignment",
      entityId: parsed.data.advisorId,
      description: formatAuditMetadata({
        op: "assign_advisor",
        studentCount: parsed.data.studentIds.length,
      }),
      ipAddress: getRequestIpAddress(req),
    });

    res.status(200).json({
      message: "Advisor assignment updated successfully",
      advisorId: parsed.data.advisorId,
      studentCount: parsed.data.studentIds.length,
    });
  } catch (error) {
    logger.error("Assign advisor students error:", error);
    res.status(500).json({ message: "Failed to assign advisor students" });
  }
};

export const listAuditLogs = async (req: Request, res: Response): Promise<void> => {
  const parsed = listAuditLogsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid query",
      errors: parsed.error.flatten(),
    });
    return;
  }

  const limit = parsed.data.limit ?? 200;
  const createdAt = buildAuditLogCreatedAtFilter({
    from: parsed.data.from,
    to: parsed.data.to,
  });

  try {
    const auditLogs = await prisma.auditLog.findMany({
      where: createdAt ? { createdAt } : undefined,
      orderBy: {
        createdAt: "desc",
      },
      take: limit,
      include: {
        actor: {
          select: {
            id: true,
            name: true,
            role: true,
          },
        },
      },
    });

    const userTargetIds = Array.from(
      new Set(
        auditLogs
          .filter((log) => log.entityType === "User" && Boolean(log.entityId))
          .map((log) => log.entityId as string)
      )
    );

    const targetUsers =
      userTargetIds.length > 0
        ? await prisma.user.findMany({
            where: { id: { in: userTargetIds } },
            select: {
              id: true,
              studentId: true,
              employeeId: true,
            },
          })
        : [];

    const targetUserById = new Map(targetUsers.map((user) => [user.id, user]));

    res.status(200).json({
      logs: auditLogs.map((log) => {
        const targetUser = log.entityId ? targetUserById.get(log.entityId) : undefined;
        return {
          ...log,
          targetStudentId: targetUser?.studentId ?? null,
          targetEmployeeId: targetUser?.employeeId ?? null,
        };
      }),
    });
  } catch (error) {
    logger.error("List audit logs error:", error);
    res.status(500).json({ message: "Failed to list audit logs" });
  }
};

/** สรุปสถิติคัดกรอง/ปฏิบัติการแบบไม่ระบุตัวตนสำหรับหน้ารายงานแอดมิน */
export const getAdminReportsSummary = async (req: Request, res: Response): Promise<void> => {
  if (!req.user?.userId || !hasAssignedRole(req.user, Role.ADMIN)) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    const [payload, members] = await Promise.all([buildExecutiveDashboardStats(), loadMemberReport()]);
    res.status(200).json({ ...payload, members });
  } catch (error) {
    logger.error("Get admin reports summary error:", error);
    res.status(500).json({ message: "Failed to fetch admin reports summary" });
  }
};
