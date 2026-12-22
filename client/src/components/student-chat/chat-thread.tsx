"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import layout from "@/components/student/chat-room-layout.module.css";
import { splitBubbles, typingDelay } from "./conversation";
import { STUDENT_CHAT_PORTRAITS, type StudentChatMessage, type StudentChatPersona } from "./types";

type ChatThreadProps = {
  persona: StudentChatPersona;
  messages: StudentChatMessage[];
  replying: boolean;
  error: string;
  onRetry: () => void;
};

const bubble = "max-w-full rounded-2xl border px-3.5 py-2.5 text-base leading-6 motion-safe:animate-[chat-rise_280ms_cubic-bezier(0.16,1,0.3,1)_both] sm:px-4";

function Portrait({ persona }: { persona: StudentChatPersona }) {
  return (
    <div className="size-8 shrink-0 overflow-hidden rounded-full bg-slate-100">
      <Image src={STUDENT_CHAT_PORTRAITS[persona.id]} alt="" width={48} height={32} className="size-full object-cover" />
    </div>
  );
}

function TypingBubble({ name }: { name: string }) {
  return (
    <div role="status" className={`${bubble} flex h-11 items-center gap-1 rounded-bl-md border-slate-200 bg-white`}>
      <span className="sr-only">{name}กำลังพิมพ์</span>
      {[0, 180, 360].map((delay) => (
        <span key={delay} aria-hidden="true" className="size-1.5 rounded-full bg-slate-500 motion-safe:animate-pulse" style={{ animationDelay: `${delay}ms` }} />
      ))}
    </div>
  );
}

export function ChatThread({ persona, messages, replying, error, onRetry }: ChatThreadProps) {
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const last = messages.at(-1);
  const lastBubbles = useMemo(() => last?.role === "assistant" ? splitBubbles(last.content) : [], [last]);
  const [reveal, setReveal] = useState({ id: "", count: 1 });
  const shown = reveal.id === last?.id ? reveal.count : 1;
  const lastFailed = messages.filter(({ delivery }) => delivery === "failed").at(-1)?.id;

  // ข้อความถัดไปของคำตอบเดียวกันทยอยมาทีละข้อความ เว้นแต่ผู้ใช้ปิดการเคลื่อนไหวไว้
  useEffect(() => {
    if (!last || shown >= lastBubbles.length) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(
      () => setReveal({ id: last.id, count: still ? lastBubbles.length : shown + 1 }),
      still ? 0 : typingDelay(lastBubbles[shown]!),
    );
    return () => window.clearTimeout(timer);
  }, [last, lastBubbles, shown]);

  useEffect(() => {
    const element = list.current;
    if (!element) return;
    // คีย์บอร์ดเปิดหรือปิดทำให้ห้องสูงไม่เท่าเดิม ข้อความล่าสุดต้องยังอยู่บนจอ
    const observer = new ResizeObserver(() => {
      if (atBottom.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (last?.role === "user") atBottom.current = true;
    if (list.current && atBottom.current) list.current.scrollTop = list.current.scrollHeight;
  }, [last, shown, replying, error]);

  return (
    <div
      ref={list}
      role="log"
      aria-label={`บทสนทนากับ${persona.displayName}`}
      tabIndex={0}
      onScroll={({ currentTarget }) => {
        atBottom.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 48;
      }}
      className={`${layout.thread} flex flex-col overflow-y-auto overscroll-contain bg-slate-50 px-3 py-4 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700 sm:px-6 sm:py-5`}
    >
      {messages.map((message, index) => {
        const spacing = index === 0 ? "" : messages[index - 1]!.role === message.role ? "mt-1.5" : "mt-4";
        if (message.role === "user") {
          return (
            <div key={message.id} className={`${spacing} flex shrink-0 flex-col items-end gap-1`}>
              <p className={`${bubble} max-w-[min(80%,32rem)] whitespace-pre-wrap rounded-br-md border-transparent bg-[#0057A8] text-white [overflow-wrap:anywhere]`}>{message.content}</p>
              {message.id === lastFailed ? (
                <p role="alert" className="text-right text-sm text-red-700">
                  {error}{" "}
                  <button type="button" onClick={onRetry} className="min-h-11 rounded-sm px-1 font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-800">ส่งอีกครั้ง</button>
                </p>
              ) : null}
            </div>
          );
        }
        const bubbles = message === last ? lastBubbles.slice(0, shown) : splitBubbles(message.content);
        return (
          <div key={message.id} className={`${spacing} flex shrink-0 items-start gap-2`}>
            <Portrait persona={persona} />
            <div className="flex min-w-0 max-w-[min(80%,32rem)] flex-col items-start gap-1.5">
              {bubbles.map((text, part) => (
                <p key={part} className={`${bubble} whitespace-pre-wrap rounded-bl-md border-slate-200 bg-white text-slate-900 [overflow-wrap:anywhere]`}>{text}</p>
              ))}
              {message === last && shown < lastBubbles.length ? <TypingBubble name={persona.displayName} /> : null}
            </div>
          </div>
        );
      })}
      {replying ? (
        <div className="mt-4 flex shrink-0 items-start gap-2">
          <Portrait persona={persona} />
          <TypingBubble name={persona.displayName} />
        </div>
      ) : null}
    </div>
  );
}
