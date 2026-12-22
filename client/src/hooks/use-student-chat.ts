import { useCallback, useEffect, useRef, useState } from "react";
import { nextTurn } from "@/components/student-chat/conversation";
import type { StudentChatMessage, StudentChatPersona } from "@/components/student-chat/types";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/student-dashboard";
import { promptForHealthConsent } from "@/lib/student-privacy";

/** รอเผื่อส่งต่ออีกข้อความ แล้วรอนานขึ้นถ้ายังพิมพ์อยู่ เพื่อไม่ให้ตอบแทรกตอนที่เล่ายังไม่จบ */
const SETTLE_MS = 1200;
const STILL_TYPING_MS = 2500;
/** เบราว์เซอร์ส่งคำขอต่อหลังปิดหน้าได้ไม่เกิน 64 KB และอักษรไทยใช้ตัวละ 3 ไบต์ */
const MAX_KEEPALIVE_LENGTH = 20_000;
const NOT_DELIVERED = "ยังส่งไม่ถึง ลองส่งอีกครั้งได้เลย";

const createMessageId = () => `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const isReplying = (messages: readonly StudentChatMessage[]) => messages.some(({ delivery }) => delivery === "sending");

/** ดูแลบทสนทนาในห้องแชท AI หนึ่งห้อง ข้อความอยู่ในหน้านี้เท่านั้นและหายไปเมื่อออกจากห้อง */
export function useStudentChat({ id: personaId, greeting }: Pick<StudentChatPersona, "id" | "greeting">) {
  const [messages, setMessages] = useState<StudentChatMessage[]>(() => [{ id: "greeting", role: "assistant", content: greeting }]);
  const [needsHelp, setNeedsHelp] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef(messages);
  const timer = useRef<number | null>(null);
  const left = useRef(false);

  const update = useCallback((change: (current: StudentChatMessage[]) => StudentChatMessage[]) => {
    latest.current = change(latest.current);
    setMessages(latest.current);
  }, []);

  const askForReply = useCallback(async (leaving = false): Promise<void> => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const turn = nextTurn(latest.current);
    if (!turn || (!leaving && isReplying(latest.current))) return;
    const inTurn = ({ id }: StudentChatMessage) => turn.ids.includes(id);
    update((current) => current.map((message) => inTurn(message) ? { ...message, delivery: "sending" } : message));
    const payload = { personaId, content: turn.content, history: turn.history };
    const keepalive = leaving && JSON.stringify(payload).length < MAX_KEEPALIVE_LENGTH;
    try {
      const { data } = await api.post<{ reply: { content: string; crisisSuggested: boolean } }>("/api/student/chat", payload, {
        timeout: 30_000,
        ...(keepalive ? { adapter: "fetch" as const, fetchOptions: { keepalive } } : {}),
      });
      if (left.current) return;
      update((current) => [
        ...current.map((message) => inTurn(message) ? { ...message, delivery: undefined } : message),
        { id: createMessageId(), role: "assistant", content: data.reply.content },
      ]);
      if (data.reply.crisisSuggested) setNeedsHelp(true);
    } catch (sendError) {
      if (left.current) return;
      setError(promptForHealthConsent(sendError) ? NOT_DELIVERED : getApiErrorMessage(sendError, NOT_DELIVERED));
      update((current) => current.map((message) => inTurn(message) || message.delivery === "waiting" ? { ...message, delivery: "failed" } : message));
    }
    // ตอบข้อความที่ส่งเข้ามาระหว่างรอคำตอบรอบนี้
    if (nextTurn(latest.current)) timer.current = window.setTimeout(() => void askForReply(), SETTLE_MS);
  }, [personaId, update]);

  // ออกจากหน้านี้ก่อนถึงรอบตอบ ข้อความที่ค้างยังต้องถึงเซิร์ฟเวอร์ เพราะอาจเป็นเรื่องวิกฤตที่ต้องแจ้งทีมดูแล
  useEffect(() => {
    left.current = false;
    const deliverNow = () => void askForReply(true);
    const deliverWhenHidden = () => { if (document.visibilityState === "hidden") deliverNow(); };
    document.addEventListener("visibilitychange", deliverWhenHidden);
    window.addEventListener("pagehide", deliverNow);
    return () => {
      document.removeEventListener("visibilitychange", deliverWhenHidden);
      window.removeEventListener("pagehide", deliverNow);
      deliverNow();
      left.current = true;
    };
  }, [askForReply]);

  const askAfter = (delay: number) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void askForReply(), delay);
  };
  const resendFailed = (current: StudentChatMessage[]) =>
    current.map((message) => message.delivery === "failed" ? { ...message, delivery: "waiting" as const } : message);

  return {
    messages,
    replying: isReplying(messages),
    /** พบเรื่องวิกฤตในห้องนี้แล้ว ช่องทางหาคนจริงต้องอยู่บนจอต่อ */
    needsHelp,
    error,
    send: (content: string) => {
      setError("");
      update((current) => [...resendFailed(current), { id: createMessageId(), role: "user", content, delivery: "waiting" }]);
      if (!isReplying(latest.current)) askAfter(SETTLE_MS);
    },
    retry: () => {
      setError("");
      update(resendFailed);
      if (!isReplying(latest.current)) askAfter(0);
    },
    noteTyping: () => {
      if (timer.current !== null) askAfter(STILL_TYPING_MS);
    },
  };
}
