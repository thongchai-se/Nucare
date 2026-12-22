"use client";

import { InlineLoader } from "@/components/ui/page-loader";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, MessageCircle } from "lucide-react";
import { ChatComposer } from "@/components/student-chat/chat-composer";
import { ChatThread } from "@/components/student-chat/chat-thread";
import {
  STUDENT_CHAT_PERSONA_STORAGE_KEY,
  STUDENT_CHAT_PORTRAITS,
  type StudentChatMessage,
  type StudentChatPersona,
  type StudentChatPersonaId,
} from "@/components/student-chat/types";
import { ChatSupportCard } from "@/components/student-chat/chat-support-card";
import { StudentPageShell } from "@/components/student-page-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import api from "@/lib/axios";
import { promptForHealthConsent } from "@/lib/student-privacy";
import { HealthConsentBoundary } from "@/components/student/health-consent";
import { studentConsultationPath } from "@/lib/open-consultation";
import { getApiErrorMessage } from "@/lib/student-dashboard";
import { useSiteSettings } from "@/context/site-settings.context";

const FALLBACK_PERSONAS: StudentChatPersona[] = [
  {
    id: "peer-male",
    gender: "male",
    displayName: "พี่ต้น",
    shortBio: "ใจเย็น คุยตรง และค่อย ๆ ช่วยจับประเด็น",
    greeting: "หวัดดี พี่ต้นนะ วันนี้เป็นไงบ้าง",
  },
  {
    id: "peer-female",
    gender: "female",
    displayName: "พี่เมย์",
    shortBio: "รับฟังอย่างอ่อนโยน และค่อย ๆ ชวนสำรวจความรู้สึก",
    greeting: "หวัดดี พี่เมย์นะ วันนี้มีอะไรอยากเล่าให้ฟังไหม",
  },
];

const roomLinkClass = "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-200/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-800 motion-reduce:transition-none";

function isPersonaId(value: string | null | undefined): value is StudentChatPersonaId {
  return value === "peer-male" || value === "peer-female";
}

