import { LearningIssueCategory, LearningIssueType, LearningStepOwner, Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { bangkokMidnight, dateOnlySchema } from "./academic-calendar";
import { writeAuditLog } from "./audit-log";
import { formatAuditMetadata } from "./audit-metadata";
import { bangkokCareDate } from "./care-report-period";
import { emailRecipients } from "./follow-up-notification";
import { logger } from "./logger";
import { findActiveAdvisors } from "./observation-notify";
import { prisma } from "./prisma";
import { notifyStudent } from "./student-notification";
import { formatStudentIdForResponse } from "./user-format";

export const LEARNING_ISSUE_SOURCE = "LearningIssue";
const LIST_LIMIT = 300;
const MAX_STEPS = 20;

const issueEmail = {
  subject: "[NUCare] มีปัญหาการเรียนหรือการฝึกที่ควรติดตาม",
  text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูรายละเอียดและวางแผนช่วยเหลือ",
};

const today = (): string => bangkokCareDate(new Date());
const text = (max: number) => z.string().trim().min(1).max(max);

const reportFields = {
  studentId: z.string().min(1).max(64),
  category: z.enum(LearningIssueCategory),
  courseCode: text(20).optional(),
  courseName: text(200),
  absenceCount: z.number().int().min(1).max(200).optional(),
  occurredAt: dateOnlySchema.refine((value) => value <= today(), "วันที่พบต้องไม่เกินวันนี้"),
  details: text(2000),
};

/** แหล่งฝึกมีได้เฉพาะปัญหาการฝึก และจำนวนครั้งต้องมาคู่กับการขาดเสมอ */
export const learningIssueReportSchema = z
  .discriminatedUnion("type", [
    z.object({ type: z.literal(LearningIssueType.COURSE), ...reportFields }).strict(),
    z.object({ type: z.literal(LearningIssueType.PRACTICE), ...reportFields, practiceSite: text(200).optional() }).strict(),
  ])
  .refine(({ category, absenceCount }) => (category === LearningIssueCategory.ABSENCE) === (absenceCount !== undefined), "กรุณาระบุจำนวนครั้งที่ขาด");

export const learningStepSchema = z
  .object({
    title: text(500),
    owner: z.enum(LearningStepOwner),
    dueAt: dateOnlySchema.refine((value) => value >= today(), "กำหนดเสร็จต้องไม่ก่อนวันนี้").optional(),
  })
  .strict();

export const learningStepUpdateSchema = z.discriminatedUnion("done", [
  z.object({ done: z.literal(true), result: text(1000).optional() }).strict(),
  z.object({ done: z.literal(false) }).strict(),
]);

export const learningResolveSchema = z.object({ note: text(2000) }).strict();

export type LearningIssueReport = z.infer<typeof learningIssueReportSchema>;

/** ข้อผิดพลาดที่แสดงต่อผู้ใช้ได้ */
export class LearningIssueError extends Error {
  constructor(readonly status: 404 | 409, message: string) {
    super(message);
  }
}

/** เห็นและจัดการได้เฉพาะอาจารย์ที่ปรึกษาปัจจุบันของนักศึกษา และอาจารย์ที่แจ้งเรื่อง */
const viewerWhere = (userId: string): Prisma.LearningIssueWhereInput => ({
  student: { isActive: true },
  OR: [{ reporterId: userId }, { student: { studentAssignments: { some: { advisorId: userId, isActive: true } } } }],
});

const issueSelect = {
  id: true, type: true, category: true, courseCode: true, courseName: true, practiceSite: true, absenceCount: true,
  occurredAt: true, details: true, resolvedAt: true, resolutionNote: true, createdAt: true, reporterId: true,
  reporter: { select: { name: true } },
  resolvedBy: { select: { name: true } },
  student: {
    select: {
      id: true, name: true, studentId: true, studyYear: true, section: true,
      studentAssignments: { where: { isActive: true, advisor: { isActive: true } }, select: { advisorId: true } },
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
  return rows.map(({ reporterId, reporter, resolvedBy, student: { studentAssignments, ...student }, ...issue }) => {
    const isAdvisee = studentAssignments.some(({ advisorId }) => advisorId === userId);
    return {
      ...issue,
      student: { ...student, studentId: formatStudentIdForResponse(student.studentId) },
      reporterName: reporter.name,
      resolvedByName: resolvedBy?.name ?? null,
      isReporter: reporterId === userId,
      isAdvisee,
      // นักศึกษาที่ยังไม่มีที่ปรึกษา ผู้แจ้งต้องดูแลเรื่องต่อเอง
      isResponsible: isAdvisee || studentAssignments.length === 0,
    };
  });
}

/**
 * บันทึกปัญหาที่อาจารย์แจ้งและส่งอีเมลถึงที่ปรึกษาคนอื่นของนักศึกษา อีเมลไม่มีชื่อหรือรายละเอียด
 * ในระบบที่ปรึกษาเห็นจากรายการโดยตรง ถ้าเปลี่ยนที่ปรึกษา คนใหม่จึงเห็นเรื่องที่ยังไม่จบทันที
 */
export async function reportLearningIssue(input: LearningIssueReport, actor: { userId: string; ipAddress: string | null }) {
  const saved = await prisma.$transaction(async (tx) => {
    const student = await tx.user.findFirst({ where: { id: input.studentId, role: Role.STUDENT, isActive: true }, select: { id: true } });
    if (!student) throw new LearningIssueError(404, "ไม่พบนักศึกษาที่ระบุ");
    const issue = await tx.learningIssue.create({
      data: { ...input, occurredAt: bangkokMidnight(input.occurredAt), reporterId: actor.userId },
      select: { id: true },
    });
    await writeAuditLog({
      actorUserId: actor.userId, action: "advisor.learning-issue.create", entityType: LEARNING_ISSUE_SOURCE, entityId: issue.id,
      description: formatAuditMetadata({ type: input.type, category: input.category }), ipAddress: actor.ipAddress,
    }, tx);
    return { id: issue.id, advisors: await findActiveAdvisors(tx, student.id) };
  });
  const others = saved.advisors.filter(({ id }) => id !== actor.userId);
  void emailRecipients(others, issueEmail).catch(() => logger.error("learning_issue.email_failed"));
  return { id: saved.id, hasAdvisor: saved.advisors.length > 0, notifiedAdvisorCount: others.length };
}

/** ข้อความตอบผู้แจ้งตามผู้ที่ได้รับเรื่องจริง */
export function learningIssueSavedMessage({ hasAdvisor, notifiedAdvisorCount }: { hasAdvisor: boolean; notifiedAdvisorCount: number }): string {
  if (notifiedAdvisorCount) return "บันทึกแล้ว อาจารย์ที่ปรึกษาเห็นเรื่องนี้แล้ว";
  return hasAdvisor
    ? "บันทึกแล้ว วางแผนช่วยเหลือต่อได้เลย"
    : "บันทึกแล้ว แต่นักศึกษายังไม่มีอาจารย์ที่ปรึกษา คุณวางแผนช่วยเหลือเองได้";
}

type Actor = { userId: string; ipAddress: string | null };

/** ล็อกเรื่องไว้ระหว่างแก้ ตรวจสิทธิ์ และไม่ให้แก้เรื่องที่ปิดแล้ว */
async function changeOpenIssue<T>(
  issueId: string, actor: Actor, action: "plan" | "resolve",
  change: (tx: Prisma.TransactionClient, issue: { id: string; student: { id: string; email: string | null }; steps: { id: string }[] }) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "LearningIssue" WHERE id = ${issueId} FOR UPDATE`;
    const issue = await tx.learningIssue.findFirst({
      where: { id: issueId, AND: [viewerWhere(actor.userId)] },
      select: { id: true, resolvedAt: true, student: { select: { id: true, email: true } }, steps: { select: { id: true } } },
    });
    if (!issue) throw new LearningIssueError(404, "ไม่พบเรื่องนี้ หรือคุณไม่มีสิทธิ์จัดการ");
    if (issue.resolvedAt) throw new LearningIssueError(409, "เรื่องนี้ปิดไปแล้ว กรุณาโหลดข้อมูลล่าสุด");
    const result = await change(tx, issue);
    await writeAuditLog({
      actorUserId: actor.userId, action: `advisor.learning-issue.${action}`, entityType: LEARNING_ISSUE_SOURCE, entityId: issueId,
      description: formatAuditMetadata({ op: "update" }), ipAddress: actor.ipAddress,
    }, tx);
    return result;
  });
}

/** เพิ่มขั้นตอนในแผน และแจ้งนักศึกษาเมื่อยังไม่มีแจ้งเตือนเรื่องเดียวกันที่ยังไม่อ่าน */
export async function addLearningStep(issueId: string, input: z.infer<typeof learningStepSchema>, actor: Actor): Promise<void> {
  const student = await changeOpenIssue(issueId, actor, "plan", async (tx, issue) => {
    if (issue.steps.length >= MAX_STEPS) throw new LearningIssueError(409, `แผนหนึ่งเรื่องมีได้ไม่เกิน ${MAX_STEPS} ขั้นตอน`);
    await tx.learningPlanStep.create({
      data: { issueId, title: input.title, owner: input.owner, dueAt: input.dueAt ? bangkokMidnight(input.dueAt) : null },
    });
    const unread = await tx.alert.findFirst({
      where: { recipientUserId: issue.student.id, sourceType: LEARNING_ISSUE_SOURCE, sourceId: issueId, status: "OPEN" },
      select: { id: true },
    });
    return unread ? null : issue.student;
  });
  if (!student) return;
  await notifyStudent(student, {
    actorUserId: actor.userId, sourceType: LEARNING_ISSUE_SOURCE, sourceId: issueId,
    title: "แผนช่วยเหลือการเรียนของคุณ", message: "อาจารย์เพิ่มขั้นตอนในแผนช่วยเหลือการเรียนของคุณ",
  });
}

/** ทำเครื่องหมายว่าขั้นตอนเสร็จแล้วพร้อมผล หรือเปิดกลับเมื่อกดผิด */
export async function updateLearningStep(
  issueId: string, stepId: string, input: z.infer<typeof learningStepUpdateSchema>, actor: Actor,
): Promise<void> {
  await changeOpenIssue(issueId, actor, "plan", async (tx) => {
    const { count } = await tx.learningPlanStep.updateMany({
      where: { id: stepId, issueId, doneAt: input.done ? null : { not: null } },
      data: input.done ? { doneAt: new Date(), result: input.result ?? null } : { doneAt: null, result: null },
    });
    if (!count) throw new LearningIssueError(409, "ขั้นตอนนี้เปลี่ยนไปแล้ว กรุณาโหลดข้อมูลล่าสุด");
  });
}

/** ลบขั้นตอนที่ยังไม่ทำ ขั้นตอนที่ทำแล้วเก็บไว้เป็นประวัติ */
export async function removeLearningStep(issueId: string, stepId: string, actor: Actor): Promise<void> {
  await changeOpenIssue(issueId, actor, "plan", async (tx) => {
    const { count } = await tx.learningPlanStep.deleteMany({ where: { id: stepId, issueId, doneAt: null } });
    if (!count) throw new LearningIssueError(409, "ขั้นตอนนี้เปลี่ยนไปแล้ว กรุณาโหลดข้อมูลล่าสุด");
  });
}

/** ปิดเรื่องพร้อมสรุปผล ผู้แจ้งและที่ปรึกษาเห็นสรุปนี้ */
export async function resolveLearningIssue(issueId: string, note: string, actor: Actor): Promise<void> {
  await changeOpenIssue(issueId, actor, "resolve", (tx) =>
    tx.learningIssue.update({
      where: { id: issueId }, data: { resolvedAt: new Date(), resolvedByUserId: actor.userId, resolutionNote: note }, select: { id: true },
    }));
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
