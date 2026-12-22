import { z } from "zod";

export const evaluationRoleSchema = z.enum(["STUDENT", "ADVISOR", "STUDENT_DEVELOPMENT", "MENTAL_HEALTH", "EXECUTIVE", "ADMIN"]);
export const evaluationPortalSchema = z.object({ role: evaluationRoleSchema }).strict();
export const evaluationIdSchema = z.object({ id: z.string().regex(/^[a-z0-9]{1,40}$/i) }).strict();
const revision = z.number().int().min(0).max(2_147_483_646);
export const evaluationPageSchema = z.object({
  page: z.string().regex(/^[1-9][0-9]{0,5}$/).optional().transform((value) => Number(value ?? 1)),
}).strict();

export const evaluationDraftSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(700),
  questions: z.array(z.string().trim().min(1).max(240)).min(1).max(20),
  audienceRoles: z.array(evaluationRoleSchema).min(1).max(evaluationRoleSchema.options.length)
    .refine((roles) => new Set(roles).size === roles.length),
  collectComment: z.boolean(),
}).strict();

export const updateEvaluationSchema = evaluationDraftSchema.extend({ revision });
const timestamp = z.string().datetime({ offset: true }).transform((value) => new Date(value));
export const changeEvaluationStatusSchema = z.union([
  z.object({ action: z.literal("publish"), revision, opensAt: timestamp.optional(), closesAt: timestamp.optional() }).strict(),
  z.object({ action: z.enum(["openNow", "cancelSchedule", "close"]), revision }).strict(),
]);

export const evaluationResponseSchema = z.object({
  scores: z.array(z.number().int().min(0).max(5)).min(1).max(20),
  comment: z.string().trim().max(1000).optional(),
}).strict();

export type EvaluationDraft = z.infer<typeof evaluationDraftSchema>;
export type EvaluationResponse = z.infer<typeof evaluationResponseSchema>;
export type EvaluationStatusChange = z.infer<typeof changeEvaluationStatusSchema>;
