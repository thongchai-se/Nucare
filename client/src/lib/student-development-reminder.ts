export type ReminderDelivery = {
  inAppSentCount: number;
  emailSentCount: number;
  emailUnsentCount: number;
};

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
