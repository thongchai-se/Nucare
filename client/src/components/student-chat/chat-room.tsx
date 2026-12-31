"use client";

import { useState } from "react";
import Image from "next/image";
import { useStudentChat } from "@/hooks/use-student-chat";
import { ChatComposer } from "./chat-composer";
import { ChatSupportCard } from "./chat-support-card";
import { ChatThread } from "./chat-thread";
import { STUDENT_CHAT_PORTRAITS, type ChatSupportContacts, type StudentChatPersona } from "./types";

/** ห้องแชทกับเพื่อน AI หนึ่งคน เปลี่ยนคนคุยต้องสร้างห้องใหม่ด้วย key */
export function ChatRoom({ persona, contacts }: { persona: StudentChatPersona; contacts: ChatSupportContacts | null }) {
  const { messages, replying, needsHelp, error, send, retry, noteTyping } = useStudentChat(persona);
  const [draft, setDraft] = useState("");

  return (
    <section aria-labelledby="chat-room-heading" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex min-w-0 items-center gap-3 border-b border-slate-200 px-3 py-3 sm:px-6 sm:py-4">
        <div className="size-11 shrink-0 overflow-hidden rounded-xl bg-slate-100 sm:size-14">
          <Image src={STUDENT_CHAT_PORTRAITS[persona.id]} alt="" width={84} height={56} className="size-full object-cover" />
        </div>
        <div className="min-w-0">
          <h1 id="chat-room-heading" className="break-words text-lg font-semibold leading-6 text-slate-950 sm:text-xl">{persona.displayName}</h1>
          <p className="text-sm leading-5 text-slate-600">เพื่อน AI สำหรับรับฟัง</p>
        </div>
      </header>

      <ChatThread persona={persona} messages={messages} replying={replying} error={error} onRetry={retry} />

      <footer className="border-t border-slate-200 px-3 py-3 sm:px-6 sm:py-4">
        <div aria-live="polite">{needsHelp || error ? <ChatSupportCard notified={needsHelp} contacts={contacts} /> : null}</div>
        <ChatComposer
          value={draft}
          onChange={(value) => { setDraft(value); noteTyping(); }}
          onSubmit={() => { send(draft.trim()); setDraft(""); }}
        />
      </footer>
    </section>
  );
}
