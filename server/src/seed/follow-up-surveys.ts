import { Prisma, PrismaClient, SurveyInstrumentCode, SurveyQuestionType, SurveyStatus } from "@prisma/client";
import { FOLLOW_UP_INSTRUMENTS, INSTRUMENT_SCORE_BANDS } from "../lib/survey-instruments";
import { addDefaultSurveyLinks } from "../lib/survey-links";
import { publishSurveyVersion } from "../lib/survey-versioning";

type FollowUpCode = (typeof FOLLOW_UP_INSTRUMENTS)[number];
type Choice = readonly [label: string, score: number];
type Item = { prompt: string; description?: string; choices: readonly Choice[] };

const YES_NO: readonly Choice[] = [["ไม่มี", 0], ["มี", 1]];
const STRESS: readonly Choice[] = [["แทบไม่มี", 0], ["เป็นบางครั้ง", 1], ["บ่อยครั้ง", 2], ["เป็นประจำ", 3]];
const DAYS: readonly Choice[] = [["ไม่มีเลย", 0], ["เป็นบางวัน (1-7 วัน)", 1], ["เป็นบ่อย (มากกว่า 7 วัน)", 2], ["เป็นทุกวัน", 3]];
const has = (points: number): readonly Choice[] => [["ไม่มี", 0], ["มี", points]];

/** ข้อความและคะแนนตามแบบฟอร์มของกรมสุขภาพจิต คำอธิบายที่นักศึกษาเห็นต้องไม่บอกเกณฑ์คะแนน */
export const followUpSurveys: Record<FollowUpCode, { title: string; description: string; items: readonly Item[] }> = {
  ST5: {
    title: "แบบประเมินความเครียด (ST-5)",
    description: "นึกถึงช่วงสองถึงสี่สัปดาห์ที่ผ่านมา แล้วเลือกคำตอบที่ตรงกับคุณที่สุด",
    items: [
      "มีปัญหาการนอน นอนไม่หลับหรือนอนมาก", "มีสมาธิน้อยลง", "หงุดหงิด กระวนกระวาย ว้าวุ่นใจ",
      "รู้สึกเบื่อ เซ็ง", "ไม่อยากพบปะผู้คน",
    ].map((prompt) => ({ prompt, choices: STRESS })),
  },
  Q2: {
    title: "แบบคัดกรองโรคซึมเศร้า (2Q)",
    description: "นึกถึงช่วงสองสัปดาห์ที่ผ่านมา รวมวันนี้",
    items: [
      { prompt: "คุณรู้สึกหดหู่ เศร้า หรือท้อแท้สิ้นหวังหรือไม่", choices: YES_NO },
      { prompt: "คุณรู้สึกเบื่อ ทำอะไรก็ไม่เพลิดเพลินหรือไม่", choices: YES_NO },
    ],
  },
  Q9: {
    title: "แบบประเมินโรคซึมเศร้า (9Q)",
    description: "ในช่วงสองสัปดาห์ที่ผ่านมา รวมวันนี้ คุณมีอาการเหล่านี้บ่อยแค่ไหน",
    items: [
      "เบื่อ ไม่สนใจอยากทำอะไร", "ไม่สบายใจ ซึมเศร้า ท้อแท้", "หลับยาก หรือหลับ ๆ ตื่น ๆ หรือหลับมากไป",
      "เหนื่อยง่าย หรือไม่ค่อยมีแรง", "เบื่ออาหาร หรือกินมากเกินไป",
      "รู้สึกไม่ดีกับตัวเอง คิดว่าตัวเองล้มเหลว หรือทำให้ครอบครัวผิดหวัง",
      "สมาธิไม่ดีเวลาทำอะไร เช่น ดูโทรทัศน์ ฟังวิทยุ หรือทำงานที่ต้องใช้ความตั้งใจ",
      "พูดช้า ทำอะไรช้าลงจนคนอื่นสังเกตเห็นได้ หรือกระสับกระส่าย ไม่สามารถอยู่นิ่งได้เหมือนที่เคยเป็น",
      "คิดทำร้ายตนเอง หรือคิดว่าถ้าตายไปคงจะดี",
    ].map((prompt) => ({ prompt, choices: DAYS })),
  },
  Q8: {
    title: "แบบประเมิน 8 คำถาม (8Q)",
    description: "ตอบตามจริงได้เลย คำตอบช่วยให้คนที่ดูแลเข้าใจและช่วยคุณได้ตรงจุด หากต้องการคุยกับใครตอนนี้ โทร 1323 ได้ตลอด 24 ชั่วโมง",
    items: [
      { prompt: "ในช่วง 1 เดือนที่ผ่านมา คิดอยากตาย หรือคิดว่าตายไปจะดีกว่า", choices: has(1) },
      { prompt: "ในช่วง 1 เดือนที่ผ่านมา อยากทำร้ายตัวเอง หรือทำให้ตัวเองบาดเจ็บ", choices: has(2) },
      {
        prompt: "ในช่วง 1 เดือนที่ผ่านมา คิดเกี่ยวกับการฆ่าตัวตาย",
        description: "ถ้ามี ตอนนี้คุณควบคุมความอยากนั้นได้หรือไม่ หรือบอกได้ไหมว่าคงจะไม่ทำตามความคิดนั้น",
        // ข้อถามต่อของข้อ 3 (ควบคุมไม่ได้ = 8) รวมไว้ในตัวเลือก 6 + 8
        choices: [["ไม่มี", 0], ["มี แต่ควบคุมได้", 6], ["มี และควบคุมไม่ได้", 14]],
      },
      { prompt: "ในช่วง 1 เดือนที่ผ่านมา มีแผนการที่จะฆ่าตัวตาย", choices: has(8) },
      { prompt: "ในช่วง 1 เดือนที่ผ่านมา ได้เตรียมการที่จะทำร้ายตนเอง หรือเตรียมการจะฆ่าตัวตาย โดยตั้งใจว่าจะให้ตายจริง ๆ", choices: has(9) },
      { prompt: "ในช่วง 1 เดือนที่ผ่านมา ได้ทำให้ตนเองบาดเจ็บ แต่ไม่ตั้งใจที่จะทำให้เสียชีวิต", choices: has(4) },
      { prompt: "ในช่วง 1 เดือนที่ผ่านมา ได้พยายามฆ่าตัวตาย โดยคาดหวังหรือตั้งใจที่จะให้ตาย", choices: has(10) },
      { prompt: "ตลอดชีวิตที่ผ่านมา คุณเคยพยายามฆ่าตัวตาย", choices: has(4) },
    ],
  },
};

