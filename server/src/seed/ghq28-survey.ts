import { Prisma, PrismaClient, SurveyInstrumentCode, SurveyQuestionType, SurveyStatus } from "@prisma/client";
import { applyFileBackedEnvironmentVariables } from "../lib/env";
import { addDefaultSurveyLinks } from "../lib/survey-links";

export const GHQ28_SURVEY_TITLE = "แบบทดสอบสุขภาพทั่วไป Thai GHQ-28";
/** นักศึกษาเห็นข้อความนี้ก่อนเริ่มทำ จึงต้องไม่มีวิธีคิดคะแนนหรือเกณฑ์แปลผล */
export const GHQ28_SURVEY_DESCRIPTION =
  "นึกถึงช่วงสองถึงสามสัปดาห์ที่ผ่านมา แล้วเลือกคำตอบที่ตรงกับคุณที่สุด ไม่มีคำตอบถูกหรือผิด";

type Ghq28Question = {
  type: SurveyQuestionType;
  prompt: string;
  description: string | null;
  isRequired: boolean;
  order: number;
  retainAnswer?: boolean;
  options?: Array<{
    label: string;
    score: number;
    value: string;
  }>;
  minValue: number | null;
  maxValue: number | null;
};

const createGhq28ChoiceQuestion = (
  order: number,
  prompt: string,
  labels: [string, string, string, string]
): Ghq28Question => ({
  type: SurveyQuestionType.SINGLE_CHOICE,
  prompt,
  description: null,
  isRequired: true,
  order,
  options: labels.map((label, index) => ({
    label,
    score: index,
    value: `ghq28_q${String(order).padStart(2, "0")}_${index + 1}`,
  })),
  minValue: null,
  maxValue: null,
});

