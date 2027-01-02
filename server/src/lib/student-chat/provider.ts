import { createKkuGenChatProvider, resolveKkuGenApiKey, resolveKkuGenBaseUrl } from "./kku-gen-provider";
import { resolveKkuChatModel } from "./kku-gen-models";
import { createMockChatProvider } from "./mock-provider";
import { readSetting } from "../runtime-settings";
import type { ChatProvider } from "./types";

/** กัน production ใช้ mock chat โดยไม่ตั้งใจ (ยกเว้น ALLOW_MOCK_CHAT=true) */
export function assertChatReadyForEnvironment(): void {
  if (process.env.NODE_ENV !== "production") {
    return;
  }
  const providerName = readSetting("CHAT_PROVIDER")?.toLowerCase() || "mock";
  if (providerName === "mock" && process.env.ALLOW_MOCK_CHAT?.trim().toLowerCase() === "true") {
    return;
  }
  if (providerName !== "kku" && providerName !== "kku-gen") {
    throw new Error(
      "Production requires CHAT_PROVIDER=kku|kku-gen (or set ALLOW_MOCK_CHAT=true for a controlled exception)"
    );
  }
  if (!resolveKkuGenApiKey()) {
    throw new Error("Production chat requires AI_API_KEY/aiapikey when CHAT_PROVIDER=kku|kku-gen");
  }
}

/**
 * เลือก ChatProvider ตาม CHAT_PROVIDER
 * - mock = คำตอบจำลองในเครื่อง
 * - kku / kku-gen = KKU Gen AI (Gemini/GPT/Claude เท่านั้น)
 */
export const getStudentChatProvider = (): ChatProvider => {
  const providerName = (readSetting("CHAT_PROVIDER") || "mock").toLowerCase();

  if (providerName === "kku" || providerName === "kku-gen") {
    return createKkuGenChatProvider({
      apiKey: resolveKkuGenApiKey() ?? "",
      baseUrl: resolveKkuGenBaseUrl(),
      model: resolveKkuChatModel(readSetting("KKU_GEN_CHAT_MODEL")),
    });
  }

  return createMockChatProvider();
};
