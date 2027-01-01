import {
  CareTeacherKind, Role, StaffConsultationSide as Side, StaffConsultationStatus as Status, type Prisma,
} from "@prisma/client";
import { z } from "zod";
import { writeAuditLog } from "./audit-log";
import { formatAuditMetadata } from "./audit-metadata";
import { activeRecipientWhere, emailRecipients, type Recipient } from "./follow-up-notification";
import { prisma } from "./prisma";
import { activeCareStudentWhere } from "./student-care";
import { formatStudentIdForResponse } from "./user-format";

const PAGE_SIZE = 10;
const MESSAGE_LIMIT = 200;
const TEACHER_LIMIT = 20;
const selectRecipient = { id: true, email: true } as const;

const id = z.string().trim().min(1).max(64);
const message = z.string().trim().min(1).max(4000);
export const teacherConsultationSchema = z.strictObject({ studentId: id, message, isUrgent: z.boolean() });
export const developmentConsultationSchema = teacherConsultationSchema.extend({ teacherId: id });
export const consultationReplySchema = z.strictObject({ message });
export const consultationListQuery = z.strictObject({
  status: z.enum(["open", "closed"]).default("open"),
  page: z.string().regex(/^[1-9]\d{0,5}$/).default("1").transform(Number),
});
export const teacherSearchQuery = z.strictObject({ search: z.string().trim().max(100).default(""), studentId: id.optional() });

/** ผู้ใช้กับฝั่งที่เข้ามา กำหนดจากเส้นทาง API ไม่ใช่จากข้อมูลที่ส่งมา */
export type ConsultationViewer = { side: Side; userId: string };
export type ConsultationInput = z.infer<typeof teacherConsultationSchema> & { teacherId: string };
type Result<T> = ({ ok: true } & T) | { ok: false; status: 404 | 409; message: string };

const waitingFor: Record<Side, Status> = {
  TEACHER: Status.WAITING_TEACHER, STUDENT_DEVELOPMENT: Status.WAITING_STUDENT_DEVELOPMENT,
};
const otherSide = (side: Side) => side === Side.TEACHER ? Side.STUDENT_DEVELOPMENT : Side.TEACHER;

/**
 * อาจารย์เห็นเฉพาะเรื่องของตน งานพัฒนานักศึกษาเห็นทุกเรื่องของทีม
 * คนที่มีทั้งสองบทบาทตอบเรื่องของตัวเองในนามทีมไม่ได้
 */
export const consultationScope = ({ side, userId }: ConsultationViewer): Prisma.StaffConsultationWhereInput => ({
  teacherId: side === Side.TEACHER ? userId : { not: userId },
  student: activeCareStudentWhere,
});

/** อีเมลไม่มีชื่อนักศึกษาหรือข้อความที่คุยกัน */
const consultationEmail = (from: Side, isUrgent: boolean) => ({
  subject: `[NUCare] ${isUrgent ? "เรื่องด่วน: " : ""}${from === Side.TEACHER ? "อาจารย์" : "งานพัฒนานักศึกษา"}ส่งเรื่องนักศึกษาถึงคุณ`,
  text: "กรุณาเข้าสู่ระบบ NUCare เพื่ออ่านและตอบ",
});

/** ผู้รับอีเมลของอีกฝั่ง เรื่องที่มีเจ้าหน้าที่ตอบแล้วแจ้งเฉพาะคนที่คุยอยู่ */
async function findRecipients(tx: Prisma.TransactionClient, to: Side, consultation: { id: string; teacherId: string }): Promise<Recipient[]> {
  if (to === Side.TEACHER) return tx.user.findMany({ where: { id: consultation.teacherId, isActive: true }, select: selectRecipient });
  const team: Prisma.UserWhereInput = { AND: [activeRecipientWhere(Role.STUDENT_DEVELOPMENT), { id: { not: consultation.teacherId } }] };
  const talking = await tx.user.findMany({
    where: { ...team, staffConsultationMessages: { some: { consultationId: consultation.id, side: Side.STUDENT_DEVELOPMENT } } },
    select: selectRecipient,
  });
  return talking.length ? talking : tx.user.findMany({ where: team, select: selectRecipient });
}

const activeTeacherWhere = activeRecipientWhere(Role.ADVISOR);

/** เพิ่มข้อความ สลับฝั่งที่ต้องตอบ และคืนฟังก์ชันส่งอีเมลให้เรียกหลัง commit */
async function addMessage(
  tx: Prisma.TransactionClient, viewer: ConsultationViewer,
  consultation: { id: string; teacherId: string; isUrgent: boolean }, body: string,
) {
  const to = otherSide(viewer.side);
  const created = await tx.staffConsultationMessage.create({
    data: { consultationId: consultation.id, authorId: viewer.userId, side: viewer.side, body }, select: { id: true },
  });
  await tx.staffConsultation.update({
    where: { id: consultation.id }, data: { status: waitingFor[to], isUrgent: consultation.isUrgent },
  });
  const recipients = await findRecipients(tx, to, consultation);
  return { messageId: created.id, send: () => emailRecipients(recipients, consultationEmail(viewer.side, consultation.isUrgent)) };
}

