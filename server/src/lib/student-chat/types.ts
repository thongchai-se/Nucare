import type { StudentChatPersonaId } from "./personas";
import type { WellnessTrendSignalCode } from "./wellness-signals";

export type StudentChatRole = "user" | "assistant";
export const STUDENT_CHAT_INTENTS = ["listen", "plan"] as const;
export type StudentChatIntent = (typeof STUDENT_CHAT_INTENTS)[number];

export type StudentChatMessage = {
  role: StudentChatRole;
  content: string;
};

export type StudentChatReplyInput = {
  personaId: StudentChatPersonaId;
  content: string;
  history: StudentChatMessage[];
  intent?: StudentChatIntent;
};

export type StudentChatReply = {
  content: string;
  blockedReason: "homework" | null;
  crisisSuggested: boolean;
  professionalSupportSuggested?: boolean;
  wellnessSignals?: WellnessTrendSignalCode[];
};

export type ChatProvider = {
  reply: (input: StudentChatReplyInput) => Promise<StudentChatReply>;
};

export class ChatProviderUnavailableError extends Error {
  constructor() {
    super("ตอนนี้แชทกับ AI ไม่พร้อมใช้งาน ข้อความของคุณยังอยู่ในช่องพิมพ์ ลองส่งอีกครั้งได้");
    this.name = "ChatProviderUnavailableError";
  }
}
