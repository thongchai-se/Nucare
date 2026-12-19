import { z } from "zod";
import { logger } from "../logger";
import {
  evaluateStudentChatGuardrails,
  getStudentChatGuardrailReply,
  looksLikeCodeSolution,
} from "./guardrails";
import {
  DEFAULT_KKU_CHAT_MODEL,
  DEFAULT_KKU_GEN_BASE_URL,
  resolveKkuChatModel,
  type KkuSafeChatModelId,
} from "./kku-gen-models";
import { getStudentChatPersona } from "./personas";
import { ChatProviderUnavailableError, type ChatProvider, type StudentChatReply, type StudentChatReplyInput } from "./types";
import { WELLNESS_TREND_SIGNAL_CODES, WELLNESS_TREND_SIGNAL_META } from "./wellness-signals";

const modelSignalSchema = z.enum(WELLNESS_TREND_SIGNAL_CODES).exclude(["SELF_HARM_CRISIS"]);
const modelSignalCodes = modelSignalSchema.options;
const modelReplySchema = z.strictObject({
  reply: z.string().trim().min(1).max(2000),
  wellnessSignals: z.array(modelSignalSchema).max(modelSignalCodes.length),
  professionalSupportSuggested: z.boolean(),
});

const signalGuide = modelSignalCodes
  .map((code) => code + " = " + WELLNESS_TREND_SIGNAL_META[code].labelTh)
  .join(", ");

const replyInstructions = `คุยภาษาไทยแบบรุ่นพี่แชทกับรุ่นน้อง ใช้ภาษาพูดสุภาพตามบุคลิกและคำลงท้ายของตัวละคร เมื่อผู้ใช้เล่าเรื่องชัดเจน ให้ประโยคแรกตอบรับรายละเอียดหนึ่งอย่างจากเรื่องนั้นก่อน เช่น ถ้าบอกว่าเพื่อนที่นัดกันไว้ไม่มา อาจตอบว่า “รอแล้วเขาไม่มานี่เสียความรู้สึกเหมือนกันนะ” ใช้ประโยคสั้น ๆ ตามที่เรื่องต้องการ ไม่ทวนเรื่องทั้งหมด ไม่ใช้คำปลอบสำเร็จรูปอย่าง “พี่พร้อมรับฟัง” เป็นทั้งคำตอบ ไม่ถามปิดท้ายทุกครั้ง และไม่จัดเป็นหัวข้อหรือเช็กลิสต์ถ้าเขาไม่ได้ขอ
ดูจากข้อความล่าสุดและบริบทว่าตอนนี้เขาอยากเล่า อยากได้มุมมอง อยากช่วยคิด หรือแค่อยากคุย ถ้าขอให้ฟัง ให้รับฟังโดยไม่รีบเสนอทางออก ถ้าขอให้ช่วยคิด ให้เสนอก้าวเดียวที่ตรงกับเรื่องหรือข้อจำกัดที่บอก ถ้ายังไม่ชัดและจำเป็นต้องรู้เพิ่ม ให้ถามสั้น ๆ เพียงคำถามเดียว ถ้าเปลี่ยนเรื่อง ให้ตามเรื่องใหม่โดยไม่ย้อนถามเรื่องเดิม
เป็น AI และบอกตามจริงหากถูกถาม ไม่อ้างประสบการณ์ชีวิตของตัวเอง ห้ามวินิจฉัย แนะนำยา ขอข้อมูลระบุตัวตน รับประกันความลับ หรืออ้างว่าติดต่อคนให้แล้ว หากมีอันตรายเร่งด่วนให้ชวนขอความช่วยเหลือจากคนใกล้ตัวหรือบริการฉุกเฉินทันที
ตอบกลับเป็น JSON object ที่มี reply (ข้อความถึงผู้ใช้), wellnessSignals (รายการรหัส), professionalSupportSuggested (boolean) เท่านั้น
wellnessSignals ใช้รหัสต่อไปนี้เฉพาะเมื่อข้อความล่าสุดบอกว่าผู้ใช้เองมีอาการหรือความทุกข์ชัดเจน เข้มข้น เกิดซ้ำ หรือกระทบชีวิต ใช้ข้อความก่อนหน้าเพื่อเข้าใจคำอ้างอิงเท่านั้น ถ้าเพียงถามวิธีรับมือ เล่าเรื่องของคนอื่น เล่าสมมติ ปฏิเสธอาการ หรือเป็นความรู้สึกชั่วครู่ทั่วไป ให้ใช้ []
เลือกเฉพาะหมวดที่มีหลักฐานตรง ขาดเรียนเพราะรู้สึกหมดแรงอย่างเดียวไม่พอให้ลงรหัสเครียดเรื่องเรียน และคิดถึงคนในครอบครัวอย่างเดียวไม่พอให้ลงรหัสเครียดเรื่องความสัมพันธ์ ห้ามใส่คำพูดหรือสรุปเนื้อหาในรายการรหัส
${signalGuide}
ตั้ง professionalSupportSuggested เป็น true เฉพาะเมื่อผู้ใช้ถามเองเรื่องการคุยกับผู้เชี่ยวชาญหรือต้องการให้ช่วยหาคนจริงเพื่อขอคำปรึกษา กรณีอื่นใช้ false
สำหรับบทสนทนาทั่วไป ให้คุยเรื่องที่ผู้ใช้เล่าต่อโดยไม่ชวนไปพบหมอหรือผู้เชี่ยวชาญเอง แม้เรื่องนั้นจะหนัก ถ้าเขาขอให้ช่วยเข้าหาคนจริง ค่อยแทรกคำชวนสั้น ๆ ให้เขาเลือกเอง หรือลองร่างประโยคแรกให้เมื่อเขาถามว่าจะเริ่มยังไง ใช้ภาษาที่ต่อจากเรื่องของเขา ไม่พูดถึงการ์ด ระบบ หรือขั้นตอนจอง
อย่าแต่งเบอร์โทรหรือลิงก์ ห้ามแสดง JSON หรือรหัสในข้อความ reply`;

