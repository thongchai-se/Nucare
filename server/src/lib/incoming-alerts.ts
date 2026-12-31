import { AlertPriority, AlertStatus, AlertType, type Prisma } from "@prisma/client";
import { writeAuditLog } from "./audit-log";
import { formatAuditMetadata } from "./audit-metadata";
import { OBSERVATION_SOURCE } from "./observation-notify";
import { STUDENT_CARE_ALERT_SOURCE } from "./student-care";
import { CRISIS_SIGNAL_SOURCE } from "./student-chat/notify-advisors-of-wellness";

export const INCOMING_FOLLOW_UP_TYPE = "ผลติดตามเรื่องที่แจ้ง";

/** ข้อความที่ผู้แจ้งเห็นเมื่ออาจารย์ไม่ได้เขียนถึงผู้แจ้งเอง รายละเอียดอยู่ในบันทึกการพูดคุย */
export const CONVERSATION_CLOSE_NOTE = "พูดคุยและติดตามแล้ว";

/** เรื่องที่เลือกถูกปิดหรือเปลี่ยนสถานะไปก่อนบันทึก */
export class MatterChangedError extends Error {
  constructor() {
    super("บางเรื่องถูกปิดหรือเปลี่ยนสถานะไปแล้ว ยังไม่ได้บันทึก กรุณาตรวจสอบรายการแล้วลองใหม่");
  }
}

/** เรื่องที่คนอื่นหรือระบบแจ้งเกี่ยวกับนักศึกษา ต้องตรงกับ incomingSource ฝั่ง client */
export const incomingAlertWhere = {
  OR: [
    { type: AlertType.BEHAVIOR_REPORTED },
    { sourceType: { in: [OBSERVATION_SOURCE, STUDENT_CARE_ALERT_SOURCE] } },
    { type: AlertType.ADVISOR_FOLLOW_UP, sourceType: CRISIS_SIGNAL_SOURCE, priority: AlertPriority.CRITICAL },
  ],
} satisfies Prisma.AlertWhereInput;

type ReporterFields = { type: AlertType; sourceType: string | null; actor: { name: string } | null };

/** ส่งชื่อผู้แจ้งเฉพาะข้อสังเกตและคำขอติดตาม แจ้งเตือนชนิดอื่นไม่เปิดเผยผู้กระทำ */
export function withReporterName<T extends ReporterFields>({ actor, ...alert }: T) {
  const named = alert.type === AlertType.BEHAVIOR_REPORTED || alert.sourceType === STUDENT_CARE_ALERT_SOURCE;
  return { ...alert, reporterName: named ? actor?.name ?? null : null };
}

/** ปิดเรื่องที่แจ้งถึงผู้ใช้คนนี้ในธุรกรรม เรื่องที่ยังไม่กดรับถือว่ารับพร้อมกัน เพราะติดตามจริงแล้ว */
export async function closeIncomingAlerts(tx: Prisma.TransactionClient, input: {
  actorUserId: string; studentId: string; ids: readonly string[]; note: string; now: Date; ipAddress?: string | null;
}): Promise<void> {
  const ids = [...new Set(input.ids)];
  if (!ids.length) return;
  const where: Prisma.AlertWhereInput = {
    id: { in: ids }, recipientUserId: input.actorUserId, studentId: input.studentId,
    status: { not: AlertStatus.CLOSED }, AND: [incomingAlertWhere],
  };
  await tx.alert.updateMany({ where: { ...where, acknowledgedAt: null }, data: { acknowledgedAt: input.now } });
  const { count } = await tx.alert.updateMany({
    where, data: { status: AlertStatus.CLOSED, closedAt: input.now, resolutionNote: input.note },
  });
  if (count !== ids.length) throw new MatterChangedError();
  for (const id of ids) {
    await writeAuditLog({
      actorUserId: input.actorUserId, action: "alerts.close", entityType: "Alert", entityId: id,
      description: formatAuditMetadata({ mode: "follow_up", hasNote: true }), ipAddress: input.ipAddress,
    }, tx);
  }
}
