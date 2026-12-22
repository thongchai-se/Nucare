import type { StudentChatMessage } from "./types";

/** ต้องตรงกับที่เซิร์ฟเวอร์รับได้ต่อหนึ่งคำขอ */
const MAX_TURN_LENGTH = 2000;
const MAX_HISTORY_MESSAGES = 40;
const MAX_BUBBLES = 4;

export type ChatTurn = {
  ids: string[];
  content: string;
  history: Pick<StudentChatMessage, "role" | "content">[];
};

/** รวมข้อความที่ส่งติดกันเป็นรอบเดียว เพื่อให้เล่าจบก่อนค่อยได้คำตอบ ส่วนที่เหลือเป็นบริบทให้ AI จำเรื่องได้ */
export function nextTurn(messages: readonly StudentChatMessage[]): ChatTurn | null {
  const turn: StudentChatMessage[] = [];
  let length = 0;
  for (const message of messages) {
    if (message.delivery !== "waiting") continue;
    const nextLength = length + (turn.length ? 1 : 0) + message.content.length;
    if (turn.length && nextLength > MAX_TURN_LENGTH) break;
    turn.push(message);
    length = nextLength;
  }
  if (!turn.length) return null;
  return {
    ids: turn.map(({ id }) => id),
    content: turn.map(({ content }) => content).join("\n"),
    history: messages.filter(({ delivery }) => !delivery).slice(-MAX_HISTORY_MESSAGES).map(({ role, content }) => ({ role, content })),
  };
}

/** แบ่งคำตอบเป็นข้อความสั้นตามบรรทัด เหมือนคนพิมพ์ส่งทีละข้อความ */
export function splitBubbles(content: string): string[] {
  const parts = content.split(/\n+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length <= MAX_BUBBLES) return parts;
  return [...parts.slice(0, MAX_BUBBLES - 1), parts.slice(MAX_BUBBLES - 1).join("\n")];
}

/** เวลาพิมพ์ก่อนส่งข้อความถัดไป หน่วยเป็นมิลลิวินาที */
export const typingDelay = (text: string): number => Math.min(2000, 500 + text.length * 25);
