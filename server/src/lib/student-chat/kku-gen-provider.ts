import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { logger } from "../logger";
import { runtimeEnv } from "../runtime-settings";
import { buildSystemPrompt, modelSignalCodes } from "./conversation-prompt";
import { crisisFallbackReply, looksLikeCodeSolution, readStudentChatHints } from "./guardrails";
import {
  DEFAULT_KKU_CHAT_MODEL,
  DEFAULT_KKU_GEN_BASE_URL,
  resolveKkuChatModel,
  type KkuSafeChatModelId,
} from "./kku-gen-models";
import { getStudentChatPersona } from "./personas";
import { ChatProviderUnavailableError, type ChatProvider, type StudentChatReply, type StudentChatReplyInput } from "./types";

/** ช่องประกอบที่ผิดรูปแบบถูกตัดทิ้ง เพื่อไม่ให้คำตอบที่ใช้ได้หายไปทั้งข้อความ */
const modelReplySchema = z.object({
  reply: z.string().trim().min(1).max(2000),
  wellnessSignals: z.array(z.unknown()).catch([]).transform((codes) => modelSignalCodes.filter((code) => codes.includes(code))),
  professionalSupportSuggested: z.boolean().catch(false),
  selfHarmRisk: z.boolean().catch(false),
});
type ModelReply = z.infer<typeof modelReplySchema>;

const MAX_ATTEMPTS = 2;
/** เบอร์โทรอื่นนอกจาก 1323 และ 1669 ในคำตอบเรื่องวิกฤตถือว่า AI แต่งขึ้น */
const UNVERIFIED_HOTLINE = /(?<!\d)(?:0\d{1,2}[\s-]?\d{3}[\s-]?\d{3,4}|1(?!323(?!\d)|669(?!\d))\d{3})(?!\d)/;

export type KkuGenProviderOptions = {
  apiKey: string;
  baseUrl?: string;
  model?: KkuSafeChatModelId;
  fetchImpl?: typeof fetch;
  /** เวลารวมทุกครั้งที่ลอง ต้องน้อยกว่าเวลาที่หน้าเว็บรอ */
  timeoutMs?: number;
  retryDelayMs?: number;
};

type OpenAiChatCompletionResponse = {
  choices?: Array<{
    finish_reason?: string;
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
};

/** อ่าน API key จากหน้าตั้งค่าก่อน แล้วจึงใช้ค่าของเซิร์ฟเวอร์ — รองรับ AI_API_KEY และ aiapikey */
export function resolveKkuGenApiKey(
  env: NodeJS.ProcessEnv = runtimeEnv()
): string | null {
  const key = (env.AI_API_KEY || env.aiapikey || env.AIAPIKEY || "").trim();
  return key.length > 0 ? key : null;
}

/** อ่าน base URL จากหน้าตั้งค่าหรือเซิร์ฟเวอร์ */
export function resolveKkuGenBaseUrl(env: NodeJS.ProcessEnv = runtimeEnv()): string {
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

export type KkuGenCheck = "ok" | "unauthorized" | "rejected" | "limited" | "unreachable";

/** ส่งคำทักทายสั้น ๆ เพื่อตรวจที่อยู่ key และโมเดล ไม่มีข้อมูลนักศึกษา */
export async function checkKkuGen({ apiKey, baseUrl, model }: { apiKey: string; baseUrl: string; model: KkuSafeChatModelId }): Promise<KkuGenCheck> {
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      redirect: "error",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, max_tokens: 256, messages: [{ role: "user", content: "สวัสดี" }] }),
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 401 || response.status === 403) return "unauthorized";
    if (response.status === 429) return "limited";
    if (!response.ok) return response.status >= 500 ? "unreachable" : "rejected";
    const payload = (await response.json()) as OpenAiChatCompletionResponse;
    return Array.isArray(payload?.choices) ? "ok" : "rejected";
  } catch (error) {
    return error instanceof SyntaxError ? "rejected" : "unreachable";
  }
}

type RequestMessage = { role: "system" | "user" | "assistant"; content: string };

