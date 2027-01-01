import { LearningIssueCategory, LearningIssueType, LearningStepOwner, Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { bangkokMidnight, dateOnlySchema } from "./academic-calendar";
import { writeAuditLog } from "./audit-log";
import { formatAuditMetadata } from "./audit-metadata";
import { bangkokCareDate } from "./care-report-period";
import { activeRecipientWhere, emailRecipients } from "./follow-up-notification";
import { logger } from "./logger";
import { findActiveAdvisorsOf } from "./observation-notify";
import { prisma } from "./prisma";
import { notifyStudent } from "./student-notification";
import { formatStudentIdForResponse } from "./user-format";

export const LEARNING_ISSUE_SOURCE = "LearningIssue";
const LIST_LIMIT = 300;
const MAX_STEPS = 20;
/** แจ้งได้ทั้งห้องย่อยในครั้งเดียว */
const MAX_REPORTED_STUDENTS = 30;

const issueEmail = {
  subject: "[NUCare] มีปัญหาการเรียนหรือการฝึกที่ควรติดตาม",
  text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูรายละเอียดและวางแผนช่วยเหลือ",
};

const instructorEmail = {
  subject: "[NUCare] อาจารย์ที่ปรึกษาขอให้คุณช่วยนักศึกษา",
  text: "มีแผนช่วยเหลือการเรียนที่ต้องการอาจารย์ผู้สอน/นิเทศ กรุณาเข้าสู่ระบบ NUCare แล้วเปิดเมนูปัญหาการเรียน/ฝึก",
};
const resolvedEmail = {
  subject: "[NUCare] เรื่องที่คุณแจ้งหรือช่วยดูแลปิดแล้ว",
  text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูสรุปผล",
};

const today = (): string => bangkokCareDate(new Date());
const text = (max: number) => z.string().trim().min(1).max(max);

const reportFields = {
  /** ปัญหาเดียวกันของหลายคน จำนวนครั้งที่ขาดเป็นของแต่ละคน */
  students: z.array(z.strictObject({ studentId: z.string().min(1).max(64), absenceCount: z.number().int().min(1).max(200).optional() }))
    .min(1).max(MAX_REPORTED_STUDENTS)
    .refine((students) => new Set(students.map(({ studentId }) => studentId)).size === students.length, "เลือกนักศึกษาซ้ำกัน"),
  category: z.enum(LearningIssueCategory),
  courseCode: text(20).optional(),
  courseName: text(200),
  occurredAt: dateOnlySchema.refine((value) => value <= today(), "วันที่พบต้องไม่เกินวันนี้"),
  details: text(2000),
};

/** แหล่งฝึกมีได้เฉพาะปัญหาการฝึก และจำนวนครั้งต้องมาคู่กับการขาดเสมอ */
export const learningIssueReportSchema = z
  .discriminatedUnion("type", [
    z.object({ type: z.literal(LearningIssueType.COURSE), ...reportFields }).strict(),
    z.object({ type: z.literal(LearningIssueType.PRACTICE), ...reportFields, practiceSite: text(200).optional() }).strict(),
  ])
  .refine(({ category, students }) => students.every(({ absenceCount }) => (category === LearningIssueCategory.ABSENCE) === (absenceCount !== undefined)), "กรุณาระบุจำนวนครั้งที่ขาด");

export const learningStepSchema = z
  .object({
    title: text(500),
    owner: z.enum(LearningStepOwner),
    dueAt: dateOnlySchema.refine((value) => value >= today(), "กำหนดเสร็จต้องไม่ก่อนวันนี้").optional(),
  })
  .strict();

/** เพิ่มได้หลายขั้นตอนพร้อมกัน เพื่อเริ่มแผนจากรายการแนะนำในครั้งเดียว */
export const learningStepsSchema = z.object({
  steps: z.array(learningStepSchema).min(1).max(MAX_STEPS),
  /** เลือกอาจารย์ผู้สอนพร้อมเริ่มแผน */
  instructorId: z.string().min(1).max(64).optional(),
}).strict();

/** null คือกลับไปใช้ผู้แจ้ง หรือที่ปรึกษาประสานเอง */
export const learningInstructorSchema = z.object({ instructorId: z.string().min(1).max(64).nullable() }).strict();

export const learningStepUpdateSchema = z.discriminatedUnion("done", [
  z.object({ done: z.literal(true), result: text(1000).optional() }).strict(),
  z.object({ done: z.literal(false) }).strict(),
]);

export const learningResolveSchema = z.object({ note: text(2000) }).strict();

export type LearningIssueReport = z.infer<typeof learningIssueReportSchema>;

/** ข้อผิดพลาดที่แสดงต่อผู้ใช้ได้ */
export class LearningIssueError extends Error {
  constructor(readonly status: 403 | 404 | 409, message: string) {
    super(message);
  }
}

/** เห็นได้เฉพาะอาจารย์ที่ปรึกษาปัจจุบันของนักศึกษา อาจารย์ที่แจ้งเรื่อง และอาจารย์ผู้สอนที่ที่ปรึกษาเลือกประสาน */
const viewerWhere = (userId: string): Prisma.LearningIssueWhereInput => ({
  student: { isActive: true },
  OR: [{ reporterId: userId }, { student: { studentAssignments: { some: { advisorId: userId, isActive: true } } } }, { instructorId: userId }],
});

/** ผู้ทำขั้นตอนของอาจารย์ผู้สอน คือคนที่ที่ปรึกษาเลือก ถ้าไม่ได้เลือกคือผู้แจ้ง */
const instructorIdOf = ({ instructorId, reporterId }: { instructorId: string | null; reporterId: string }): string => instructorId ?? reporterId;

const issueSelect = {
  id: true, type: true, category: true, courseCode: true, courseName: true, practiceSite: true, absenceCount: true,
  occurredAt: true, details: true, resolvedAt: true, resolutionNote: true, createdAt: true, reporterId: true, instructorId: true,
  instructor: { select: { name: true } },
  reporter: { select: { name: true } },
  resolvedBy: { select: { name: true } },
  student: {
    select: {
      id: true, name: true, studentId: true, studyYear: true, section: true,
      studentAssignments: { where: { isActive: true, advisor: { isActive: true } }, select: { advisorId: true, advisor: { select: { name: true } } } },
    },
  },
  steps: {
    select: { id: true, title: true, owner: true, dueAt: true, doneAt: true, result: true },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.LearningIssueSelect;

/** เรื่องของนักศึกษาในที่ปรึกษาและเรื่องที่ตนแจ้ง เรื่องที่ยังไม่จบมาก่อน */
export async function listLearningIssues(userId: string) {
  const rows = await prisma.learningIssue.findMany({
    where: viewerWhere(userId),
    select: issueSelect,
    orderBy: [{ resolvedAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
    take: LIST_LIMIT,
  });
  return rows.map(({ reporterId, reporter, instructorId, instructor, resolvedBy, student: { studentAssignments, ...student }, ...issue }) => {
    const isAdvisee = studentAssignments.some(({ advisorId }) => advisorId === userId);
    const reporterIsAdvisor = studentAssignments.some(({ advisorId }) => advisorId === reporterId);
    return {
      ...issue,
      student: { ...student, studentId: formatStudentIdForResponse(student.studentId) },
      reporterName: reporter.name,
      advisorNames: studentAssignments.map(({ advisor }) => advisor.name),
      // ว่างเมื่อที่ปรึกษาบันทึกเองและยังไม่ได้เลือกอาจารย์ผู้สอน
      instructorName: instructor?.name ?? (reporterIsAdvisor ? null : reporter.name),
      isInstructor: instructorIdOf({ instructorId, reporterId }) === userId,
      resolvedByName: resolvedBy?.name ?? null,
      isReporter: reporterId === userId,
      isAdvisee,
      // นักศึกษาที่ยังไม่มีที่ปรึกษา ผู้แจ้งต้องดูแลเรื่องต่อเอง
      isResponsible: isAdvisee || studentAssignments.length === 0,
    };
  });
}

/**
 * บันทึกปัญหาที่อาจารย์แจ้งเป็นเรื่องแยกของแต่ละคน สำเร็จทั้งหมดหรือไม่บันทึกเลย
 * ที่ปรึกษาได้อีเมลคนละหนึ่งฉบับแม้มีนักศึกษาหลายคน อีเมลไม่มีชื่อหรือรายละเอียด
 * ในระบบที่ปรึกษาเห็นจากรายการโดยตรง ถ้าเปลี่ยนที่ปรึกษา คนใหม่จึงเห็นเรื่องที่ยังไม่จบทันที
 */
export async function reportLearningIssues({ students, ...report }: LearningIssueReport, actor: { userId: string; ipAddress: string | null }) {
  const studentIds = students.map(({ studentId }) => studentId);
  const saved = await prisma.$transaction(async (tx) => {
    const found = await tx.user.count({ where: { id: { in: studentIds }, role: Role.STUDENT, isActive: true } });
    if (found !== studentIds.length) throw new LearningIssueError(404, "ไม่พบนักศึกษาที่ระบุ");
    const ids: string[] = [];
    for (const student of students) {
      const { id } = await tx.learningIssue.create({
        data: { ...report, ...student, occurredAt: bangkokMidnight(report.occurredAt), reporterId: actor.userId },
        select: { id: true },
      });
      await writeAuditLog({
        actorUserId: actor.userId, action: "advisor.learning-issue.create", entityType: LEARNING_ISSUE_SOURCE, entityId: id,
        description: formatAuditMetadata({ type: report.type, category: report.category }), ipAddress: actor.ipAddress,
      }, tx);
      ids.push(id);
    }
    return { ids, assignments: await findActiveAdvisorsOf(tx, studentIds) };
  }, { timeout: 15_000 });
  const others = new Map(saved.assignments.flatMap(({ advisor }) => advisor.id === actor.userId ? [] : [[advisor.id, advisor]]));
  if (others.size) void emailRecipients([...others.values()], issueEmail).catch(() => logger.error("learning_issue.email_failed"));
  return {
    ids: saved.ids,
    notifiedAdvisorCount: others.size,
    withoutAdvisorCount: studentIds.length - new Set(saved.assignments.map(({ studentId }) => studentId)).size,
  };
}

/** ข้อความตอบผู้แจ้งตามผู้ที่ได้รับเรื่องจริง */
export function learningIssueSavedMessage({ ids, notifiedAdvisorCount, withoutAdvisorCount }: Awaited<ReturnType<typeof reportLearningIssues>>): string {
  if (ids.length > 1) {
    return [
      `บันทึกแล้ว ${ids.length} คน`,
      notifiedAdvisorCount ? "ส่งถึงอาจารย์ที่ปรึกษาของแต่ละคนแล้ว" : "",
      withoutAdvisorCount ? `มี ${withoutAdvisorCount} คนที่ยังไม่มีอาจารย์ที่ปรึกษา คุณวางแผนช่วยเหลือเองได้` : "",
    ].filter(Boolean).join(" ");
  }
  if (notifiedAdvisorCount) return "บันทึกแล้ว อาจารย์ที่ปรึกษาเห็นเรื่องนี้แล้ว";
  return withoutAdvisorCount
    ? "บันทึกแล้ว แต่นักศึกษายังไม่มีอาจารย์ที่ปรึกษา คุณวางแผนช่วยเหลือเองได้"
    : "บันทึกแล้ว วางแผนช่วยเหลือต่อได้เลย";
}

type OpenIssue = {
  id: string;
  student: { id: string; email: string | null };
  reporter: { id: string; email: string | null; isActive: boolean };
  instructor: { id: string; email: string | null; isActive: boolean } | null;
  steps: { id: string }[];
  isReporter: boolean;
  /** ผู้ใช้เป็นที่ปรึกษาปัจจุบัน หรือเป็นผู้แจ้งของนักศึกษาที่ยังไม่มีที่ปรึกษา */
  isResponsible: boolean;
  /** ขั้นตอนที่ผู้ใช้เป็นคนทำเอง งานทะเบียนไม่มีบัญชี ผู้ดูแลเรื่องจึงกดแทน */
  ownSteps: LearningStepOwner[];
};
type Actor = { userId: string; ipAddress: string | null };

/** ล็อกเรื่องไว้ระหว่างแก้ ตรวจสิทธิ์ และไม่ให้แก้เรื่องที่ปิดแล้ว */
async function changeOpenIssue<T>(
  issueId: string, actor: Actor, action: "plan" | "resolve" | "instructor",
  change: (tx: Prisma.TransactionClient, issue: OpenIssue) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "LearningIssue" WHERE id = ${issueId} FOR UPDATE`;
    const issue = await tx.learningIssue.findFirst({
      where: { id: issueId, AND: [viewerWhere(actor.userId)] },
      select: {
        id: true, resolvedAt: true,
        student: {
          select: { id: true, email: true, studentAssignments: { where: { isActive: true, advisor: { isActive: true } }, select: { advisorId: true } } },
        },
        reporter: { select: { id: true, email: true, isActive: true } },
        instructor: { select: { id: true, email: true, isActive: true } },
        steps: { select: { id: true } },
      },
    });
    if (!issue) throw new LearningIssueError(404, "ไม่พบเรื่องนี้ หรือคุณไม่มีสิทธิ์จัดการ");
    if (issue.resolvedAt) throw new LearningIssueError(409, "เรื่องนี้ปิดไปแล้ว กรุณาโหลดข้อมูลล่าสุด");
    const { studentAssignments } = issue.student;
    const isResponsible = !studentAssignments.length || studentAssignments.some(({ advisorId }) => advisorId === actor.userId);
    const ownSteps = [
      ...(isResponsible ? [LearningStepOwner.ADVISOR, LearningStepOwner.REGISTRAR] : []),
      ...((issue.instructor ?? issue.reporter).id === actor.userId ? [LearningStepOwner.INSTRUCTOR] : []),
    ];
    const result = await change(tx, { ...issue, isReporter: issue.reporter.id === actor.userId, isResponsible, ownSteps });
    await writeAuditLog({
      actorUserId: actor.userId, action: `advisor.learning-issue.${action}`, entityType: LEARNING_ISSUE_SOURCE, entityId: issueId,
      description: formatAuditMetadata({ op: "update" }), ipAddress: actor.ipAddress,
    }, tx);
    return result;
  });
}

type Teacher = OpenIssue["reporter"];

/** อีเมลถึงอาจารย์ที่เกี่ยวข้องเมื่อเรื่องเดินต่อด้วยมือคนอื่น คนละหนึ่งฉบับ ไม่มีชื่อนักศึกษาหรือรายละเอียด */
function emailTeachers(teachers: readonly (Teacher | null)[], actor: Actor, email: { subject: string; text: string }): void {
  const recipients = new Map(teachers.flatMap((teacher) => teacher?.isActive && teacher.id !== actor.userId ? [[teacher.id, teacher]] : []));
  if (recipients.size) void emailRecipients([...recipients.values()], email).catch(() => logger.error("learning_issue.email_failed"));
}

/** อาจารย์ผู้สอนที่ถูกขอให้ช่วยทำได้เฉพาะขั้นตอนของตน */
function requirePlanner({ isResponsible, isReporter }: OpenIssue): void {
  if (!isResponsible && !isReporter) throw new LearningIssueError(403, "แก้แผนหรือปิดเรื่องได้เฉพาะอาจารย์ที่ปรึกษาและผู้แจ้ง");
}

/** บันทึกอาจารย์ผู้สอนที่จะประสาน เลือกได้เฉพาะผู้ดูแลเรื่อง คืนคนที่ทำขั้นตอนของผู้สอนต่อจากนี้ */
async function assignInstructor(tx: Prisma.TransactionClient, issue: OpenIssue, instructorId: string | null, actor: Actor): Promise<Teacher> {
  if (!issue.isResponsible) throw new LearningIssueError(403, "เลือกอาจารย์ผู้สอนได้เฉพาะอาจารย์ที่ปรึกษาที่ดูแลเรื่องนี้");
  // เลือกตัวเองหรือผู้แจ้งคือค่าเริ่มต้นอยู่แล้ว
  const chosen = instructorId === issue.reporter.id ? null : instructorId;
  if (chosen === actor.userId) throw new LearningIssueError(409, "กรุณาเลือกอาจารย์คนอื่นที่ไม่ใช่ตัวคุณ");
  const teacher = chosen ? await tx.user.findFirst({
    where: { AND: [activeRecipientWhere(Role.ADVISOR), { id: chosen }] }, select: { id: true, email: true, isActive: true },
  }) : null;
  if (chosen && !teacher) throw new LearningIssueError(404, "ไม่พบอาจารย์ที่เปิดใช้งาน");
  await tx.learningIssue.update({ where: { id: issue.id }, data: { instructorId: chosen }, select: { id: true } });
  return teacher ?? issue.reporter;
}

/** ที่ปรึกษาเลือกหรือเปลี่ยนอาจารย์ผู้สอน คนเดิมที่ไม่ใช่ผู้แจ้งจะไม่เห็นเรื่องนี้อีก */
export async function setLearningInstructor(issueId: string, { instructorId }: z.infer<typeof learningInstructorSchema>, actor: Actor): Promise<void> {
  const teacher = await changeOpenIssue(issueId, actor, "instructor", async (tx, issue) => {
    const next = await assignInstructor(tx, issue, instructorId, actor);
    return next.id === (issue.instructor ?? issue.reporter).id ? null : next;
  });
  emailTeachers([teacher], actor, instructorEmail);
}

/** เพิ่มขั้นตอนในแผน แจ้งนักศึกษาเมื่อยังไม่มีแจ้งเตือนเรื่องเดียวกันที่ยังไม่อ่าน และแจ้งอาจารย์ผู้สอนเมื่อมีขั้นตอนที่ต้องช่วยทำ */
export async function addLearningSteps(issueId: string, { steps, instructorId }: z.infer<typeof learningStepsSchema>, actor: Actor): Promise<void> {
  const { issue, instructor, notify } = await changeOpenIssue(issueId, actor, "plan", async (tx, issue) => {
    requirePlanner(issue);
    if (issue.steps.length + steps.length > MAX_STEPS) throw new LearningIssueError(409, `แผนหนึ่งเรื่องมีได้ไม่เกิน ${MAX_STEPS} ขั้นตอน`);
    // เวลาสร้างต่างกันทีละมิลลิวินาที ลำดับที่แสดงจึงตรงกับลำดับที่เลือก
    const createdAt = Date.now();
    const instructor = instructorId ? await assignInstructor(tx, issue, instructorId, actor) : issue.instructor ?? issue.reporter;
    await tx.learningPlanStep.createMany({
      data: steps.map(({ title, owner, dueAt }, index) => ({
        issueId, title, owner, dueAt: dueAt ? bangkokMidnight(dueAt) : null, createdAt: new Date(createdAt + index),
      })),
    });
    const unread = await tx.alert.findFirst({
      where: { recipientUserId: issue.student.id, sourceType: LEARNING_ISSUE_SOURCE, sourceId: issueId, status: "OPEN" },
      select: { id: true },
    });
    return { issue, instructor, notify: !unread };
  });
  if (steps.some(({ owner }) => owner === LearningStepOwner.INSTRUCTOR)) emailTeachers([instructor], actor, instructorEmail);
  if (!notify) return;
  await notifyStudent(issue.student, {
    actorUserId: actor.userId, sourceType: LEARNING_ISSUE_SOURCE, sourceId: issueId,
    title: "แผนช่วยเหลือการเรียนของคุณ", message: "อาจารย์เพิ่มขั้นตอนในแผนช่วยเหลือการเรียนของคุณ",
  });
}

/** เจ้าของขั้นตอนกดเสร็จเองเท่านั้น ส่วนการเปิดกลับทำได้ทั้งเจ้าของและผู้ดูแลเรื่อง เพื่อขอให้ทำอีกครั้ง */
export async function updateLearningStep(
  issueId: string, stepId: string, input: z.infer<typeof learningStepUpdateSchema>, actor: Actor,
): Promise<void> {
  const student = await changeOpenIssue(issueId, actor, "plan", async (tx, { isResponsible, ownSteps, student: owner }) => {
    const { count } = await tx.learningPlanStep.updateMany({
      where: {
        id: stepId, issueId, doneAt: input.done ? null : { not: null },
        ...(input.done || !isResponsible ? { owner: { in: ownSteps } } : {}),
      },
      data: input.done ? { doneAt: new Date(), result: input.result ?? null } : { doneAt: null, result: null },
    });
    if (!count) throw new LearningIssueError(409, "บันทึกไม่ได้ ผู้รับผิดชอบขั้นตอนต้องกดเอง หรือข้อมูลเปลี่ยนไปแล้ว กรุณาโหลดใหม่");
    if (input.done) return null;
    const reopened = await tx.learningPlanStep.findUnique({ where: { id: stepId }, select: { owner: true } });
    return reopened?.owner === LearningStepOwner.STUDENT ? owner : null;
  });
  if (student) await notifyStudent(student, {
    actorUserId: actor.userId, sourceType: LEARNING_ISSUE_SOURCE, sourceId: issueId,
    title: "อาจารย์ขอให้คุณทำขั้นตอนเดิมอีกครั้ง", message: "เปิดหน้าหลักเพื่อดูแผนช่วยเหลือการเรียนของคุณ",
  });
}

/** ผู้ดูแลเรื่องลบขั้นตอนที่ยังไม่ทำ ขั้นตอนที่ทำแล้วเก็บไว้เป็นประวัติ */
export async function removeLearningStep(issueId: string, stepId: string, actor: Actor): Promise<void> {
  await changeOpenIssue(issueId, actor, "plan", async (tx, { isResponsible }) => {
    if (!isResponsible) throw new LearningIssueError(409, "ลบได้เฉพาะอาจารย์ที่ปรึกษาที่ดูแลเรื่องนี้");
    const { count } = await tx.learningPlanStep.deleteMany({ where: { id: stepId, issueId, doneAt: null } });
    if (!count) throw new LearningIssueError(409, "ขั้นตอนนี้เปลี่ยนไปแล้ว กรุณาโหลดข้อมูลล่าสุด");
  });
}

/** ปิดเรื่องพร้อมสรุปผล ผู้แจ้งและที่ปรึกษาเห็นสรุปนี้ */
export async function resolveLearningIssue(issueId: string, note: string, actor: Actor): Promise<void> {
  const issue = await changeOpenIssue(issueId, actor, "resolve", async (tx, current) => {
    requirePlanner(current);
    await tx.learningIssue.update({
      where: { id: issueId }, data: { resolvedAt: new Date(), resolvedByUserId: actor.userId, resolutionNote: note }, select: { id: true },
    });
    return current;
  });
  emailTeachers([issue.reporter, issue.instructor], actor, resolvedEmail);
}

/** นักศึกษาบอกว่าทำขั้นตอนของตนเสร็จแล้ว ทำได้เฉพาะขั้นตอนของตนในเรื่องที่ยังไม่จบ อาจารย์เปิดกลับได้ */
export async function completeOwnLearningStep(issueId: string, stepId: string, actor: Actor): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.learningPlanStep.updateMany({
      where: { id: stepId, issueId, owner: LearningStepOwner.STUDENT, doneAt: null, issue: { studentId: actor.userId, resolvedAt: null } },
      data: { doneAt: new Date() },
    });
    if (!count) throw new LearningIssueError(409, "ขั้นตอนนี้เปลี่ยนไปแล้ว กรุณาโหลดหน้าใหม่");
    await writeAuditLog({
      actorUserId: actor.userId, action: "student.learning-step.done", entityType: LEARNING_ISSUE_SOURCE, entityId: issueId,
      description: formatAuditMetadata({ op: "update" }), ipAddress: actor.ipAddress,
    }, tx);
  });
}

/** แผนที่นักศึกษาเห็น มีเฉพาะรายวิชาและขั้นตอน ไม่มีสิ่งที่อาจารย์แจ้ง ผู้แจ้ง หรือผลที่บันทึก */
export const listStudentLearningPlans = (studentId: string) =>
  prisma.learningIssue.findMany({
    where: { studentId, resolvedAt: null, steps: { some: {} } },
    select: {
      id: true, type: true, courseCode: true, courseName: true,
      steps: { select: { id: true, title: true, owner: true, dueAt: true, doneAt: true }, orderBy: { createdAt: "asc" } },
    },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
