export type WaveNotifyResult = { notifiedCount?: number; emailedCount?: number };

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
