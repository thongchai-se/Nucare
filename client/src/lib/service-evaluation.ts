import { z } from "zod";
import { roleHomePathMap } from "./roles";

export const evaluationScoreLabels = ["น้อยมาก", "น้อย", "ค่อนข้างน้อย", "ปานกลาง", "มาก", "มากที่สุด"] as const;
export const evaluationRoles = ["STUDENT", "ADVISOR", "STUDENT_DEVELOPMENT", "MENTAL_HEALTH", "EXECUTIVE", "ADMIN"] as const;
export type EvaluationRole = (typeof evaluationRoles)[number];

/** ใช้พอร์ทัลปัจจุบันเป็นบทบาทผู้ตอบ โดยกรองชื่อเส้นทางที่มีคำนำหน้าคล้ายกัน */
export function getEvaluationPortalRole(pathname: string | null): EvaluationRole | undefined {
  return evaluationRoles.find((role) => pathname === roleHomePathMap[role] || pathname?.startsWith(`${roleHomePathMap[role]}/`));
}

/** ไม่ถามความพึงพอใจทับหน้าที่นักศึกษากำลังคุย ขอคำปรึกษา หรือทำแบบประเมิน รอถามที่หน้าหลัก */
export function canPromptEvaluation(pathname: string | null): boolean {
  return !pathname?.startsWith(`${roleHomePathMap.STUDENT}/`);
}

export const evaluationDraftSchema = z.object({
  title: z.string().trim().min(1, "กรุณาระบุชื่อแบบประเมิน").max(120),
  description: z.string().trim().max(700),
  questions: z.array(z.string().trim().min(1, "กรุณากรอกคำถามให้ครบทุกข้อ").max(240)).min(1).max(20),
  audienceRoles: z.array(z.enum(evaluationRoles)).min(1, "กรุณาเลือกบทบาทผู้ตอบอย่างน้อยหนึ่งบทบาท").max(evaluationRoles.length)
    .refine((roles) => new Set(roles).size === roles.length),
  collectComment: z.boolean(),
}).strict();

export const evaluationResponseSchema = z.object({
  scores: z.array(z.number().int().min(0).max(5)).min(1).max(20),
  comment: z.string().trim().max(1000).optional(),
}).strict();

export type EvaluationDraft = z.infer<typeof evaluationDraftSchema>;
export type PendingEvaluation = Omit<EvaluationDraft, "audienceRoles"> & { id: string };
export type EvaluationStatus = "DRAFT" | "SCHEDULED" | "OPEN" | "CLOSED";
export type EvaluationListItem = EvaluationDraft & {
  id: string;
  status: EvaluationStatus;
  revision: number;
  opensAt: string | null;
  closesAt: string | null;
  closedAt: string | null;
  responseCount: number;
};

export type EvaluationPage<T> = { items: T[]; total: number; page: number; pageSize: number };

export type EvaluationReport = {
  evaluation: Omit<EvaluationListItem, "questions" | "revision" | "responseCount">;
  responseCount: number;
  average: number | null;
  questions: Array<{ question: string; count: number; average: number | null; distribution: number[] }>;
  comments: EvaluationPage<{ id: string; comment: string }>;
};

export const evaluationScheduleSchema = z.object({
  opensAt: z.string().datetime({ offset: true }).optional(),
  closesAt: z.string().datetime({ offset: true }).optional(),
}).refine(({ opensAt, closesAt }) => !opensAt || !closesAt || Date.parse(opensAt) < Date.parse(closesAt), {
  message: "เวลาปิดรับต้องอยู่หลังเวลาเปิดรับ",
});

/** ตีความวันเวลาที่กรอกในฟอร์มเป็นเวลาไทยเสมอ ไม่อิงเขตเวลาของเครื่อง */
export function evaluationThaiTimestamp(input: string): string | undefined {
  return input ? `${input}:00+07:00` : undefined;
}
