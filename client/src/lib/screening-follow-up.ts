type FollowUpItem = {
  followUp: "WAITING" | "ACKNOWLEDGED" | "FOLLOWED_UP";
  advisorName: string | null;
};

/** ป้ายการติดตามตามมุมมอง เจ้าหน้าที่ต้องเห็นว่าค้างที่อาจารย์หรือยังไม่มีอาจารย์ดูแล */
export function followUpLabel(item: FollowUpItem, viewer: "advisor" | "staff"): string {
  if (item.followUp === "FOLLOWED_UP") return "ติดตามแล้ว";
  if (viewer === "advisor") return item.followUp === "ACKNOWLEDGED" ? "รับทราบแล้ว ยังไม่ติดตาม" : "ยังไม่ติดตาม";
  if (!item.advisorName) return "ยังไม่มีผู้ติดตาม";
  return item.followUp === "ACKNOWLEDGED" ? "อาจารย์รับทราบ ยังไม่ติดตาม" : "อาจารย์ยังไม่รับทราบ";
}
