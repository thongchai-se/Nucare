import { AlertStatus, AlertType, ReferralTarget } from "@prisma/client";
import { ACTIVE_REFERRAL_STATUSES } from "./active-referral";
import { urgentScreeningFollowUp } from "./email/messages";
import { prisma } from "./prisma";
import { loadScreeningFollowUps } from "./screening-follow-up";
import { resolveScreeningReviewCutoff, SCREENING_REVIEW_ACK_ACTION, SCREENING_REVIEW_SOURCE_TYPE } from "./screening-review";
import { contactStudentSelect, toContactStudent } from "./student-chat/notify-advisors-of-wellness";

/** แจ้งเตือนผลแบบประเมินที่ต้องติดต่อโดยเร็ว เช่น คำตอบเรื่องทำร้ายตนเอง */
export const urgentScreeningWhere = { type: AlertType.HIGH_RISK_SCREENING, title: urgentScreeningFollowUp.title };

/** นักศึกษาที่ตอบแบบประเมินเสี่ยงต่อชีวิตและยังไม่มีใครในสามฝ่ายติดต่อหรือเปิดเคส หนึ่งรายการต่อคน */
export async function listUrgentScreenings(userId: string, now = new Date()) {
  const alerts = await prisma.alert.findMany({
    where: {
      ...urgentScreeningWhere, recipientUserId: userId, status: { not: AlertStatus.CLOSED },
      sourceType: SCREENING_REVIEW_SOURCE_TYPE, sourceId: { not: null }, createdAt: { gte: resolveScreeningReviewCutoff(now) }, studentId: { not: null },
    },
    orderBy: { createdAt: "desc" }, distinct: ["studentId"], take: 50,
    select: { sourceId: true, createdAt: true, studentId: true },
  });
  if (!alerts.length) return [];
  const students = await prisma.user.findMany({
    where: { id: { in: alerts.flatMap(({ studentId }) => studentId ?? []) }, isActive: true }, select: contactStudentSelect,
  });
  const studentById = new Map(students.map((student) => [student.id, student]));
  const items = alerts.flatMap(({ sourceId, createdAt, studentId }) => {
    const student = studentById.get(studentId ?? "");
    return sourceId && student ? [{ responseId: sourceId, createdAt, student }] : [];
  });
  if (!items.length) return [];
  const studentIds = items.map(({ student }) => student.id);
  const [followUps, cases] = await Promise.all([
    loadScreeningFollowUps(
      items.map(({ responseId, createdAt, student }) => ({ id: responseId, studentId: student.id, submittedAt: createdAt })),
      SCREENING_REVIEW_ACK_ACTION, SCREENING_REVIEW_SOURCE_TYPE,
    ),
    prisma.caseReferral.findMany({
      where: { studentId: { in: studentIds }, target: ReferralTarget.COUNSELING_CENTER, status: { in: ACTIVE_REFERRAL_STATUSES } },
      select: { studentId: true, acceptedBy: { select: { name: true } } },
    }),
  ]);
  const ownerByStudent = new Map(cases.map(({ studentId, acceptedBy }) => [studentId, acceptedBy?.name ?? null]));
  return items.filter(({ responseId }) => followUps.get(responseId) !== "FOLLOWED_UP").map(({ responseId, createdAt, student }) => ({
    responseId, createdAt, student: toContactStudent(student),
    hasOpenCase: ownerByStudent.has(student.id), caseOwnerName: ownerByStudent.get(student.id) ?? null,
  }));
}
