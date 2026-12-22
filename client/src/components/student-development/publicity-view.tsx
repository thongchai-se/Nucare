"use client";

import { SiteMediaManager, type SiteMediaSlotOption } from "@/components/site-media/site-media-manager";

const slots: SiteMediaSlotOption[] = [
  { value: "HOME_HERO", label: "แบนเนอร์หน้าแรก", hint: "สไลด์ด้านบนหน้าแรก" },
  {
    value: "HOME_GALLERY",
    label: "พื้นที่กิจกรรม",
    hint: "ลากจัดเรียงได้ กิจกรรมที่เปิดแสดง 6 รายการแรกจะแสดงบนหน้าแรก",
  },
  { value: "HOME_VIDEO", label: "คลังวิดีโอ", hint: "เพิ่มและจัดหมวดหมู่คลิป YouTube" },
  { value: "STUDENT_ACTIVITY", label: "กิจกรรมหน้านักศึกษา", hint: "คารูเซลกิจกรรมหน้าแรกของนักศึกษา" },
];

export function PublicityView() {
  return (
    <SiteMediaManager
      apiBasePath="/api/student-development/site-media"
      slots={slots}
      heading="สื่อสาธารณะและกิจกรรมหน้านักศึกษา"
      description="จัดการรูปและคลิป YouTube ที่แสดงบนหน้าหลักและหน้านักศึกษา"
    />
  );
}