export type KkuGenProviderOptions = {
  apiKey: string;
  baseUrl?: string;
  model?: KkuSafeChatModelId;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

type OpenAiChatCompletionResponse = {
  choices?: Array<{
    finish_reason?: string;
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
};

/** อ่าน API key จาก env — รองรับ AI_API_KEY และ aiapikey */
export function resolveKkuGenApiKey(
  env: NodeJS.ProcessEnv = process.env
): string | null {
  const key = (env.AI_API_KEY || env.aiapikey || env.AIAPIKEY || "").trim();
  return key.length > 0 ? key : null;
}

/** อ่าน base URL จาก env */
export function resolveKkuGenBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env.KKU_GEN_BASE_URL || "").trim().replace(/\/+$/, "");
  return raw || DEFAULT_KKU_GEN_BASE_URL;
}

function extractAssistantText(payload: OpenAiChatCompletionResponse): string {
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content === "string") {
    return content.trim();
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part.text === "string" ? part.text : ""))
      .join("")
      .trim();
  }
  return "";
}

/** ใช้บริบทในห้องปัจจุบัน และกันข้อความวิกฤตเดิมออกจากคำขอของผู้ให้บริการ */
function buildMessages(
  systemPrompt: string,
  { history, content, intent }: StudentChatReplyInput,
): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const priorPreference = intent === "plan"
    ? "ผู้ใช้เคยเลือกให้ช่วยคิด ให้ยึดคำขอและจังหวะของข้อความล่าสุดเป็นหลัก"
    : intent === "listen"
      ? "ผู้ใช้เคยเลือกให้รับฟัง ให้ยึดคำขอและจังหวะของข้อความล่าสุดเป็นหลัก"
      : undefined;

  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: [systemPrompt, replyInstructions, priorPreference].filter(Boolean).join("\n\n") },
  ];

  for (const item of history.slice(-8)) {
    const text = item.content.trim();
    const guard = evaluateStudentChatGuardrails(text);
    if (!text || guard.crisis || guard.blocked) continue;
    messages.push({ role: item.role, content: text });
  }

  const latest = content.trim();
  const last = messages[messages.length - 1];
  if (!(last?.role === "user" && last.content === latest)) {
    messages.push({ role: "user", content: latest });
  }

  return messages;
}

/** สร้าง ChatProvider ที่เรียก KKU Gen AI (OpenAI-compatible chat completions) */
export const createKkuGenChatProvider = (options: KkuGenProviderOptions): ChatProvider => {
  const apiKey = options.apiKey.trim();
  const baseUrl = (options.baseUrl || DEFAULT_KKU_GEN_BASE_URL).replace(/\/+$/, "");
  const model = resolveKkuChatModel(options.model);
  // Gemini 3.8 Flash ใช้โควตานี้ทั้งตอนคิดและเขียนคำตอบภาษาไทย
  const generationLimits = model === DEFAULT_KKU_CHAT_MODEL
    ? { max_tokens: 2048, reasoning_effort: "low" }
    : { max_tokens: 384 };
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs ?? 25_000;

  return {
    async reply(input: StudentChatReplyInput): Promise<StudentChatReply> {
      const persona = getStudentChatPersona(input.personaId);
      if (!persona) {
        return {
          content: "ขอโทษนะ เลือกเพื่อนคุยไม่ถูกต้อง ลองเลือกใหม่ได้ไหม",
          blockedReason: null,
          crisisSuggested: false,
        };
      }

      const guardedReply = getStudentChatGuardrailReply(input.content, persona);
      if (guardedReply) return guardedReply;
      if (!apiKey) throw new ChatProviderUnavailableError();

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetchImpl(`${baseUrl}/chat/completions`, {
          method: "POST",
          redirect: "error",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            temperature: 0.55,
            ...generationLimits,
            response_format: { type: "json_object" },
            messages: buildMessages(persona.systemPrompt, input),
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          logger.error("kku-gen.chat_rejected", { status: response.status });
          throw new ChatProviderUnavailableError();
        }

        const payload = (await response.json()) as OpenAiChatCompletionResponse;
        if (payload.choices?.[0]?.finish_reason === "length") throw new ChatProviderUnavailableError();
        const modelReply = modelReplySchema.safeParse(JSON.parse(extractAssistantText(payload)));
        if (!modelReply.success) throw new ChatProviderUnavailableError();
        const { reply: content, wellnessSignals, professionalSupportSuggested } = modelReply.data;

        if (looksLikeCodeSolution(content)) {
          return {
            content: persona.homeworkRefusal,
            blockedReason: "homework",
            crisisSuggested: false,
          };
        }

        return {
          content,
          blockedReason: null,
          crisisSuggested: false,
          professionalSupportSuggested,
          wellnessSignals,
        };
      } catch (error) {
        if (error instanceof ChatProviderUnavailableError) throw error;
        logger.error("kku-gen.chat_request_failed");
        throw new ChatProviderUnavailableError();
      } finally {
        clearTimeout(timer);
      }
    },
  };
};
