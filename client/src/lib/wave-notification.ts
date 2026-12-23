import type { SurveyAudienceType } from "@/types/survey";

export type WaveNotifyResult = { notifiedCount?: number; emailedCount?: number };

/** บอกก่อนเปิดว่าใครจะได้รับแจ้งและเมื่อไร เพราะอีเมลที่ส่งแล้วเรียกคืนไม่ได้ */
export function describeSurveyOpening(
  { audienceType, startsAt }: { audienceType: SurveyAudienceType; startsAt: string },
  now = new Date(),
): string {
  const who = audienceType === "ALL_STUDENTS" ? "นักศึกษาทุกคน" : "นักศึกษาในกลุ่มเป้าหมาย";
  const told = startsAt && new Date(startsAt) > now ? `เมื่อถึงเวลาเปิด ${who}จะได้รับแจ้ง` : `${who}จะได้รับแจ้งทันที`;
  return `${told}ในแอป และทางอีเมลถ้าระบบเปิดส่งอีเมลไว้`;
}

/** สรุปว่าการเปิดรอบแจ้งนักศึกษาทางไหนบ้าง บอกตรง ๆ เมื่อระบบไม่ได้ส่งอีเมล */
export function describeWaveNotification({ notifiedCount = 0, emailedCount = 0 }: WaveNotifyResult): string {
  if (!notifiedCount) return "ไม่มีนักศึกษาที่ต้องแจ้งเพิ่ม";
  const inApp = `แจ้งในแอป ${notifiedCount.toLocaleString("th-TH")} คน`;
  return emailedCount
    ? `${inApp} และกำลังส่งอีเมล ${emailedCount.toLocaleString("th-TH")} คน`
    : `${inApp} ไม่ได้ส่งอีเมล นักศึกษาจะเห็นเมื่อเปิดเว็บ`;
}

/** หัวข้อที่เห็นทันทีโดยไม่ต้องกางรายละเอียด ว่าแจ้งไปทางไหน */
export function waveOpenedTitle({ notifiedCount = 0, emailedCount = 0 }: WaveNotifyResult): string {
  if (!notifiedCount) return "เปิดรอบแล้ว";
  return emailedCount ? "เปิดรอบแล้ว แจ้งในแอปและอีเมล" : "เปิดรอบแล้ว แจ้งในแอปเท่านั้น";
}
