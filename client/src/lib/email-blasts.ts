import { z } from "zod";
import { UI_STATUS_ACTIVE, UI_STATUS_DANGER, UI_STATUS_DONE, UI_STATUS_PENDING } from "@/lib/ui-classes";

export const EMAIL_BLASTS_URL = "/api/admin/email-blasts";

export const EMAIL_AUDIENCES = [
  { value: "everyone", label: "ทุกคนในระบบ" },
  { value: "students", label: "นักศึกษาทุกชั้นปี" },
  ...[1, 2, 3, 4, 5, 6, 7].map((year) => ({ value: `year-${year}`, label: `นักศึกษาชั้นปีที่ ${year}` })),
  { value: "staff", label: "อาจารย์และบุคลากร" },
];

export type EmailBlast = {
  id: string;
  subject: string;
  body: string;
  audience: string;
  status: "SENDING" | "COMPLETED" | "STALLED";
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  createdAt: string;
  actorName: string | null;
};
export type EmailBlastPage = { emailEnabled: boolean; total: number; page: number; pageSize: number; blasts: EmailBlast[] };

export const emailBlastDraftSchema = z.object({
  audience: z.string().min(1, "กรุณาเลือกผู้รับ"),
  subject: z.string().trim().min(1, "กรุณาใส่หัวข้ออีเมล").max(150, "หัวข้อยาวได้ไม่เกิน 150 ตัวอักษร"),
  body: z.string().trim().min(1, "กรุณาใส่ข้อความ").max(5000, "ข้อความยาวได้ไม่เกิน 5,000 ตัวอักษร"),
});

export const emailAudienceLabel = (value: string): string =>
  EMAIL_AUDIENCES.find((audience) => audience.value === value)?.label ?? value;

/** สรุปผลส่งเป็นป้ายเดียว รอบที่จบแต่ส่งไม่ถึงบางคนต้องเห็นชัดว่าไม่ครบ */
export function emailBlastBadge(blast: Pick<EmailBlast, "status" | "failedCount">): { label: string; className: string } {
  if (blast.status === "SENDING") return { label: "กำลังส่ง", className: UI_STATUS_ACTIVE };
  if (blast.status === "STALLED") return { label: "หยุดกลางคัน", className: UI_STATUS_DANGER };
  return blast.failedCount
    ? { label: "ส่งไม่ครบ", className: UI_STATUS_PENDING }
    : { label: "ส่งแล้ว", className: UI_STATUS_DONE };
}
