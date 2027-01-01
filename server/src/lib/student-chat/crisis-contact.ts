import {
  AlertPriority, AlertStatus, AlertType, CrisisContactOutcome, ReferralTarget, Role, type Prisma, type PrismaClient,
} from "@prisma/client";
import { z } from "zod";
import { writeAuditLog } from "../audit-log";
import { formatAuditMetadata } from "../audit-metadata";
import { prisma } from "../prisma";
import type { WellnessTrendSignalCode } from "./wellness-signals";

export const CRISIS_CODE = "SELF_HARM_CRISIS" satisfies WellnessTrendSignalCode;
/** แจ้งเตือนที่สร้างเมื่อแชท AI พบข้อความที่บอกถึงอันตรายต่อชีวิต */
export const crisisWhere = {
  sourceType: "StudentWellnessTrend", type: AlertType.ADVISOR_FOLLOW_UP, priority: AlertPriority.CRITICAL,
};

const RECORDED_BY = " · บันทึกโดย ";
const RESOLVED_LABEL = { SAFE: "ติดต่อแล้ว ปลอดภัย", FALSE_ALARM: "เตือนผิด" } as const;

export const crisisContactSchema = z.strictObject({
  studentId: z.string().trim().min(1).max(64),
  outcome: z.enum(["SAFE", "FALSE_ALARM", "UNREACHABLE"]),
  /** ครั้งล่าสุดที่ผู้บันทึกเห็นบนจอ กันการปิดข้อความใหม่ที่ยังไม่มีใครเห็น */
  lastDetectedAt: z.iso.datetime(),
});

export class CrisisContactError extends Error {
  constructor(readonly status: 404 | 409, message: string) {
    super(message);
  }
}

/** ที่ปรึกษาปัจจุบัน หรือทีมที่ระบบส่งเรื่องของนักศึกษาคนนี้ให้ เท่านั้นที่บันทึกผลได้ */
async function canRecordContact(
  tx: Prisma.TransactionClient, actor: { userId: string; roles: readonly Role[] }, studentId: string,
): Promise<boolean> {
  if (actor.roles.includes(Role.ADVISOR) && await tx.studentAdvisorAssignment.findFirst({
    where: { studentId, advisorId: actor.userId, isActive: true }, select: { id: true },
  })) return true;
  if (!actor.roles.includes(Role.MENTAL_HEALTH) && !actor.roles.includes(Role.STUDENT_DEVELOPMENT)) return false;
  return Boolean(await tx.alert.findFirst({
    where: { ...crisisWhere, studentId, recipientUserId: actor.userId }, select: { id: true },
  }));
}

/**
 * บันทึกผลหลังติดต่อนักศึกษา ปลอดภัยหรือเตือนผิดจะปิดเรื่องของทุกคนและเอาป้ายลง
 * ติดต่อไม่ได้เก็บไว้เป็นประวัติ เรื่องยังค้างและเตือนซ้ำตามเดิม
 */
