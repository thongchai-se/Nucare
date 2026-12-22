import { Prisma } from "@prisma/client";
import { z } from "zod";
import { stripOptionScores } from "./survey-student-serialize";

const reviewSnapshotSchema = z.object({
  prompt: z.string(),
  order: z.number().int(),
  labels: z.array(z.string()).optional(),
});
const answerValueSchema = z.union([z.string(), z.number(), z.array(z.string())]);

export const CARE_TEAM_ANSWER_AUDIENCE = "CARE_TEAM";
export const EXECUTIVE_ANSWER_AUDIENCE = "EXECUTIVE_ADMIN";
export const adminRetainedAnswerWhere = { reviewSnapshot: { not: Prisma.DbNull } } satisfies Prisma.SurveyAnswerWhereInput;
export const executiveRetainedAnswerWhere = {
  reviewSnapshot: { path: ["audience"], equals: EXECUTIVE_ANSWER_AUDIENCE },
} satisfies Prisma.SurveyAnswerWhereInput;
export const retainedAnswerSelect = { questionId: true, value: true, reviewSnapshot: true } as const;

type RetainableQuestion = {
  id: string;
  prompt: string;
  order: number;
  retainAnswer: boolean;
  options: Prisma.JsonValue | null;
};

/** เก็บเฉพาะคำตอบที่ผู้ดูแลเปิดไว้และแบบฟอร์มที่นิสิตเห็นแจ้งว่าจะเก็บ */
export function buildRetainedSurveyAnswer(
  question: RetainableQuestion,
  value: Prisma.InputJsonValue,
  shownAsRetained: boolean,
  audience?: typeof CARE_TEAM_ANSWER_AUDIENCE | typeof EXECUTIVE_ANSWER_AUDIENCE,
) {
  if (!question.retainAnswer || !shownAsRetained) return null;

  const options = stripOptionScores(question.options);
  const labelsByValue = new Map(options.map((option) => [option.value, option.label]));
  const selected = Array.isArray(value) ? value : [value];
  const labels = options.length ? selected.map((item) => labelsByValue.get(String(item)) ?? String(item)) : undefined;
  return {
    questionId: question.id,
    value,
    reviewSnapshot: {
      prompt: question.prompt,
      order: question.order,
      ...(labels ? { labels } : {}),
      ...(audience ? { audience } : {}),
    },
  };
}

/** ส่งเฉพาะคำตอบที่มีข้อมูลกำกับ ณ เวลาที่เก็บ และใช้ป้ายตัวเลือกเดิมสำหรับแสดงผล */
export function serializeRetainedSurveyAnswers(answers: readonly { questionId: string; value: unknown; reviewSnapshot: unknown }[]) {
  return answers.flatMap((answer) => {
    const snapshot = reviewSnapshotSchema.safeParse(answer.reviewSnapshot);
    const value = answerValueSchema.safeParse(answer.value);
    if (!snapshot.success || !value.success) return [];
    const { labels, ...question } = snapshot.data;
    return [{ questionId: answer.questionId, ...question, value: labels ?? value.data }];
  }).sort((first, second) => first.order - second.order);
}

/** โหลดและจัดกลุ่มคำตอบที่เปิดดูได้ในขอบเขตของไฟล์ โดยอ่านจากฐานข้อมูลครั้งเดียว */
export async function listRetainedSurveyAnswers(
  db: Pick<Prisma.TransactionClient, "surveyAnswer">,
  responseScope: Prisma.SurveyResponseWhereInput,
  audience: "admin" | "executive",
) {
  const rows = await db.surveyAnswer.findMany({
    where: {
      response: responseScope,
      ...(audience === "executive" ? executiveRetainedAnswerWhere : adminRetainedAnswerWhere),
    },
    select: { responseId: true, ...retainedAnswerSelect },
    orderBy: [{ responseId: "asc" }, { questionId: "asc" }],
  });
  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const group = grouped.get(row.responseId);
    if (group) group.push(row);
    else grouped.set(row.responseId, [row]);
  }
  return [...grouped].flatMap(([responseId, answers]) =>
    serializeRetainedSurveyAnswers(answers).map((answer) => ({ responseId, ...answer })),
  );
}
