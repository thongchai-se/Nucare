import { crisisFallbackReply, readStudentChatHints } from "./guardrails";
import { getStudentChatPersona } from "./personas";
import type { ChatProvider, StudentChatReply, StudentChatReplyInput } from "./types";

const STRESS_HINTS = [/เครียด/, /เหนื่อย/, /มึน/, /กังวล/, /เหงา/, /ร้องไห้/, /นอนไม่หลับ/, /ท้อ/];
const POSITIVE_HINTS = [/ดีขึ้น/, /โอเค/, /สบายใจ/, /ขอบคุณ/, /โล่ง/];
const LISTEN_REQUEST = /(?:ขอ|อยาก)(?:(?:แค่|จะ|ลอง)\s*)?(?:ระบาย|เล่า)(?:ให้ฟัง|ก่อน|เฉย\s*ๆ)?|ช่วยฟัง|ไม่(?:อยากได้|ต้องให้|ต้อง)\s*(?:ช่วยคิด|แนะนำ|คำแนะนำ)/;
const PLAN_REQUEST = /ช่วยคิด|ขอคำแนะนำ|แนะนำหน่อย|ทำยังไงดี|ทำอย่างไรดี|เริ่มยังไง|เริ่มจากไหน|ควรทำอะไร/;

/** สร้างคำตอบโทนเพื่อนภาษาไทยจาก mock (ไม่เรียก LLM) */
const buildSupportiveReply = (
  gender: "male" | "female",
  content: string,
  intent: StudentChatReplyInput["intent"],
): string => {
  if (LISTEN_REQUEST.test(content)) {
    return gender === "female" ? "อือ พี่ฟังอยู่นะ ค่อย ๆ เล่าได้เลย" : "ได้ครับ พี่ฟังอยู่ เล่าต่อได้เลย";
  }

  if (intent === "plan" || PLAN_REQUEST.test(content)) {
    return "เอาทีละเรื่องก็ได้นะ ลองเลือกอย่างเดียวที่ทำได้ในวันนี้ก่อน";
  }

  if (STRESS_HINTS.some((pattern) => pattern.test(content))) {
    return gender === "female"
      ? "ช่วงนี้คงเหนื่อยน่าดูเลย ค่อย ๆ เล่าก็ได้นะ พี่ฟังอยู่"
      : "ฟังดูหนักอยู่ครับ ถ้าอยากเล่าต่อ เริ่มจากเรื่องที่กังวลที่สุดตอนนี้ก็ได้";
  }

  if (POSITIVE_HINTS.some((pattern) => pattern.test(content))) {
    return "ดีใจด้วยนะที่รู้สึกเบาลงบ้าง";
  }

  if (content.length < 12) {
    return "หวัดดี พี่อยู่นี่นะ วันนี้เป็นยังไงบ้าง";
  }

  return gender === "female"
    ? "อือ พี่ฟังอยู่นะ แล้วหลังจากนั้นเป็นยังไงบ้าง"
    : "อืม พอฟังแล้วเริ่มเห็นภาพครับ ถ้าอยากเล่าต่อ พี่ฟังอยู่";
};

/** สร้างผู้ให้บริการแชทแบบ mock พร้อมกันการบ้านและโทนตาม persona */
export const createMockChatProvider = (): ChatProvider => ({
  async reply(input: StudentChatReplyInput): Promise<StudentChatReply> {
    const persona = getStudentChatPersona(input.personaId);
    if (!persona) {
      return {
        content: "ขอโทษนะ เลือกเพื่อนคุยไม่ถูกต้อง ลองเลือกใหม่ได้ไหม",
        blockedReason: null,
        crisisSuggested: false,
      };
    }

    const hints = readStudentChatHints(input.content);
    if (hints.crisis) return crisisFallbackReply(input.content, input.history);
    if (hints.homework) return { content: persona.homeworkRefusal, blockedReason: "homework", crisisSuggested: false };

    return {
      content: buildSupportiveReply(persona.gender, input.content, input.intent),
      blockedReason: null,
      crisisSuggested: false,
    };
  },
});