export async function recordCrisisContact(
  input: z.output<typeof crisisContactSchema>,
  actor: { userId: string; roles: readonly Role[]; ipAddress: string | null },
  now = new Date(),
): Promise<void> {
  const { studentId, outcome } = input;
  await prisma.$transaction(async (tx) => {
    // แชทล็อกแถวเดียวกันก่อนบันทึกสัญญาณ จึงไม่มีข้อความใหม่แทรกระหว่างปิดเรื่อง
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${studentId} FOR UPDATE`;
    if (!await canRecordContact(tx, actor, studentId)) throw new CrisisContactError(404, "ไม่พบเรื่องที่ต้องติดต่อ");
    const signal = await tx.studentWellnessTrendSummary.findUnique({
      where: { studentId_signalCode: { studentId, signalCode: CRISIS_CODE } },
      select: { id: true, lastDetectedAt: true, resolvedAt: true },
    });
    if (!signal || signal.resolvedAt) throw new CrisisContactError(409, "มีผู้บันทึกผลเรื่องนี้แล้ว");
    if (signal.lastDetectedAt.getTime() !== Date.parse(input.lastDetectedAt)) {
      throw new CrisisContactError(409, "แชทพบข้อความใหม่หลังจากที่คุณเปิดหน้านี้ กรุณาตรวจสอบแล้วบันทึกอีกครั้ง");
    }

    const contact = await tx.crisisContact.create({
      data: { studentId, actorUserId: actor.userId, outcome, createdAt: now }, select: { id: true, actor: { select: { name: true } } },
    });
    if (outcome !== "UNREACHABLE") {
      await tx.studentWellnessTrendSummary.update({ where: { id: signal.id }, data: { resolvedAt: now } });
      const open = { ...crisisWhere, studentId, status: { not: AlertStatus.CLOSED } };
      await tx.alert.updateMany({ where: { ...open, acknowledgedAt: null }, data: { acknowledgedAt: now } });
      await tx.alert.updateMany({
        where: open,
        data: {
          status: AlertStatus.CLOSED, closedAt: now,
          resolutionNote: `${RESOLVED_LABEL[outcome]}${RECORDED_BY}${contact.actor?.name ?? "บุคลากร"}`,
        },
      });
    }
    await writeAuditLog({
      actorUserId: actor.userId, action: "crisis-contact.create", entityType: "CrisisContact", entityId: contact.id,
      description: formatAuditMetadata({ outcome }), ipAddress: actor.ipAddress,
    }, tx);
  });
}

/**
 * เปิดเคสแล้วถือว่าจบรอบเร่งด่วน เพราะติดตามต่อในเคส แจ้งเตือนของที่ปรึกษายังอยู่ให้ติดตามเอง
 * เคสของงานพัฒนานักศึกษาต้องเปิดจากเรื่องนี้โดยตรง เคสเรื่องอื่นต้องไม่ทำให้ป้ายหายไป
 */
export async function closeCrisisSignals(
  tx: Prisma.TransactionClient,
  { studentId, actorUserId, target, fromCrisis, now }: { studentId: string; actorUserId: string; target: ReferralTarget; fromCrisis: boolean; now: Date },
): Promise<void> {
  const open = { ...crisisWhere, studentId, status: { not: AlertStatus.CLOSED } };
  if (target !== ReferralTarget.COUNSELING_CENTER && (!fromCrisis || !await tx.alert.findFirst({
    where: { ...open, recipientUserId: actorUserId }, select: { id: true },
  }))) return;
  const { count } = await tx.studentWellnessTrendSummary.updateMany({
    where: { studentId, signalCode: CRISIS_CODE, resolvedAt: null }, data: { resolvedAt: now },
  });
  if (count) {
    await tx.crisisContact.create({
      data: { studentId, actorUserId, outcome: CrisisContactOutcome.CASE_OPENED, createdAt: now }, select: { id: true },
    });
  }
  await tx.alert.updateMany({
    where: { ...open, recipient: { NOT: { advisorAssignments: { some: { studentId, isActive: true } } } } },
    data: { status: AlertStatus.CLOSED, acknowledgedAt: now, closedAt: now, resolutionNote: "เปิดเคสติดตามแล้ว" },
  });
}

/** แยกผลกับชื่อผู้บันทึกจากข้อความปิดเรื่อง เพราะผู้บันทึกอาจไม่ใช่ผู้รับแจ้งเตือน */
export function splitResolutionNote(note: string, recipientName: string): { text: string; by: string } {
  const [text, by] = note.split(RECORDED_BY);
  return { text, by: by || recipientName };
}

export type CrisisContactSummary = {
  outcome: CrisisContactOutcome;
  at: Date;
  by: string | null;
  /** จำนวนครั้งที่ติดต่อไม่ได้ติดกันจนถึงล่าสุด */
  unreachableCount: number;
};

/** ผลการติดต่อล่าสุดของนักศึกษาแต่ละคน และจำนวนครั้งที่ติดต่อไม่ได้นับจากรอบที่จบครั้งก่อน */
export async function loadCrisisContacts(
  db: Pick<PrismaClient, "crisisContact">, studentIds: readonly string[],
): Promise<Map<string, CrisisContactSummary>> {
  const result = new Map<string, CrisisContactSummary>();
  if (!studentIds.length) return result;
  const rows = await db.crisisContact.findMany({
    where: { studentId: { in: [...studentIds] } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { studentId: true, outcome: true, createdAt: true, actor: { select: { name: true } } },
  });
  const counting = new Set<string>();
  for (const { studentId, outcome, createdAt, actor } of rows) {
    if (!result.has(studentId)) {
      result.set(studentId, { outcome, at: createdAt, by: actor?.name ?? null, unreachableCount: 0 });
      counting.add(studentId);
    }
    if (outcome !== CrisisContactOutcome.UNREACHABLE) counting.delete(studentId);
    else if (counting.has(studentId)) result.get(studentId)!.unreachableCount += 1;
  }
  return result;
}

type AlertFields = { type: AlertType; sourceType: string | null; priority: AlertPriority; status: AlertStatus; studentId: string | null };

/** แนบจำนวนครั้ง ครั้งล่าสุด และผลการติดต่อให้แจ้งเตือนวิกฤตที่ยังไม่มีใครบันทึกผล ค้นฐานข้อมูลเฉพาะเมื่อมีรายการแบบนี้ */
export async function withOpenCrisisSignal<T extends AlertFields>(alerts: readonly T[]) {
  const isOpenCrisis = (alert: AlertFields) => alert.sourceType === crisisWhere.sourceType && alert.type === crisisWhere.type
    && alert.priority === crisisWhere.priority && alert.status !== AlertStatus.CLOSED;
  const studentIds = [...new Set(alerts.flatMap((alert) => isOpenCrisis(alert) ? alert.studentId ?? [] : []))];
  if (!studentIds.length) return [...alerts];
  const [signals, contacts] = await Promise.all([
    prisma.studentWellnessTrendSummary.findMany({
      where: { studentId: { in: studentIds }, signalCode: CRISIS_CODE, resolvedAt: null },
      select: { studentId: true, occurrenceCount: true, lastDetectedAt: true },
    }),
    loadCrisisContacts(prisma, studentIds),
  ]);
  const byStudent = new Map(signals.map(({ studentId, ...signal }) => [studentId, { ...signal, contact: contacts.get(studentId) ?? null }]));
  return alerts.map((alert) => isOpenCrisis(alert) ? { ...alert, crisisSignal: byStudent.get(alert.studentId ?? "") ?? null } : alert);
}
