type FollowUpItem = {
  followUp: "WAITING" | "ACKNOWLEDGED" | "FOLLOWED_UP";
  advisorName: string | null;
  riskLevel?: "high" | "medium" | "normal";
};

type ContactItem = FollowUpItem & {
  riskLevel: "high" | "medium" | "normal";
  urgent: boolean;
  helpRequest: string | null;
};

/** ต้องติดต่อก่อน = ยังไม่มีใครติดตาม และมีคำตอบเร่งด่วน ขอความช่วยเหลือ หรือเสี่ยงสูง */
export function needsContactFirst(item: ContactItem): boolean {
  return item.followUp !== "FOLLOWED_UP" && (item.urgent || Boolean(item.helpRequest) || item.riskLevel === "high");
}

/** เหตุผลสั้น ๆ ที่ต้องติดต่อ เรียงจากเร่งด่วนที่สุด */
export function contactReason(item: ContactItem): string {
  return [
    item.urgent ? "มีคำตอบที่ต้องติดต่อโดยเร็ว" : "",
    item.helpRequest ? "ขอความช่วยเหลือ" : "",
    item.riskLevel === "high" ? "เสี่ยงสูง" : "",
  ].filter(Boolean).join(" · ");
}

/** ป้ายการติดตามตามมุมมอง เจ้าหน้าที่ต้องเห็นว่าค้างที่อาจารย์หรือยังไม่มีอาจารย์ดูแล */
export function followUpLabel(item: FollowUpItem, viewer: "advisor" | "staff"): string {
  if (item.followUp === "FOLLOWED_UP") return "ติดตามแล้ว";
  if (viewer === "advisor") return item.followUp === "ACKNOWLEDGED" ? "รับเรื่องแล้ว ยังไม่ติดตาม" : "ยังไม่ติดตาม";
  // ผลปกติที่ขอความช่วยเหลือแจ้งเฉพาะงานพัฒนานักศึกษา อาจารย์จึงไม่ได้รับเรื่องนี้
  if (!item.advisorName || item.riskLevel === "normal") return "ยังไม่มีผู้ติดตาม";
  return item.followUp === "ACKNOWLEDGED" ? "อาจารย์รับทราบ ยังไม่ติดตาม" : "อาจารย์ยังไม่รับทราบ";
}
