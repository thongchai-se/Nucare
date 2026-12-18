import { z } from "zod";

export const consultationModeSchema = z.enum(["ANONYMOUS", "IDENTIFIED"]);
export const consultationMessageMaxLength = 2000;
export const consultationMessageSchema = z.string().trim().min(1).max(consultationMessageMaxLength);
export const studentConsultationPath = "/student/advisor/consultation-room";
export const studentAppointmentPath = "/student/advisor?choose=appointment";

export const CONSULTATION_LONG_WAIT_MS = 10 * 60 * 1000;
export const CHAT_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const CHAT_DAY_OPTIONS = [
  { value: 1, label: "จันทร์" },
  { value: 2, label: "อังคาร" },
  { value: 3, label: "พุธ" },
  { value: 4, label: "พฤหัสบดี" },
  { value: 5, label: "ศุกร์" },
  { value: 6, label: "เสาร์" },
  { value: 7, label: "อาทิตย์" },
] as const;

const DAY_LABEL_BY_VALUE: Record<number, string> = Object.fromEntries(
  CHAT_DAY_OPTIONS.map((option) => [option.value, option.label]),
);

/** แปลงเวลา HH:mm เป็นนาทีนับจากเที่ยงคืน คืน null เมื่อรูปแบบไม่ถูกต้อง */
export function parseChatTimeMinutes(value: string): number | null {
  const match = CHAT_TIME_PATTERN.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export const chatHoursSettingsSchema = z
  .object({
    chatEnabled: z.boolean(),
    chatDays: z
      .array(z.number().int().min(1).max(7))
      .max(7)
      .refine((days) => new Set(days).size === days.length, "วันเปิดทำการต้องไม่ซ้ำกัน"),
    chatStart: z.string().trim().regex(CHAT_TIME_PATTERN, "เวลาต้องอยู่ในรูปแบบ HH:mm"),
    chatEnd: z.string().trim().regex(CHAT_TIME_PATTERN, "เวลาต้องอยู่ในรูปแบบ HH:mm"),
  })
  .strict()
  .superRefine((value, ctx) => {
    const start = parseChatTimeMinutes(value.chatStart);
    const end = parseChatTimeMinutes(value.chatEnd);
    if (start !== null && end !== null && start >= end) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["chatEnd"],
        message: "เวลาเริ่มเปิดรับแชทต้องน้อยกว่าเวลาปิดรับแชท",
      });
    }
    if (value.chatEnabled && value.chatDays.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["chatDays"],
        message: "กรุณาเลือกวันเปิดทำการอย่างน้อย 1 วันเมื่อเปิดใช้งานแชท",
      });
    }
  });

export type ChatHoursSettings = z.infer<typeof chatHoursSettingsSchema>;

/** สรุปวันและเวลาทำการแชทเป็นข้อความภาษาไทยสั้นสำหรับแสดงบนหน้าเลือกโหมด */
export function formatChatServiceHours(hours: ChatHoursSettings): string {
  const sortedDays = Array.from(
    new Set(hours.chatDays.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7)),
  ).sort((left, right) => left - right);

  if (!hours.chatEnabled || sortedDays.length === 0) {
    return "ปิดรับการเปิดห้องแชทชั่วคราว";
  }

  let dayText: string;
  const isContiguous = sortedDays.every(
    (day, index) => index === 0 || day === sortedDays[index - 1] + 1,
  );
  if (sortedDays.length === 7) {
    dayText = "ทุกวัน";
  } else if (isContiguous && sortedDays.length >= 2) {
    dayText = `${DAY_LABEL_BY_VALUE[sortedDays[0]]}–${DAY_LABEL_BY_VALUE[sortedDays[sortedDays.length - 1]]}`;
  } else {
    dayText = sortedDays.map((day) => DAY_LABEL_BY_VALUE[day]).join(", ");
  }

  return `${dayText} เวลา ${hours.chatStart}–${hours.chatEnd} น.`;
}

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
  hours?: ChatHoursSettings;
  open?: boolean;
  nextOpensAt?: string | null;
};
export type ConsultationCursor = { roomId: string; after: number } | { roomId: string; before: number };

/** ตรวจว่านิสิตรอผู้เชี่ยวชาญรับห้องนานเกิน 10 นาทีหรือยัง โดยยังรักษาคิวเดิมไว้ */
export function isLongConsultationWait(
  room: Pick<ConsultationRoom, "joined" | "createdAt"> | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!room || room.joined) return false;
  const createdMs = Date.parse(room.createdAt);
  if (Number.isNaN(createdMs)) return false;
  return nowMs - createdMs > CONSULTATION_LONG_WAIT_MS;
}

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
