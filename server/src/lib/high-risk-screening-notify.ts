import { AlertPriority, AlertType, Role, type Prisma } from "@prisma/client";
import {
  buildHighRiskAdvisorEmail,
  buildHighRiskUnassignedEmail,
} from "./email/messages";
import { notifyManyUsers } from "./notify-batch";
import { prisma } from "./prisma";
import { buildUserHasRoleWhere } from "./roles";
import { formatStudentIdForResponse } from "./user-format";

export type HighRiskNotifyPlan =
  | {
      action: "notify_advisors";
      advisorIds: string[];
      title: string;
      message: string;
    }
  | {
      action: "notify_staff_unassigned";
      title: string;
      message: string;
    };

/** วางแผนแจ้งที่ปรึกษาเมื่อผลคัดกรอง HIGH — ไม่สร้างคิว MH อัตโนมัติ */
export function planHighRiskScreeningNotify(input: {
  assignedAdvisorIds: string[];
  sourceLabel: string;
}): HighRiskNotifyPlan {
  const source = input.sourceLabel.trim() || "แบบประเมิน";
  if (input.assignedAdvisorIds.length > 0) {
    return {
      action: "notify_advisors",
      advisorIds: Array.from(new Set(input.assignedAdvisorIds)),
      title: "ผลคัดกรองความเสี่ยงสูง — โปรดติดตาม",
      message: `พบผลคัดกรองความเสี่ยงสูง (${source}) กรุณาติดตามนิสิต และส่งต่อไปศูนย์ให้คำปรึกษาเมื่อเห็นสมควร`,
    };
  }
  return {
    action: "notify_staff_unassigned",
    title: "นิสิตความเสี่ยงสูงยังไม่มีที่ปรึกษา",
    message: `พบผลคัดกรองความเสี่ยงสูง (${source}) แต่ยังไม่มีที่ปรึกษาประจำ กรุณามอบหมายที่ปรึกษาและติดตามต่อ`,
  };
}

/**
 * แจ้งที่ปรึกษา (หรือ SD/ADMIN ถ้ายังไม่มอบหมาย) เมื่อผลคัดกรอง HIGH
 * — ไม่สร้าง CaseReferral / ไม่แจ้งทีม MH โดยตรง
 */
type HighRiskScreeningInput = {
  studentId: string;
  sourceLabel: string;
  sourceType: "SurveyResponse" | "StudentAssessment";
  sourceId?: string | null;
};

/** บันทึกแจ้งเตือนในระบบ และเตรียมอีเมลให้เรียกหลัง commit */
export async function recordHighRiskScreening(
  input: HighRiskScreeningInput,
  db: Prisma.TransactionClient = prisma,
): Promise<{ notified: number; mode: HighRiskNotifyPlan["action"]; sendEmail?: () => Promise<void> }> {
  const [student, assignments] = await Promise.all([
    db.user.findUnique({
      where: { id: input.studentId },
      select: { id: true, name: true, studentId: true },
    }),
    db.studentAdvisorAssignment.findMany({
      where: {
        studentId: input.studentId,
        isActive: true,
        advisor: { isActive: true, ...buildUserHasRoleWhere(Role.ADVISOR) },
      },
      orderBy: { createdAt: "asc" },
      select: { advisor: { select: { id: true, email: true } } },
    }),
  ]);

  if (!student) {
    return { notified: 0, mode: "notify_staff_unassigned" };
  }

  const advisors = new Map(assignments.map(({ advisor }) => [advisor.id, advisor]));
  const plan = planHighRiskScreeningNotify({
    assignedAdvisorIds: [...advisors.keys()],
    sourceLabel: input.sourceLabel,
  });

  const studentIdLabel = formatStudentIdForResponse(student.studentId);

  const users = plan.action === "notify_advisors" ? [...advisors.values()] : await db.user.findMany({
    where: {
      isActive: true,
      OR: [buildUserHasRoleWhere(Role.STUDENT_DEVELOPMENT), buildUserHasRoleWhere(Role.ADMIN)],
    },
    select: { id: true, email: true },
  });
  const buildEmail = plan.action === "notify_advisors" ? buildHighRiskAdvisorEmail : buildHighRiskUnassignedEmail;
  const emailCopy = buildEmail({
    studentName: student.name,
    studentIdLabel,
    sourceLabel: input.sourceLabel,
  });

  const recipients = users.map((user) => ({ userId: user.id, email: user.email }));
  const result = await notifyManyUsers({
    recipients,
    channels: { inApp: true },
    tx: db,
    alert: {
      studentId: student.id,
      type: AlertType.HIGH_RISK_SCREENING,
      priority: AlertPriority.CRITICAL,
      title: plan.title,
      message: plan.message,
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
    },
  });

  return {
    notified: result.alertCount,
    mode: plan.action,
    sendEmail: async () => {
      await notifyManyUsers({ recipients, channels: { inApp: false, email: true }, email: emailCopy });
    },
  };
}

/** แจ้งเตือนผลประเมินเดิมผ่านทั้งสองช่องทาง */
export async function notifyHighRiskScreening(input: HighRiskScreeningInput) {
  const { notified, mode, sendEmail } = await recordHighRiskScreening(input);
  await sendEmail?.();
  return { notified, mode };
}