/** เปิดเรื่องใหม่ หรือเพิ่มข้อความในเรื่องเดิมที่ยังไม่ปิดของอาจารย์กับนักศึกษาคู่เดียวกัน */
export async function openStaffConsultation(
  tx: Prisma.TransactionClient, viewer: ConsultationViewer, input: ConsultationInput, ipAddress: string | null,
): Promise<Result<{ id: string; send: () => Promise<void> }>> {
  if (viewer.side === Side.STUDENT_DEVELOPMENT && input.teacherId === viewer.userId) {
    return { ok: false, status: 409, message: "กรุณาเลือกอาจารย์คนอื่นที่ไม่ใช่ตัวคุณ" };
  }
  // ล็อกแถวอาจารย์กันสองคำขอพร้อมกันเปิดเรื่องซ้ำ
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${input.teacherId} FOR NO KEY UPDATE`;
  const [student, teacher] = await Promise.all([
    tx.user.findFirst({
      where: { id: input.studentId, ...activeCareStudentWhere },
      select: { id: true, studentAssignments: { where: { advisorId: input.teacherId, isActive: true }, take: 1, select: { id: true } } },
    }),
    tx.user.findFirst({ where: { AND: [activeTeacherWhere, { id: input.teacherId }] }, select: { id: true } }),
  ]);
  if (!student) return { ok: false, status: 404, message: "ไม่พบนักศึกษาที่เปิดใช้งาน" };
  if (!teacher) return { ok: false, status: 404, message: "ไม่พบอาจารย์ที่เปิดใช้งาน" };

  const existing = await tx.staffConsultation.findFirst({
    where: { studentId: student.id, teacherId: teacher.id, status: { not: Status.CLOSED } }, select: { id: true, isUrgent: true },
  });
  const row = existing ?? await tx.staffConsultation.create({
    data: {
      studentId: student.id, teacherId: teacher.id, openedBy: viewer.side, isUrgent: input.isUrgent,
      teacherKind: student.studentAssignments.length ? CareTeacherKind.ADVISOR : CareTeacherKind.INSTRUCTOR,
      status: waitingFor[otherSide(viewer.side)],
    },
    select: { id: true, isUrgent: true },
  });
  const { send } = await addMessage(tx, viewer, { id: row.id, teacherId: teacher.id, isUrgent: row.isUrgent || input.isUrgent }, input.message);
  await writeAuditLog({
    actorUserId: viewer.userId, action: existing ? "staff-consultation.reply" : "staff-consultation.create",
    entityType: "StaffConsultation", entityId: row.id,
    description: formatAuditMetadata({ side: viewer.side, urgent: input.isUrgent }), ipAddress,
  }, tx);
  return { ok: true, id: row.id, send };
}

/** ล็อกเรื่องที่ผู้ใช้มีสิทธิ์และยังไม่ปิด */
async function lockOpenConsultation(tx: Prisma.TransactionClient, viewer: ConsultationViewer, consultationId: string) {
  await tx.$queryRaw`SELECT id FROM "StaffConsultation" WHERE id = ${consultationId} FOR UPDATE`;
  return tx.staffConsultation.findFirst({
    where: { AND: [consultationScope(viewer), { id: consultationId }] },
    select: { id: true, teacherId: true, isUrgent: true, status: true, teacher: { select: { isActive: true } } },
  });
}

const missing = { ok: false, status: 404, message: "ไม่พบเรื่องนี้" } as const;
const closed = { ok: false, status: 409, message: "เรื่องนี้ปิดแล้ว" } as const;

/** ตอบได้เฉพาะเรื่องของตนที่ยังไม่ปิด */
export async function replyStaffConsultation(
  tx: Prisma.TransactionClient, viewer: ConsultationViewer, consultationId: string, body: string, ipAddress: string | null,
): Promise<Result<{ send: () => Promise<void> }>> {
  const row = await lockOpenConsultation(tx, viewer, consultationId);
  if (!row) return missing;
  if (row.status === Status.CLOSED) return closed;
  if (viewer.side === Side.STUDENT_DEVELOPMENT && !row.teacher.isActive) {
    return { ok: false, status: 409, message: "อาจารย์คนนี้ไม่อยู่ในระบบแล้ว กรุณาปิดเรื่องและส่งถึงอาจารย์คนอื่น" };
  }
  const { send } = await addMessage(tx, viewer, row, body);
  await writeAuditLog({
    actorUserId: viewer.userId, action: "staff-consultation.reply", entityType: "StaffConsultation", entityId: row.id,
    description: formatAuditMetadata({ side: viewer.side }), ipAddress,
  }, tx);
  return { ok: true, send };
}

/** ปิดได้ทั้งสองฝั่ง ประวัติยังอ่านได้ */
export async function closeStaffConsultation(
  tx: Prisma.TransactionClient, viewer: ConsultationViewer, consultationId: string, ipAddress: string | null, now = new Date(),
): Promise<Result<object>> {
  const row = await lockOpenConsultation(tx, viewer, consultationId);
  if (!row) return missing;
  if (row.status === Status.CLOSED) return closed;
  await tx.staffConsultation.update({ where: { id: row.id }, data: { status: Status.CLOSED, closedAt: now } });
  await writeAuditLog({
    actorUserId: viewer.userId, action: "staff-consultation.close", entityType: "StaffConsultation", entityId: row.id,
    description: formatAuditMetadata({ side: viewer.side }), ipAddress,
  }, tx);
  return { ok: true };
}

const summarySelect = {
  id: true, openedBy: true, teacherKind: true, isUrgent: true, status: true, createdAt: true, updatedAt: true, closedAt: true,
  student: { select: { id: true, name: true, studentId: true } },
  teacher: { select: { id: true, name: true } },
} satisfies Prisma.StaffConsultationSelect;

function toSummary({ student, status, ...row }: Prisma.StaffConsultationGetPayload<{ select: typeof summarySelect }>, side: Side) {
  return {
    ...row, status, needsReply: status === waitingFor[side],
    student: { id: student.id, name: student.name, studentCode: formatStudentIdForResponse(student.studentId) },
  };
}

/** จำนวนเรื่องที่รอฝั่งของผู้ใช้ตอบ ใช้เป็นตัวเลขบนเมนู */
export const countWaitingConsultations = (viewer: ConsultationViewer) =>
  prisma.staffConsultation.count({ where: { ...consultationScope(viewer), status: waitingFor[viewer.side] } });

/** เรื่องที่รอเราตอบมาก่อน แล้วเรื่องด่วน แล้วที่เคลื่อนไหวล่าสุด */
export async function listStaffConsultations(viewer: ConsultationViewer, { status, page }: z.output<typeof consultationListQuery>) {
  const where: Prisma.StaffConsultationWhereInput = {
    ...consultationScope(viewer), status: status === "closed" ? Status.CLOSED : { not: Status.CLOSED },
  };
  const [open, closedCount, waiting] = await Promise.all([
    prisma.staffConsultation.count({ where: { ...consultationScope(viewer), status: { not: Status.CLOSED } } }),
    prisma.staffConsultation.count({ where: { ...consultationScope(viewer), status: Status.CLOSED } }),
    countWaitingConsultations(viewer),
  ]);
  const total = status === "closed" ? closedCount : open;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const rows = await prisma.staffConsultation.findMany({
    where,
    orderBy: [
      // ลำดับ enum คือรองานพัฒนานักศึกษาก่อนรออาจารย์
      ...(status === "open" ? [{ status: viewer.side === Side.TEACHER ? "desc" as const : "asc" as const }, { isUrgent: "desc" as const }] : []),
      { updatedAt: "desc" }, { id: "asc" },
    ],
    skip: (currentPage - 1) * PAGE_SIZE, take: PAGE_SIZE,
    select: { ...summarySelect, messages: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { side: true, body: true } } },
  });
  return {
    total, counts: { open, closed: closedCount }, waiting, page: currentPage, pageSize: PAGE_SIZE,
    consultations: rows.map(({ messages: [latest], ...row }) => ({ ...toSummary(row, viewer.side), lastMessage: latest ?? null })),
  };
}

/** ข้อความทั้งเรื่อง เรียงจากเก่าไปใหม่ */
export async function findStaffConsultation(viewer: ConsultationViewer, consultationId: string) {
  const row = await prisma.staffConsultation.findFirst({
    where: { AND: [consultationScope(viewer), { id: consultationId }] },
    select: {
      ...summarySelect,
      messages: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: MESSAGE_LIMIT,
        select: { id: true, side: true, body: true, createdAt: true, author: { select: { name: true } } },
      },
    },
  });
  if (!row) return null;
  const { messages, ...summary } = row;
  return {
    ...toSummary(summary, viewer.side),
    messages: messages.reverse().map(({ author, ...item }) => ({ ...item, authorName: author?.name ?? null })),
  };
}

/** อาจารย์ที่ติดต่อได้ อาจารย์ที่ปรึกษาของนักศึกษาที่เลือกอยู่บนสุด */
export async function searchConsultationTeachers(actorUserId: string, { search, studentId }: z.output<typeof teacherSearchQuery>) {
  const available: Prisma.UserWhereInput = {
    AND: [activeTeacherWhere, { id: { not: actorUserId } }, search ? { name: { contains: search, mode: "insensitive" } } : {}],
  };
  const select = { id: true, name: true } as const;
  const advisors = studentId ? await prisma.user.findMany({
    where: { ...available, advisorAssignments: { some: { studentId, isActive: true } } }, orderBy: { name: "asc" }, take: TEACHER_LIMIT, select,
  }) : [];
  const others = search ? await prisma.user.findMany({
    where: { ...available, id: { notIn: advisors.map((teacher) => teacher.id) } }, orderBy: [{ name: "asc" }, { id: "asc" }], take: TEACHER_LIMIT, select,
  }) : [];
  return [...advisors.map((teacher) => ({ ...teacher, isAdvisor: true })), ...others.map((teacher) => ({ ...teacher, isAdvisor: false }))]
    .slice(0, TEACHER_LIMIT);
}