/** ส่งบทสนทนาในห้องทั้งหมดที่หน้าเว็บให้มา เพื่อให้ AI จำเรื่องที่เล่าไว้ได้ */
function buildMessages(systemPrompt: string, { history, content }: StudentChatReplyInput): RequestMessage[] {
  const latest = content.trim();
  const last = history.at(-1);
  const earlier = last?.role === "user" && last.content.trim() === latest ? history.slice(0, -1) : history;
  return [
    { role: "system", content: systemPrompt },
    ...earlier.map(({ role, content: text }) => ({ role, content: text.trim() })).filter((message) => message.content),
    { role: "user", content: latest },
  ];
}

/** สร้าง ChatProvider ที่เรียก KKU Gen AI (OpenAI-compatible chat completions) */
export const createKkuGenChatProvider = (options: KkuGenProviderOptions): ChatProvider => {
  const apiKey = options.apiKey.trim();
  const baseUrl = (options.baseUrl || DEFAULT_KKU_GEN_BASE_URL).replace(/\/+$/, "");
  const model = resolveKkuChatModel(options.model);
  // Gemini 3.8 Flash ใช้โควตานี้ทั้งตอนคิดและเขียนคำตอบภาษาไทย
  const isDefaultModel = model === DEFAULT_KKU_CHAT_MODEL;
  const maxTokens = isDefaultModel ? 2048 : 1024;
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs ?? 25_000;

  /** เรียกโมเดลหนึ่งครั้ง คืน null เมื่อคำตอบใช้ไม่ได้แต่ยังลองใหม่ได้ */
  const requestReply = async (messages: RequestMessage[], attempt: number, limitMs: number): Promise<ModelReply | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limitMs);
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
          temperature: 0.8,
          max_tokens: maxTokens * attempt,
          ...(isDefaultModel ? { reasoning_effort: "low" } : {}),
          response_format: { type: "json_object" },
          messages,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        logger.error("kku-gen.chat_rejected", { status: response.status });
        const temporary = response.status >= 500 || response.status === 429 || response.status === 408;
        if (!temporary) throw new ChatProviderUnavailableError();
        return null;
      }
      const payload = (await response.json()) as OpenAiChatCompletionResponse;
      if (payload.choices?.[0]?.finish_reason === "length") return null;
      const text = extractAssistantText(payload);
      const parsed = modelReplySchema.safeParse(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
      return parsed.success ? parsed.data : null;
    } catch (error) {
      if (error instanceof ChatProviderUnavailableError) throw error;
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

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

      // คำที่บอกอันตรายชัดเจนถือเป็นวิกฤตเสมอ AI เพิ่มกรณีที่พูดอ้อมได้ แต่ยกเลิกไม่ได้
      let crisis = readStudentChatHints(input.content).crisis;
      if (apiKey) {
        const messages = buildMessages(buildSystemPrompt(persona, input), input);
        const deadline = Date.now() + timeoutMs;
        try {
          for (let attempt = 1; attempt <= MAX_ATTEMPTS && Date.now() < deadline; attempt += 1) {
            if (attempt > 1) await delay(options.retryDelayMs ?? 300);
            const result = await requestReply(messages, attempt, attempt === 1 ? timeoutMs * 0.6 : deadline - Date.now());
            if (!result) continue;
            crisis ||= result.selfHarmRisk;
            const leakedAnswer = looksLikeCodeSolution(result.reply);
            if (crisis && (leakedAnswer || UNVERIFIED_HOTLINE.test(result.reply))) continue;
            if (leakedAnswer) return { content: persona.homeworkRefusal, blockedReason: "homework", crisisSuggested: false };
            return {
              content: result.reply,
              blockedReason: null,
              crisisSuggested: crisis,
              professionalSupportSuggested: result.professionalSupportSuggested,
              wellnessSignals: crisis ? [...result.wellnessSignals, "SELF_HARM_CRISIS"] : result.wellnessSignals,
            };
          }
          logger.error("kku-gen.chat_request_failed");
        } catch (error) {
          if (!crisis) throw error;
        }
      }
      if (crisis) return crisisFallbackReply(input.content, input.history);
      throw new ChatProviderUnavailableError();
    },
  };
};
