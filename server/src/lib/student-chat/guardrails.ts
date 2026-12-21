import type { StudentChatPersona } from "./personas";
import type { StudentChatReply } from "./types";
import { hasStudentChatCrisisSignal } from "./wellness-signals";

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

export type ChatGuardrailResult =
  | { blocked: false; crisis: boolean }
  | { blocked: true; reason: "homework"; crisis: boolean };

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

/** ตรวจข้อความว่าขอทำการบ้าน/วิชาการหรือมีสัญญาณวิกฤตหรือไม่ */
export const evaluateStudentChatGuardrails = (content: string): ChatGuardrailResult => {
  const normalized = content.trim();
  const crisis = hasStudentChatCrisisSignal(normalized);
  const homework =
    HOMEWORK_PATTERNS.some((pattern) => pattern.test(normalized)) || looksLikeCodeOrHomeworkDump(normalized);

  if (homework) {
    return { blocked: true, reason: "homework", crisis };
  }

  return { blocked: false, crisis };
};

/** ใช้คำตอบจากระบบเมื่อมีสัญญาณความปลอดภัยชัดเจน ก่อนพิจารณาคำขอให้ทำการบ้าน */
export function getStudentChatGuardrailReply(content: string, persona: Pick<StudentChatPersona, "homeworkRefusal">): StudentChatReply | null {
  const guard = evaluateStudentChatGuardrails(content);
  if (guard.crisis) {
    return {
      content: "ขอบคุณที่บอกนะ เรื่องนี้ฟังดูหนักมาก ถ้าคุณหรือคนใกล้ตัวเสี่ยงจะทำร้ายตัวเองตอนนี้ หรือได้ทำไปแล้ว ให้ติดต่อบริการฉุกเฉินหรือไปห้องฉุกเฉินทันที และขอให้คนที่ไว้ใจอยู่ด้วย ถ้าตอนนี้ปลอดภัย คุณกดโทรสายด่วนสุขภาพจิตด้านล่างเพื่อคุยกับคนได้ ทีมดูแลของคณะจะได้รับแจ้งให้ติดต่อคุณ โดยไม่เห็นข้อความที่คุณพิมพ์",
      blockedReason: null,
      crisisSuggested: true,
    };
  }
  return guard.blocked ? { content: persona.homeworkRefusal, blockedReason: "homework", crisisSuggested: false } : null;
}