export const ghq28Questions: Ghq28Question[] = [
  createGhq28ChoiceQuestion(1, "รู้สึกสบายและมีสุขภาพดี", [
    "ดีกว่าปกติ",
    "เหมือนปกติ",
    "แย่กว่าปกติ",
    "แย่กว่าปกติมาก",
  ]),
  createGhq28ChoiceQuestion(2, "รู้สึกต้องการยาบำรุงให้มีกำลังวังชา", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติมาก",
  ]),
  createGhq28ChoiceQuestion(3, "รู้สึกทรุดโทรมและสุขภาพไม่ดี", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(4, "รู้สึกไม่สบาย", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(5, "เจ็บหรือปวดบริเวณศีรษะ", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(6, "รู้สึกตึงหรือคล้ายมีแรงกดที่ศีรษะ", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(7, "มีอาการวูบร้อนหรือหนาว", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(8, "นอนไม่หลับเพราะกังวลใจ", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(9, "ไม่สามารถนอนหลับสนิทหลังจากหลับแล้ว", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(10, "รู้สึกตึงเครียดอยู่ตลอดเวลา", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(11, "รู้สึกหงุดหงิด อารมณ์ไม่ดี", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(12, "รู้สึกกลัวหรือตกใจโดยไม่มีเหตุผลสมควร", [
    "ไม่เคย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(13, "รู้สึกเรื่องต่าง ๆ ทับถมจนรับไม่ไหว", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(14, "รู้สึกกังวล กระวนกระวาย และเครียดอยู่ตลอดเวลา", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(15, "หาอะไรทำให้ตัวเองไม่มีเวลาว่างได้", [
    "มากกว่าปกติ",
    "เหมือนเดิม",
    "ค่อนข้างน้อยกว่าปกติ",
    "น้อยกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(16, "ทำอะไรช้ากว่าปกติ", [
    "เร็วกว่าปกติ",
    "เหมือนปกติ",
    "ช้ากว่าปกติ",
    "ช้ากว่าปกติมาก",
  ]),
  createGhq28ChoiceQuestion(17, "รู้สึกโดยทั่วไปแล้วทำอะไร ๆ ได้ดี", [
    "ดีกว่าปกติ",
    "เหมือนปกติ",
    "ดีน้อยกว่าปกติ",
    "ดีน้อยกว่าปกติมาก",
  ]),
  createGhq28ChoiceQuestion(18, "พอใจกับการทำงานที่ลุล่วงไป", [
    "มากกว่าปกติ",
    "พอ ๆ กับตามปกติ",
    "น้อยกว่าปกติ",
    "น้อยกว่าปกติมาก",
  ]),
  createGhq28ChoiceQuestion(19, "รู้สึกว่าทำตัวให้เป็นประโยชน์ในเรื่องต่าง ๆ", [
    "มากกว่าปกติ",
    "เหมือนปกติ",
    "น้อยกว่าปกติ",
    "น้อยกว่าปกติมาก",
  ]),
  createGhq28ChoiceQuestion(20, "รู้สึกสามารถตัดสินใจเรื่องต่าง ๆ ได้", [
    "มากกว่าปกติ",
    "เหมือนปกติ",
    "น้อยกว่าปกติ",
    "น้อยกว่าปกติมาก",
  ]),
  createGhq28ChoiceQuestion(21, "สามารถมีความสุขกับกิจกรรมในชีวิตประจำวันได้", [
    "มากกว่าปกติ",
    "เหมือนปกติ",
    "น้อยกว่าปกติ",
    "น้อยกว่าปกติมาก",
  ]),
  createGhq28ChoiceQuestion(22, "คิดว่าตัวเองเป็นคนไร้ค่า", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติ",
  ]),
  createGhq28ChoiceQuestion(23, "รู้สึกชีวิตนี้หมดหวังโดยสิ้นเชิง", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติมาก",
  ]),
  createGhq28ChoiceQuestion(24, "รู้สึกไม่คุ้มค่าที่จะมีชีวิตอยู่ต่อไป", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติมาก",
  ]),
  createGhq28ChoiceQuestion(25, "คิดว่ามีความเป็นไปได้ที่อยากจบชีวิตตัวเอง", [
    "ไม่อย่างแน่นอน",
    "ไม่คิดว่าเป็นอย่างนั้น",
    "มีอยู่บ้างเหมือนกัน",
    "มีแน่ ๆ",
  ]),
  createGhq28ChoiceQuestion(26, "รู้สึกว่าบางครั้งทำอะไรไม่ได้เลยเพราะประสาทตึงเครียดมาก", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติมาก",
  ]),
  createGhq28ChoiceQuestion(27, "พบว่าตัวเองรู้สึกอยากตายไปให้พ้น ๆ", [
    "ไม่เลย",
    "ไม่มากกว่าปกติ",
    "ค่อนข้างมากกว่าปกติ",
    "มากกว่าปกติมาก",
  ]),
  createGhq28ChoiceQuestion(28, "พบว่ามีความรู้สึกที่อยากจะทำลายชีวิตตัวเองเข้ามาอยู่ในความคิดเสมอ", [
    "ไม่อย่างแน่นอน",
    "ไม่คิดว่าเป็นอย่างนั้น",
    "มีอยู่เหมือนกัน",
    "มีแน่ ๆ",
  ]),
  {
    type: SurveyQuestionType.TEXTAREA,
    prompt: "นักศึกษาต้องการรับความช่วยเหลือ / ให้คำปรึกษาจากอาจารย์ท่านใดหรือไม่ เรื่องใดโปรดระบุ",
    description: null,
    isRequired: false,
    order: 29,
    minValue: null,
    maxValue: null,
    // ต้องบันทึกไว้ ไม่เช่นนั้นไม่มีใครเห็นคำขอความช่วยเหลือ
    retainAnswer: true,
  },
];

/**
 * เพิ่มแบบประเมิน GHQ-28 เมื่อยังไม่มีในระบบ รันซ้ำได้โดยไม่แก้แบบเดิมหรือสร้างซ้ำ
 * แบบที่เพิ่มยังไม่ถึงนักศึกษาจนกว่าเจ้าหน้าที่จะเปิดรอบ
 */
export async function ensureGhq28Survey(prisma: PrismaClient): Promise<{ id: string; created: boolean }> {
  return prisma.$transaction(async (tx) => {
    // กันสองคำสั่งที่รันพร้อมกันสร้างแบบซ้ำ
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('nucare:seed:ghq28'))::text`;
    const existing = await tx.survey.findFirst({
      where: { OR: [{ instrumentCode: SurveyInstrumentCode.GHQ28 }, { title: { contains: "GHQ-28" } }, { title: { contains: "แบบทดสอบสุขภาพทั่วไป" } }] },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (existing) return { id: existing.id, created: false };
    const survey = await tx.survey.create({
      data: {
        title: GHQ28_SURVEY_TITLE,
        description: GHQ28_SURVEY_DESCRIPTION,
        instrumentCode: SurveyInstrumentCode.GHQ28,
        status: SurveyStatus.PUBLISHED,
        isActive: true,
        questions: {
          create: ghq28Questions.map(({ options, ...question }) => ({
            ...question, ...(options ? { options: options as Prisma.InputJsonValue } : {}),
          })),
        },
      },
      select: { id: true },
    });
    await addDefaultSurveyLinks(tx, [survey.id]);
    return { id: survey.id, created: true };
  });
}

/** เรียกจากคำสั่ง npm ใน Docker image และเครื่องพัฒนา */
export async function runGhq28Seed() {
  applyFileBackedEnvironmentVariables(process.env);
  if (!process.env.DATABASE_URL?.trim()) throw new Error("DATABASE_URL (หรือ DATABASE_URL_FILE) must be set for GHQ-28 seed");
  const prisma = new PrismaClient();
  try {
    return await ensureGhq28Survey(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

const entry = process.argv[1]?.replace(/\\/g, "/");
if (entry?.endsWith("/seed/ghq28-survey.js") || entry?.endsWith("/seed/ghq28-survey.ts")) {
  runGhq28Seed()
    .then(({ created }) => console.log(created ? "[seed] เพิ่มแบบประเมิน GHQ-28 แล้ว" : "[seed] มีแบบประเมิน GHQ-28 อยู่แล้ว ไม่ได้เปลี่ยนแปลง"))
    .catch((error) => {
      console.error("[seed] Failed to add GHQ-28", error);
      process.exitCode = 1;
    });
}
