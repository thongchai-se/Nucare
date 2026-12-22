"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { ChatSupportCard } from "./chat-support-card";
import { STUDENT_CHAT_PORTRAITS, type StudentChatMessage, type StudentChatPersona } from "./types";

type ChatThreadProps = {
  persona: StudentChatPersona;
  messages: StudentChatMessage[];
  sending?: boolean;
};

export function ChatThread({ persona, messages, sending = false }: ChatThreadProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!list) {
      return;
    }
    list.scrollTop = list.scrollHeight;
  }, [messages.length, sending]);

  return (
    <div
      ref={listRef}
      role="log"
      aria-label="บทสนทนากับเพื่อน AI"
      tabIndex={0}
      className="flex max-h-[clamp(12rem,calc(100dvh-20rem),32rem)] min-h-48 flex-col gap-4 overflow-y-auto overscroll-contain bg-slate-50 px-3 py-4 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700 sm:max-h-[clamp(16rem,calc(100dvh-20rem),34rem)] sm:min-h-64 sm:px-6 sm:py-5"
    >
      {messages.map((message, index) => {
        const isUser = message.role === "user";
        const isLatest = index === messages.length - 1;
        const showUrgentSupport = !isUser && message.crisisSuggested;

        return (
          <div
            key={message.id}
            className={`flex shrink-0 flex-col gap-2 ${
              isLatest ? "motion-safe:animate-[chat-rise_280ms_cubic-bezier(0.16,1,0.3,1)_both]" : ""
            }`}
          >
            <div className={`flex items-end gap-2 ${isUser ? "justify-end" : "justify-start"}`}>
              {!isUser ? (
                <div className="size-8 shrink-0 overflow-hidden rounded-full bg-slate-100">
                  <Image src={STUDENT_CHAT_PORTRAITS[persona.id]} alt="" width={48} height={32} className="size-full object-cover" />
                </div>
              ) : null}
              <div
                className={`min-w-0 max-w-[min(80%,32rem)] rounded-2xl border px-3.5 py-2.5 text-sm leading-6 sm:px-4 sm:text-base ${
                  isUser
                    ? "rounded-br-md border-transparent bg-[#0057A8] text-white"
                    : "rounded-bl-md border-slate-200 bg-white text-slate-900"
                }`}
              >
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.content}</p>
              </div>
            </div>
            {showUrgentSupport ? <div className="ml-10"><ChatSupportCard /></div> : null}
          </div>
        );
      })}

      {sending ? (
        <p role="status" className="ml-10 self-start text-sm leading-6 text-slate-600">{persona.displayName} กำลังตอบ…</p>
      ) : null}
    </div>
  );
}