function createMessageId(): string {
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function readStoredPersonaId(): StudentChatPersonaId | null {
  try {
    const stored = window.localStorage.getItem(STUDENT_CHAT_PERSONA_STORAGE_KEY);
    return isPersonaId(stored) ? stored : null;
  } catch {
    return null;
  }
}

function StudentChatContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const personaQueryRef = useRef<string | null>(null);
  const bootstrappedRef = useRef(false);
  const activeRequest = useRef<AbortController | null>(null);
  const [personas, setPersonas] = useState<StudentChatPersona[]>(FALLBACK_PERSONAS);
  const [selectedPersonaId, setSelectedPersonaId] = useState<StudentChatPersonaId | null>(null);
  const [started, setStarted] = useState(false);
  const [messages, setMessages] = useState<StudentChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => activeRequest.current?.abort(), []);

  useEffect(() => {
    const loadPersonas = async () => {
      try {
        const response = await api.get<{ personas: StudentChatPersona[] }>("/api/student/chat/personas");
        if (response.data.personas?.length) {
          setPersonas(response.data.personas);
        }
      } catch {
        setPersonas(FALLBACK_PERSONAS);
      }
    };

    void loadPersonas();
  }, []);

  const activePersona = useMemo(
    () => personas.find((persona) => persona.id === selectedPersonaId) ?? null,
    [personas, selectedPersonaId]
  );

  const beginChat = useCallback(
    (personaId: StudentChatPersonaId) => {
      const persona = personas.find((item) => item.id === personaId) ?? null;
      if (!persona) {
        return;
      }

      activeRequest.current?.abort();
      activeRequest.current = null;
      setSending(false);
      setSelectedPersonaId(personaId);
      bootstrappedRef.current = true;

      try {
        window.localStorage.setItem(STUDENT_CHAT_PERSONA_STORAGE_KEY, persona.id);
      } catch {
        // ignore
      }

      setStarted(true);
      setMessages([
        {
          id: createMessageId(),
          role: "assistant",
          content: persona.greeting,
        },
      ]);
      setDraft("");
      setError("");
      router.replace(`/student/chat?persona=${personaId}`, { scroll: false });
    },
    [personas, router]
  );

  // เปิดห้องจาก ?persona= / ค่าที่เคยเลือก / เพื่อนคนแรก — ไม่มีหน้าเลือกแล้ว
  useEffect(() => {
    if (bootstrappedRef.current || started || personas.length === 0) {
      return;
    }

    const requested = searchParams.get("persona");
    if (isPersonaId(requested) && personas.some((persona) => persona.id === requested)) {
      personaQueryRef.current = requested;
      beginChat(requested);
      return;
    }

    const stored = readStoredPersonaId();
    if (stored && personas.some((persona) => persona.id === stored)) {
      personaQueryRef.current = stored;
      beginChat(stored);
      return;
    }

    const fallback = personas[0]?.id;
    if (isPersonaId(fallback)) {
      personaQueryRef.current = fallback;
      beginChat(fallback);
    }
  }, [beginChat, personas, searchParams, started]);

  // Deep-link จากหน้าแรกเปลี่ยน ?persona= ขณะอยู่ในห้อง — สลับเมื่อ query เปลี่ยนจริงเท่านั้น
  useEffect(() => {
    const requested = searchParams.get("persona");
    const previous = personaQueryRef.current;
    const queryChanged = requested !== previous;
    personaQueryRef.current = requested;

    if (!started || !isPersonaId(requested) || requested === selectedPersonaId) {
      return;
    }
    // selected เปลี่ยนจาก beginChat แต่ URL ยังค่าเก่า — อย่าเด้งกลับ
    if (!queryChanged) {
      return;
    }
    if (!personas.some((persona) => persona.id === requested)) {
      return;
    }
    beginChat(requested);
  }, [beginChat, personas, searchParams, selectedPersonaId, started]);

  const sendMessage = async () => {
    if (!activePersona || activeRequest.current) {
      return;
    }

    const content = draft.trim();
    if (!content) {
      return;
    }

    const userMessage: StudentChatMessage = {
      id: createMessageId(),
      role: "user",
      content,
    };

    const request = new AbortController();
    activeRequest.current = request;
    setMessages((current) => [...current, userMessage]);
    setDraft("");
    setSending(true);
    setError("");

    try {
      const response = await api.post<{
        reply: {
          role: "assistant";
          content: string;
          blockedReason: "homework" | null;
          crisisSuggested: boolean;
        };
      }>("/api/student/chat", {
        personaId: activePersona.id,
        content,
        history: messages.slice(-8).map((item) => ({
          role: item.role,
          content: item.content,
        })),
      }, { signal: request.signal, timeout: 30_000 });

      if (request.signal.aborted) return;

      setMessages((current) => [
        ...current,
        {
          id: createMessageId(),
          role: "assistant",
          content: response.data.reply.content,
          blockedReason: response.data.reply.blockedReason,
          crisisSuggested: response.data.reply.crisisSuggested,
        },
      ]);
    } catch (sendError) {
      if (request.signal.aborted) return;
      if (!promptForHealthConsent(sendError)) setError(getApiErrorMessage(sendError, "ส่งข้อความไม่สำเร็จ กรุณาลองใหม่"));
      setMessages((current) => current.filter((item) => item.id !== userMessage.id));
      setDraft(content);
    } finally {
      if (activeRequest.current === request) {
        activeRequest.current = null;
        if (!request.signal.aborted) setSending(false);
      }
    }
  };

  if (!started || !activePersona) {
    return (
      <InlineLoader variant="chat" label="กำลังเปิดห้องแชท" className="mx-auto max-w-4xl" />
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-2">
      <nav aria-label="ทางลัดห้องแชท" className="flex flex-wrap items-center justify-between gap-x-2">
        <Link href="/student/advisor?choose=ai" className={roomLinkClass}>
          <ArrowLeft className="size-4 shrink-0" aria-hidden="true" /> เลือกเพื่อน AI
        </Link>
        <Link href={studentConsultationPath} className={roomLinkClass}>
          <MessageCircle className="size-4 shrink-0" aria-hidden="true" /> แชทกับผู้เชี่ยวชาญ
        </Link>
      </nav>

      <section aria-labelledby="chat-room-heading" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="flex min-w-0 items-center gap-3 border-b border-slate-200 px-3 py-3 sm:px-6 sm:py-4">
          <div className="size-11 shrink-0 overflow-hidden rounded-xl bg-slate-100 sm:size-14">
            <Image src={STUDENT_CHAT_PORTRAITS[activePersona.id]} alt="" width={84} height={56} className="size-full object-cover" />
          </div>
          <div className="min-w-0">
            <h1 id="chat-room-heading" className="break-words text-lg font-semibold leading-6 text-slate-950 sm:text-xl">{activePersona.displayName}</h1>
            <p className="text-sm leading-5 text-slate-600">เพื่อน AI สำหรับรับฟัง</p>
          </div>
        </header>

        <ChatThread persona={activePersona} messages={messages} sending={sending} />

        <footer className="space-y-2 border-t border-slate-200 px-3 py-3 sm:px-6 sm:py-4">
          {error ? <InlineAlert>{error} {draft.trim() ? (
            <button type="button" className="ml-2 min-h-11 rounded-sm font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" onClick={() => void sendMessage()}>ส่งอีกครั้ง</button>
          ) : null}</InlineAlert> : null}
          {error ? <ChatSupportCard /> : null}

          <ChatComposer value={draft} sending={sending} onChange={setDraft} onSubmit={() => void sendMessage()} />
        </footer>
      </section>
    </div>
  );
}

export default function StudentChatPage() {
  const { settings } = useSiteSettings();
  return (
    <StudentPageShell activePage="chat" compact>
      {({ user }) => (
        <Suspense
          fallback={<InlineLoader variant="chat" label="กำลังโหลดห้องแชท" className="mx-auto max-w-4xl" />}
        >
          {settings.studentAiChatEnabled ? (
            <HealthConsentBoundary key={user.id} backHref="/student/advisor?choose=ai"><StudentChatContent /></HealthConsentBoundary>
          ) : (
            <InlineAlert tone="info">แชทเพื่อน AI ยังไม่เปิดใช้งาน ใช้หน้าที่ปรึกษาเพื่อขอความช่วยเหลือได้</InlineAlert>
          )}
        </Suspense>
      )}
    </StudentPageShell>
  );
}
