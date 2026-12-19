import api from "@/lib/axios";

/** ใช้ API origin เดียวกับ session สำหรับรูปโปรไฟล์ที่ต้องยืนยันตัวตน */
export function resolveAccountAvatarUrl(image: string): string {
  return image.startsWith("/api/auth/profile/avatar/") ? api.getUri({ url: image }) : image;
}
