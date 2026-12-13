import { z } from "zod";

export const consultationModeSchema = z.enum(["ANONYMOUS", "IDENTIFIED"]);
export const consultationMessageMaxLength = 2000;
export const consultationMessageSchema = z.string().trim().min(1).max(consultationMessageMaxLength);
export const studentConsultationPath = "/student/advisor/consultation-room";

export type ConsultationMode = z.infer<typeof consultationModeSchema>;
export const consultationModes = {
  ANONYMOUS: {
    title: "ไม่ระบุตัวตน",
    description: "ผู้เชี่ยวชาญจะไม่เห็นชื่อของคุณในห้องแชท",
    image: "/student-advisor/mode-anonymous.webp",
  },
  IDENTIFIED: {
    title: "ระบุตัวตน",
    description: "ผู้เชี่ยวชาญจะเห็นชื่อของคุณในห้องแชท",
    image: "/student-advisor/mode-identified.webp",
  },
} satisfies Record<ConsultationMode, { title: string; description: string; image: string }>;

export type ConsultationAuthor = "STUDENT" | "SPECIALIST";
export type ConsultationRoomSummary = { id: string; mode: ConsultationMode; createdAt: string };
export type ConsultationRoom = ConsultationRoomSummary & {
  joined: boolean;
  peerName: string | null;
  closing: { author: ConsultationAuthor; endsAt: string; remainingMs: number; hospitalReferred?: boolean } | null;
};
export type ConsultationMessage = { sequence: number; author: ConsultationAuthor; body: string; createdAt: string };
export type ConsultationSnapshot = {
  room: ConsultationRoom | null;
  nextRoom: ConsultationRoomSummary | null;
  messages: ConsultationMessage[];
  hasEarlier: boolean;
};
export type ConsultationCursor = { roomId: string; after: number } | { roomId: string; before: number };

/** นับจากเส้นตายที่เทียบกับนาฬิกา monotonic เพื่อไม่ให้เวลาของเครื่องกระทบการแสดงผล */
export function getConsultationClosingSeconds(deadline: number, now: number): number {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** ตรวจห้องที่จับคู่แล้วให้ทันช่วงปิด ส่วนคิวใช้รอบที่ห่างกว่า */
export function getConsultationPollInterval(audience: ConsultationAuthor, snapshot: ConsultationSnapshot | null): number | null {
  if (!snapshot) return 15_000;
  if (!snapshot.room) return audience === "STUDENT" ? null : 15_000;
  return snapshot.room.joined ? 1_500 : 12_000;
}

/** เว้นระยะให้นานขึ้นเมื่อการอ่านล้มเหลวติดต่อกัน โดยรอได้สูงสุดหนึ่งนาที */
export function getConsultationPollDelay(interval: number, failures: number): number {
  return Math.min(60_000, interval * 2 ** Math.min(failures, 4));
}

/** ต่อหน้าข้อความในห้องเดิม และแทนข้อความทั้งหมดเมื่อห้องเปลี่ยนหรือปิด */
export function mergeConsultationSnapshot(
  previous: ConsultationSnapshot | null,
  incoming: ConsultationSnapshot,
  cursor: ConsultationCursor | undefined,
): ConsultationSnapshot {
  if (!cursor || !previous?.room || incoming.room?.id !== previous.room.id) return incoming;
  return "before" in cursor
    ? { ...incoming, messages: [...incoming.messages, ...previous.messages] }
    : {
        ...incoming,
        hasEarlier: previous.hasEarlier,
        messages: incoming.messages.length > 0 ? [...previous.messages, ...incoming.messages] : previous.messages,
      };
}
