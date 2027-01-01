export type TalkProgress = "BETTER" | "SAME" | "WORSE";

export const TALK_PROGRESS: readonly { value: TalkProgress; label: string; text: string }[] = [
  { value: "BETTER", label: "ดีขึ้น", text: "อาการดีขึ้น" },
  { value: "SAME", label: "เหมือนเดิม", text: "อาการเหมือนเดิม" },
  { value: "WORSE", label: "แย่ลง", text: "อาการแย่ลง" },
];
export const talkProgressText = (progress: TalkProgress | null | undefined): string =>
  TALK_PROGRESS.find(({ value }) => value === progress)?.text ?? "";

export type FollowUpDays = 7 | 14 | 30;
export const FOLLOW_UP_CHOICES: readonly { days: FollowUpDays; label: string }[] = [
  { days: 7, label: "1 สัปดาห์" }, { days: 14, label: "2 สัปดาห์" }, { days: 30, label: "1 เดือน" },
];

/** สิ่งที่อาจารย์ทำต่อหลังคุย นัดพบและส่งต่อเปิดฟอร์มถัดไปให้ */
export type AfterTalk = "FOLLOW_UP" | "APPOINTMENT" | "REFER" | "DONE";
export const AFTER_TALK: readonly { value: AfterTalk; label: string; hint: string; submit: string }[] = [
  { value: "FOLLOW_UP", label: "ติดตามอีกครั้ง", hint: "ระบบเตือนเมื่อถึงวัน", submit: "บันทึก" },
  { value: "APPOINTMENT", label: "นัดพบ", hint: "เลือกวันเวลาในขั้นต่อไป", submit: "บันทึกและเลือกเวลานัด" },
  { value: "REFER", label: "ส่งต่อ", hint: "ให้ทีมอื่นดูแลต่อ", submit: "บันทึกและส่งต่อ" },
  { value: "DONE", label: "ไม่ต้องติดตามแล้ว", hint: "ไม่มีเรื่องน่าห่วง", submit: "บันทึก" },
];

/** นัดพบและส่งต่อตั้งวันสำรองไว้ 7 วัน ถ้าปิดฟอร์มถัดไปกลางทาง นักศึกษาจะไม่หลุดจากการติดตาม */
export const followUpDaysOf = (next: AfterTalk, chosen: FollowUpDays): FollowUpDays | undefined =>
  next === "DONE" ? undefined : next === "FOLLOW_UP" ? chosen : 7;

/** นัดที่กำลังบันทึกผล ใช้เติมช่องทางและวันที่ให้ อาจารย์จึงไม่ต้องกรอกซ้ำ */
export type RecordedAppointment = { requestId: string; when: string; date: string; contactType: "พบตัว" | "โทรศัพท์" | "ออนไลน์"; past: boolean };

const CONTACT_BY_CHANNEL: Record<string, RecordedAppointment["contactType"]> = { IN_PERSON: "พบตัว", PHONE: "โทรศัพท์", ONLINE: "ออนไลน์", MESSAGE: "ออนไลน์" };

/** นัดที่ยังไม่ถึงเวลาใช้วันนี้เป็นวันที่คุย เพราะคุยกันก่อนนัด */
export function recordedAppointment(
  request: { id: string; scheduledAt: string | null; preferredChannel: string } | undefined, now: Date, format: (value: string) => string,
): RecordedAppointment | undefined {
  if (!request?.scheduledAt) return undefined;
  const past = Date.parse(request.scheduledAt) <= now.getTime();
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(past ? new Date(request.scheduledAt) : now);
  return { requestId: request.id, when: format(request.scheduledAt), date, contactType: CONTACT_BY_CHANNEL[request.preferredChannel] ?? "พบตัว", past };
}
