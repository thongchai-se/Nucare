import { z } from "zod";
import { localDateInputValue } from "./schedule-datetime";

export type CarePlanOwner = "CARER" | "STUDENT";
export type CarePlanStep = { id: string; title: string; owner: CarePlanOwner; dueAt: string | null; doneAt: string | null; result: string | null };
export type CarePlan = { goal: string | null; steps: CarePlanStep[] };
/** ขั้นตอนที่นักศึกษาเห็น ไม่มีเป้าหมายหรือผลที่ผู้ดูแลบันทึก */
export type StudentCarePlanStep = { id: string; title: string; dueAt: string | null; doneAt: string | null; carerName: string | null };
export type PlanDraftStep = { key: string; id?: string; title: string; owner: CarePlanOwner; dueAt: string; done: boolean };

/** แผนเปิดได้เฉพาะผู้ดูแลเคสนั้น ขั้นตอนของผู้ดูแลจึงเป็นของคุณเสมอ */
export const CARE_PLAN_OWNER_LABEL: Record<CarePlanOwner, string> = { CARER: "คุณ", STUDENT: "นักศึกษา" };

const dateInput = (value: string | null) => value ? localDateInputValue(new Date(value)) : "";

export const isStepLate = ({ dueAt, doneAt }: Pick<CarePlanStep, "dueAt" | "doneAt">, today = localDateInputValue()): boolean =>
  !doneAt && Boolean(dueAt) && dateInput(dueAt) < today;

export const planProgress = (steps: readonly Pick<CarePlanStep, "doneAt">[]): string =>
  `เสร็จแล้ว ${steps.filter(({ doneAt }) => doneAt).length} จาก ${steps.length} ขั้นตอน`;

/** แผนเดิมเป็นแบบร่างสำหรับแก้ไข แผนใหม่เริ่มที่หนึ่งขั้นตอนว่าง */
export function toPlanDraft({ steps }: CarePlan): PlanDraftStep[] {
  return steps.length
    ? steps.map(({ id, title, owner, dueAt, doneAt }) => ({ key: id, id, title, owner, dueAt: dateInput(dueAt), done: Boolean(doneAt) }))
    : [{ key: "new-0", title: "", owner: "CARER", dueAt: "", done: false }];
}

const payloadSchema = z.object({
  goal: z.string().trim().min(1, "กรุณาระบุเป้าหมายการดูแล"),
  steps: z.array(z.object({
    id: z.string().optional(), title: z.string().trim().min(1), owner: z.enum(["CARER", "STUDENT"]), dueAt: z.string().nullable(),
  })).min(1, "กรุณาเพิ่มอย่างน้อยหนึ่งขั้นตอน"),
});

/** ตรวจแบบร่างก่อนส่ง ข้ามขั้นใหม่ที่ยังไม่ได้พิมพ์ คืนข้อความเมื่อยังไม่ครบ */
export function toPlanPayload(goal: string, draft: readonly PlanDraftStep[], plan: CarePlan, today: string): z.infer<typeof payloadSchema> | string {
  const steps = draft.filter(({ id, title }) => id || title.trim());
  if (steps.some(({ title }) => !title.trim())) return "เขียนสิ่งที่ต้องทำให้ครบ หรือลบขั้นตอนที่ไม่ใช้";
  const before = new Map(plan.steps.map((step) => [step.id, dateInput(step.dueAt)]));
  if (steps.some(({ id, dueAt }) => dueAt && dueAt < today && before.get(id ?? "") !== dueAt)) return "กำหนดเสร็จต้องไม่ก่อนวันนี้";
  const parsed = payloadSchema.safeParse({ goal, steps: steps.map(({ id, title, owner, dueAt }) => ({ id, title, owner, dueAt: dueAt || null })) });
  return parsed.success ? parsed.data : parsed.error.issues[0]!.message;
}
