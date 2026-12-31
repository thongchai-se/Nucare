import { z } from "zod";

export type MeetingChannel = "BOTH" | "IN_APP" | "EMAIL";

export const MEETING_CHANNEL_OPTIONS: ReadonlyArray<{ value: MeetingChannel; label: string }> = [
  { value: "BOTH", label: "ทั้งสองทาง" },
  { value: "IN_APP", label: "ในระบบ" },
  { value: "EMAIL", label: "อีเมล" },
];

/** นัดที่ยังมาไม่ถึงตามที่เซิร์ฟเวอร์ส่งให้งานพัฒนานักศึกษา */
export type StaffMeeting = {
  id: string;
  studentId: string;
  meetAt: string;
  place: string;
  channel: MeetingChannel;
  createdByName: string | null;
  canManage: boolean;
};

export type MeetingFormValues = { date: string; time: string; place: string; channel: MeetingChannel };

const meetingFormSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "เลือกวันที่"),
  time: z.string().regex(/^\d{2}:\d{2}$/, "เลือกเวลา"),
  place: z.string().trim().min(1, "ระบุสถานที่").max(200, "สถานที่ยาวเกิน 200 ตัวอักษร"),
  channel: z.enum(["BOTH", "IN_APP", "EMAIL"]),
});

/** แปลงค่าจากฟอร์มเป็นคำขอ วันเวลาที่กรอกถือเป็นเวลาไทยไม่ว่าเครื่องตั้งเขตเวลาใด */
export function toMeetingPayload(
  values: MeetingFormValues,
  now = new Date(),
): { ok: true; payload: { meetAt: string; place: string; channel: MeetingChannel } } | { ok: false; message: string } {
  const parsed = meetingFormSchema.safeParse(values);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const meetAt = new Date(`${parsed.data.date}T${parsed.data.time}:00+07:00`);
  if (Number.isNaN(meetAt.getTime())) return { ok: false, message: "วันที่ไม่ถูกต้อง" };
  if (meetAt <= now) return { ok: false, message: "เลือกวันและเวลาที่ยังมาไม่ถึง" };
  return { ok: true, payload: { meetAt: meetAt.toISOString(), place: parsed.data.place, channel: parsed.data.channel } };
}

const bangkokParts = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

/** ค่าช่องวันและเวลา (เวลาไทย) ของนัดเดิมหรือของตอนนี้ */
export function toBangkokDateTime(value: string | Date): { date: string; time: string } {
  const [date, time] = bangkokParts.format(new Date(value)).split(" ");
  return { date, time };
}

export const formatMeetingShort = (meetAt: string): string =>
  `${new Intl.DateTimeFormat("th-TH", {
    weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok",
  }).format(new Date(meetAt))} น.`;
