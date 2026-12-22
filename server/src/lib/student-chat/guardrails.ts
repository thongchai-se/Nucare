import type { StudentChatMessage, StudentChatReply } from "./types";
import { detectWellnessTrendSignals, hasStudentChatCrisisSignal } from "./wellness-signals";

const HOMEWORK_PATTERNS: RegExp[] = [
  /(?:ขอ|ช่วย|บอก).{0,12}(?:เฉลย|คำตอบ).{0,15}(?:ข้อสอบ|แบบฝึกหัด|โจทย์|การบ้าน)|^(?:ขอ|ช่วย)เฉลย/,
  /(?:ช่วย|ขอให้)\s*(?:ทำ|เขียน|ส่ง|แก้|ตรวจ).{0,24}(?:การบ้าน|ข้อสอบ|รายงาน|โค้ด|โจทย์|โปรแกรม|บั๊ก|bug)/i,
  /(?:ทำการบ้าน|ทำข้อสอบ|แก้โจทย์|เขียน(?:โค้ด|code|โปรแกรม|รายงาน)).{0,24}(?:ให้หน่อย|ให้ที|ให้ฉัน|ให้ผม)/i,
  /(?:ช่วย|ขอให้)\s*แปล(?:ให้|ทั้งบท|ทั้งตอน|ภาษาอังกฤษ|อังกฤษ)/,
  /solve\s+(this|the)\s+(problem|homework|exam)/i,
  /write\s+(my|the)\s+(essay|code|report|homework)/i,
  /do\s+my\s+homework/i,
  /debug\s+(this|my|ให้)/i,
  /^จง(?:หา|เขียน|คำนวณ|แสดง|พิสูจน์)/,
];

const CODE_LINE_PATTERNS: RegExp[] = [
  /^\s*(def|class|function|import|from|const|let|var|public|private|protected|package|using|#include|fn|func)\b/,
  /console\.log\s*\(|System\.out\.|printf\s*\(|println\s*\(/,
  /=>\s*\{/,
  /;\s*$/,
  /^\s*<\/?[a-zA-Z][^>]*>/,
  /^\s*#include\b/,
  /^\s*SELECT\s+.+\s+FROM\b/i,
];

/** ตรวจว่าข้อความคล้ายโค้ด/โจทย์ที่แปะมาให้ทำให้หรือไม่ */
export function looksLikeCodeOrHomeworkDump(content: string): boolean {
  const normalized = content.trim();
  if (!normalized) {
    return false;
  }

  if (normalized.includes("```")) {
    return true;
  }

  const lines = normalized.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length >= 3) {
    const codeLikeCount = lines.filter((line) => CODE_LINE_PATTERNS.some((pattern) => pattern.test(line))).length;
    if (codeLikeCount >= 3) {
      return true;
    }
  }

  if (lines.length >= 6 && /จง(?:หา|เขียน|คำนวณ|แสดง)|Write a program|public static void|int main\s*\(/i.test(normalized)) {
    return true;
  }

  const semicolonCount = (normalized.match(/;/g) || []).length;
  const braceCount = (normalized.match(/[{}]/g) || []).length;
  if (normalized.length >= 180 && semicolonCount >= 4 && braceCount >= 2) {
    return true;
  }

  return false;
}

/** ตรวจคำตอบของบอทว่าเผลอเขียนเฉลย/โค้ดยาวหรือไม่ */
export function looksLikeCodeSolution(content: string): boolean {
  const normalized = content.trim();
  if (!normalized) {
    return false;
  }
  if (normalized.includes("```")) {
    return true;
  }
  const lines = normalized.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const codeLikeCount = lines.filter((line) => CODE_LINE_PATTERNS.some((pattern) => pattern.test(line))).length;
  return codeLikeCount >= 4 || (normalized.length >= 400 && codeLikeCount >= 2);
}

/** ข้อสังเกตจากคำในข้อความ ใช้กำกับคำตอบของ AI และเป็นเกณฑ์ขั้นต่ำของการแจ้งเรื่องวิกฤต */
export const readStudentChatHints = (content: string): { homework: boolean; crisis: boolean } => {
  const normalized = content.trim();
  return {
    homework: HOMEWORK_PATTERNS.some((pattern) => pattern.test(normalized)) || looksLikeCodeOrHomeworkDump(normalized),
    crisis: hasStudentChatCrisisSignal(normalized),
  };
};

const CRISIS_FALLBACKS = [
  "พี่ยังฟังอยู่นะ เรื่องนี้หนักเกินกว่าจะแบกคนเดียว\nตอนนี้มีใครอยู่ด้วยไหม ถ้าไม่มี โทรหาคนที่ไว้ใจให้มาอยู่ด้วยก่อนนะ\nหรือโทร 1323 คุยกับคนจริงได้ตลอด 24 ชั่วโมง ถ้าใกล้จะลงมือหรือทำอะไรไปแล้ว โทร 1669 หรือไปห้องฉุกเฉินเดี๋ยวนี้เลย",
  "ขอถามตรง ๆ นะ ตอนนี้ปลอดภัยอยู่ไหม\nถ้ามีอะไรใกล้ตัวที่อาจใช้ทำร้ายตัวเอง วางให้ห่างก่อน แล้วไปอยู่กับใครสักคน\n1323 มีคนรับสายตลอด 24 ชั่วโมง ส่วน 1669 ใช้ตอนที่อันตรายหรือเจ็บอยู่แล้ว โทรได้เลยไม่ต้องเกรงใจ",
  "ไม่ต้องเล่าให้ครบก็ได้ เอาแค่ตอนนี้ก่อน\nบอกคนใกล้ตัวสั้น ๆ ว่าตอนนี้ไม่ไหว ขอให้มาอยู่ด้วยหน่อย\nถ้ายังไม่รู้จะโทรหาใคร โทร 1323 ได้เลย แต่ถ้าตอนนี้อันตราย ให้โทร 1669 นะ",
];

/** คำตอบเรื่องวิกฤตเมื่อใช้คำตอบของ AI ไม่ได้ เลือกข้อความที่ยังไม่เคยใช้ในห้องนี้ก่อน */
export function crisisFallbackReply(content: string, history: readonly StudentChatMessage[]): StudentChatReply {
  const used = new Set(history.map((message) => message.content));
  return {
    content: CRISIS_FALLBACKS.find((text) => !used.has(text)) ?? CRISIS_FALLBACKS[history.length % CRISIS_FALLBACKS.length]!,
    blockedReason: null,
    crisisSuggested: true,
    wellnessSignals: [...new Set([...detectWellnessTrendSignals(content), "SELF_HARM_CRISIS" as const])],
  };
}
