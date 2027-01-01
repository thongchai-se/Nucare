import { CarePlanOwner, ReferralStatus, type Prisma, type ReferralTarget } from "@prisma/client";
import { z } from "zod";
import { bangkokMidnight, dateOnlySchema } from "./academic-calendar";
import { bangkokCareDate } from "./care-report-period";

const MAX_STEPS = 20;
const stepFields = {
  title: z.string().trim().min(1).max(300),
  owner: z.enum(CarePlanOwner),
  dueAt: dateOnlySchema.nullable(),
};

/** แผนทั้งชุดที่ผู้ดูแลบันทึก ขั้นเดิมส่งรหัสมาด้วยเพื่อคงผลที่บันทึกไว้ */
export const carePlanSchema = z.strictObject({
  goal: z.string().trim().min(1).max(1000),
  steps: z.array(z.strictObject({ id: z.string().min(1).max(64).optional(), ...stepFields })).min(1).max(MAX_STEPS),
}).refine(({ steps }) => {
  const ids = steps.flatMap(({ id }) => id ?? []);
  return new Set(ids).size === ids.length;
}, "ขั้นตอนซ้ำกัน");
export type CarePlanInput = z.infer<typeof carePlanSchema>;

export const carePlanStepUpdateSchema = z.discriminatedUnion("done", [
  z.strictObject({ done: z.literal(true), result: z.string().trim().max(1000).optional() }),
  z.strictObject({ done: z.literal(false) }),
]);
export type CarePlanStepUpdate = z.infer<typeof carePlanStepUpdateSchema>;

export type CarePlanScope = { referralId: string; target: ReferralTarget; actorUserId: string };

const stepSelect = { id: true, title: true, owner: true, dueAt: true, doneAt: true, result: true } as const;
const stepOrder = { position: "asc" } as const;

/** อ่านแผนได้เฉพาะผู้ดูแลเคสปัจจุบัน รวมเคสที่ปิดแล้ว คืน null เมื่อไม่มีสิทธิ์ */
export async function readCarePlan(db: Pick<Prisma.TransactionClient, "caseReferral">, scope: CarePlanScope) {
  const row = await db.caseReferral.findFirst({
    where: { id: scope.referralId, target: scope.target, acceptedByUserId: scope.actorUserId },
    select: { carePlanGoal: true, carePlanSteps: { orderBy: stepOrder, select: stepSelect } },
  });
  return row && { goal: row.carePlanGoal, steps: row.carePlanSteps };
}

/** ล็อกเคสและยืนยันว่ายังเปิดอยู่และเป็นของผู้ใช้คนนี้ */
async function lockOwnCase(tx: Prisma.TransactionClient, scope: CarePlanScope): Promise<boolean> {
  await tx.$queryRaw`SELECT id FROM "CaseReferral" WHERE id = ${scope.referralId} FOR UPDATE`;
  return Boolean(await tx.caseReferral.findFirst({
    where: { id: scope.referralId, target: scope.target, status: ReferralStatus.ACCEPTED, acceptedByUserId: scope.actorUserId },
    select: { id: true },
  }));
}

const dateOf = (value: Date | null) => value && bangkokCareDate(value);

