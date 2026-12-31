export type ReminderDelivery = {
  inAppSentCount: number;
  emailSentCount: number;
  emailUnsentCount: number;
};

/** รหัสผู้รับเมื่อกรองรายชื่อด้วยชั้นปีหรือคำค้น ไม่ได้กรองคืน null เพื่อส่งถึงทุกคนที่ค้าง */
export function filteredReminderRecipients(
  students: { id: string }[], filter: { year: string; keyword: string },
): string[] | null {
  return filter.year !== "ALL" || filter.keyword.trim() ? students.map(({ id }) => id) : null;
}

/** ใส่ชื่อแบบไว้หน้าชื่อรอบ เพราะแบบต่างกันอาจใช้ชื่อรอบเดียวกัน */
export function formatRoundName({ surveyTitle, label }: { surveyTitle: string; label: string }): string {
  return `${surveyTitle} · ${label}`;
}

/** ข้อความตั้งต้นบอกเฉพาะแบบที่ผู้รับยังค้าง ถ้าผู้รับค้างต่างกันให้ส่งรายการว่างเพื่อใช้คำกลาง */
export function buildReminderMessage(rounds: string[]): string {
  const target = rounds.length ? ` ${rounds.map((name) => `“${name}”`).join(" และ ")}` : "ที่ยังค้างอยู่";
  return `ประกาศจากงานพัฒนานักศึกษา: กรุณาเข้าสู่ระบบ NuCare เพื่อทำแบบประเมิน${target} หากต้องการความช่วยเหลือสามารถติดต่อเจ้าหน้าที่ได้`;
}

/** แสดงผลแยกตามช่องทางและนับอีเมลเฉพาะที่ผู้ให้บริการรับเข้าส่งต่อ */
export function getReminderDeliveryFeedback({ inAppSentCount, emailSentCount, emailUnsentCount }: ReminderDelivery): {
  message: string;
  tone: "success" | "info" | "error";
} {
  const messages = [];
  if (inAppSentCount > 0) messages.push(`แจ้งในแอป ${inAppSentCount} ราย`);
  if (emailSentCount > 0) messages.push(`ผู้ให้บริการรับอีเมล ${emailSentCount} ฉบับ`);
  if (emailUnsentCount > 0) messages.push(`อีเมลไม่ได้ส่ง ${emailUnsentCount} ราย`);
  if (inAppSentCount === 0 && emailSentCount === 0) {
    return { message: messages.length ? messages.join(" · ") : "ไม่มีรายการที่ส่งได้", tone: "error" };
  }
  return { message: messages.join(" · "), tone: emailUnsentCount > 0 ? "info" : "success" };
}
