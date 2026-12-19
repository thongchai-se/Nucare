export const PUBLIC_NAV_ITEMS = [
  { href: "/", label: "หน้าแรก" },
  { href: "/activities", label: "พื้นที่กิจกรรม" },
  { href: "/videos", label: "คลังวิดีโอ" },
] as const;

export const PUBLIC_NAV_LABELS = {
  login: "เข้าสู่ระบบ",
  assessment: "ทำแบบประเมิน",
  dashboard: "ไปที่แดชบอร์ด",
  logout: "ออกจากระบบ",
} as const;