/** บันทึกแผนทั้งชุดในครั้งเดียว ขั้นที่เสร็จแล้วเป็นประวัติ จึงแก้หรือลบไม่ได้ */
export async function saveCarePlan(tx: Prisma.TransactionClient, scope: CarePlanScope, input: CarePlanInput, now = new Date()) {
  if (!await lockOwnCase(tx, scope)) return { kind: "denied" } as const;
  const existing = new Map((await tx.carePlanStep.findMany({ where: { referralId: scope.referralId }, select: stepSelect })).map((step) => [step.id, step]));
  const today = bangkokCareDate(now);
  const kept = new Set<string>();
  for (const step of input.steps) {
    const before = step.id ? existing.get(step.id) : undefined;
    if (step.id && !before) return { kind: "stale" } as const;
    if (before) kept.add(before.id);
    if (before?.doneAt && (before.title !== step.title || before.owner !== step.owner || dateOf(before.dueAt) !== step.dueAt)) return { kind: "stale" } as const;
    if (step.dueAt && step.dueAt < today && dateOf(before?.dueAt ?? null) !== step.dueAt) return { kind: "pastDue" } as const;
  }
  const removed = [...existing.values()].filter(({ id }) => !kept.has(id));
  if (removed.some(({ doneAt }) => doneAt)) return { kind: "stale" } as const;

  await tx.caseReferral.update({ where: { id: scope.referralId }, data: { carePlanGoal: input.goal } });
  if (removed.length) await tx.carePlanStep.deleteMany({ where: { id: { in: removed.map(({ id }) => id) } } });
  for (const [position, { id, title, owner, dueAt }] of input.steps.entries()) {
    const data = { position, title, owner, dueAt: dueAt ? bangkokMidnight(dueAt) : null };
    if (id) await tx.carePlanStep.update({ where: { id }, data });
    else await tx.carePlanStep.create({ data: { ...data, referralId: scope.referralId } });
  }
  return { kind: "saved", stepCount: input.steps.length } as const;
}

/**
 * ผู้ดูแลทำเครื่องหมายเสร็จได้เฉพาะขั้นของตน ขั้นของนักศึกษาต้องให้นักศึกษากดเอง
 * ส่วนการเปิดขั้นกลับทำได้ทุกขั้น เพื่อขอให้ทำอีกครั้ง
 */
export async function setCarePlanStepDone(
  tx: Prisma.TransactionClient, scope: CarePlanScope, stepId: string, input: CarePlanStepUpdate, now = new Date(),
): Promise<boolean> {
  if (!await lockOwnCase(tx, scope)) return false;
  const { count } = await tx.carePlanStep.updateMany({
    where: {
      id: stepId, referralId: scope.referralId,
      ...(input.done ? { owner: CarePlanOwner.CARER, doneAt: null } : { doneAt: { not: null } }),
    },
    data: input.done ? { doneAt: now, result: input.result || null } : { doneAt: null, result: null },
  });
  return count === 1;
}

/** นักศึกษาบอกว่าทำขั้นของตนแล้ว เฉพาะเคสที่ยังเปิดอยู่ คืนรหัสเคส หรือ null เมื่อไม่ใช่ขั้นของตนหรือเปลี่ยนไปแล้ว */
export async function completeStudentCarePlanStep(
  tx: Prisma.TransactionClient, studentId: string, stepId: string, now = new Date(),
): Promise<string | null> {
  const step = await tx.carePlanStep.findFirst({
    where: { id: stepId, owner: CarePlanOwner.STUDENT, doneAt: null, referral: { studentId, status: ReferralStatus.ACCEPTED } },
    select: { referralId: true },
  });
  if (!step) return null;
  const { count } = await tx.carePlanStep.updateMany({ where: { id: stepId, owner: CarePlanOwner.STUDENT, doneAt: null }, data: { doneAt: now } });
  return count ? step.referralId : null;
}

/** ขั้นตอนที่ผู้ดูแลมอบให้นักศึกษา ไม่รวมเป้าหมาย ผลที่บันทึก และงานของผู้ดูแล */
export async function listStudentCarePlanSteps(db: Pick<Prisma.TransactionClient, "carePlanStep">, studentId: string) {
  const rows = await db.carePlanStep.findMany({
    where: { owner: CarePlanOwner.STUDENT, referral: { studentId, status: ReferralStatus.ACCEPTED } },
    orderBy: [{ referralId: "asc" }, stepOrder],
    select: { id: true, title: true, dueAt: true, doneAt: true, referral: { select: { acceptedBy: { select: { name: true } } } } },
  });
  return rows.map(({ referral, ...step }) => ({ ...step, carerName: referral.acceptedBy?.name ?? null }));
}
