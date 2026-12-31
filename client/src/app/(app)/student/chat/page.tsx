"use client";

import { InlineLoader } from "@/components/ui/page-loader";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, MessageCircle } from "lucide-react";
import { ChatRoom } from "@/components/student-chat/chat-room";
import {
  STUDENT_CHAT_PERSONA_STORAGE_KEY,
  type ChatSupportContacts,
  type StudentChatPersona,
  type StudentChatPersonaId,
} from "@/components/student-chat/types";
import { StudentPageShell } from "@/components/student-page-shell";
import roomLayout from "@/components/student/chat-room-layout.module.css";
import { InlineAlert } from "@/components/ui/inline-alert";
import api from "@/lib/axios";
import { HealthConsentBoundary } from "@/components/student/health-consent";
import { studentConsultationPath } from "@/lib/open-consultation";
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
  const requested = useSearchParams().get("persona");
  const [personas, setPersonas] = useState<StudentChatPersona[]>([]);
  const [contacts, setContacts] = useState<ChatSupportContacts | null>(null);

  // รอคำทักของรอบนี้จากเซิร์ฟเวอร์ก่อนเปิดห้อง ถ้าโหลดไม่ได้ยังคุยต่อด้วยข้อมูลสำรอง
  useEffect(() => {
    const controller = new AbortController();
    api.get<{ personas: StudentChatPersona[]; supportContacts?: ChatSupportContacts }>("/api/student/chat/personas", { signal: controller.signal })
      .then(({ data }) => {
        setPersonas(data.personas?.length ? data.personas : FALLBACK_PERSONAS);
        setContacts(data.supportContacts ?? null);
      })
      .catch(() => { if (!controller.signal.aborted) setPersonas(FALLBACK_PERSONAS); });
    return () => controller.abort();
  }, []);

  // เลือกคนคุยจากลิงก์ ค่าที่เคยเลือก แล้วจึงคนแรก
  const persona = useMemo(() => {
    const wanted = isPersonaId(requested) ? requested : readStoredPersonaId();
    return personas.find(({ id }) => id === wanted) ?? personas[0] ?? null;
  }, [personas, requested]);

  useEffect(() => {
    if (!persona) return;
    try {
      window.localStorage.setItem(STUDENT_CHAT_PERSONA_STORAGE_KEY, persona.id);
    } catch {
      // จำคนที่เลือกไม่ได้ก็ยังคุยได้
    }
    if (requested !== persona.id) router.replace(`/student/chat?persona=${persona.id}`, { scroll: false });
  }, [persona, requested, router]);

  if (!persona) {
    return <InlineLoader variant="chat" label="กำลังเปิดห้องแชท" className="mx-auto max-w-4xl" />;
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
      <ChatRoom key={persona.id} persona={persona} contacts={contacts} />
    </div>
  );
}

export default function StudentChatPage() {
  const { settings } = useSiteSettings();
  return (
    <StudentPageShell activePage="chat" compact canvasClassName={`bg-slate-50 ${roomLayout.canvas}`}>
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