export const buildFollowUpQuestions = (code: FollowUpCode) =>
  followUpSurveys[code].items.map(({ prompt, description, choices }, index) => ({
    type: SurveyQuestionType.SINGLE_CHOICE,
    prompt,
    description: description ?? null,
    isRequired: true,
    order: index + 1,
    options: choices.map(([label, score]) => ({
      label, score, value: `${code.toLowerCase()}_${String(index + 1).padStart(2, "0")}_${score}`,
    })),
  }));

/** เพิ่ม ST-5, 2Q, 9Q และ 8Q ที่ยังไม่มี รันซ้ำได้โดยไม่แก้แบบเดิม */
export async function ensureFollowUpSurveys(prisma: PrismaClient): Promise<SurveyInstrumentCode[]> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('nucare:seed:follow-up'))::text`;
    const existing = await tx.survey.findMany({
      where: { instrumentCode: { in: [...FOLLOW_UP_INSTRUMENTS] } }, select: { instrumentCode: true },
    });
    const installed = new Set(existing.map(({ instrumentCode }) => instrumentCode));
    const missing = FOLLOW_UP_INSTRUMENTS.filter((code) => !installed.has(code));
    const addedIds: string[] = [];
    for (const code of missing) {
      const { title, description } = followUpSurveys[code];
      const survey = await tx.survey.create({
        data: {
          title, description, instrumentCode: code, status: SurveyStatus.PUBLISHED,
          questions: {
            create: buildFollowUpQuestions(code).map((question) => ({ ...question, options: question.options as Prisma.InputJsonValue })),
          },
        },
        select: { id: true },
      });
      await publishSurveyVersion(survey.id, null, { scoreBands: INSTRUMENT_SCORE_BANDS[code] }, tx);
      addedIds.push(survey.id);
    }
    await addDefaultSurveyLinks(tx, addedIds);
    return missing;
  });
}
