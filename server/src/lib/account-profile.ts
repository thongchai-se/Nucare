import { Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { buildUserHasRoleWhere, getAssignedRoles } from "./roles";
import { parseImageDataUrl } from "./site-media";
import { normalizeStudentPhoneInput } from "./student-contact-phones";

const profileRoles = [Role.STUDENT, Role.EXECUTIVE, Role.STUDENT_DEVELOPMENT, Role.MENTAL_HEALTH, Role.ADVISOR];

/** บัญชีที่มีโปรไฟล์: นักศึกษาหรือบุคลากรที่มีบทบาทอื่นนอกจากแอดมินอย่างน้อยหนึ่งบทบาท */
export const accountProfileWhere = {
  isActive: true,
  OR: profileRoles.map(buildUserHasRoleWhere),
} satisfies Prisma.UserWhereInput;

/** ปฏิเสธเฉพาะบัญชีที่เป็นแอดมินอย่างเดียว บัญชีหลายบทบาทยังแก้โปรไฟล์ของตัวเองได้ */
export function canManageAccountProfile(viewer: { role: Role; roles?: readonly Role[] | null }): boolean {
  return getAssignedRoles({ role: viewer.role, additionalRoles: viewer.roles }).some((role) => role !== Role.ADMIN);
}

/** ห้องพักอาจารย์ ใช้เกณฑ์เดียวกันทั้งโปรไฟล์ ฟอร์มแอดมิน และไฟล์นำเข้า */
export const officeRoomSchema = z.string().trim().max(120);

const maxAvatarBytes = 256 * 1024;
const profileUpdateSchema = z.strictObject({
  phone: z.string().trim().max(32).regex(/^[0-9()\s-]*$/u).optional(),
  officeRoom: officeRoomSchema.optional(),
  imageDataUrl: z.string().max(4 * Math.ceil(maxAvatarBytes / 3) + 32).nullable().optional(),
}).refine((value) => Object.values(value).some((field) => field !== undefined));

/** ตรวจเบอร์ ห้องพัก และรูปโปรไฟล์ ชื่อบัญชีแก้ได้ในระบบจัดการผู้ใช้ของแอดมิน */
export function parseAccountProfileUpdate(input: unknown) {
  const parsed = profileUpdateSchema.safeParse(input);
  if (!parsed.success) {
    const deniedName = parsed.error.issues.some((issue) => issue.code === "unrecognized_keys" && issue.keys.includes("name"));
    return { ok: false, message: deniedName ? "ติดต่อผู้ดูแลระบบเพื่อแก้ไขชื่อ" : "ตรวจเบอร์โทร ห้องพัก หรือขนาดรูปโปรไฟล์อีกครั้ง" } as const;
  }
  const { phone, officeRoom, imageDataUrl } = parsed.data;
  let normalizedPhone: string | null | undefined;
  try {
    normalizedPhone = phone === undefined ? undefined : normalizeStudentPhoneInput(phone, "เบอร์โทร");
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "เบอร์โทรไม่ถูกต้อง" } as const;
  }
  const image = typeof imageDataUrl === "string" ? parseImageDataUrl(imageDataUrl) : imageDataUrl;
  if (image && ("error" in image || image.buffer.length > maxAvatarBytes)) {
    return { ok: false, message: "ใช้รูป JPG, PNG หรือ WebP ขนาดไม่เกิน 256 KB" } as const;
  }
  return { ok: true, phone: normalizedPhone, officeRoom: officeRoom === undefined ? undefined : officeRoom || null, image } as const;
}

/** อนุญาตให้เจ้าของเห็นรูปตนเองและนิสิตเห็นรูปผู้ให้คำปรึกษาที่เลือกได้ */
export function profileAvatarAccessWhere(viewerId: string, isStudent: boolean): Prisma.UserWhereInput {
  return {
    AND: [
      accountProfileWhere,
      {
        OR: [
          { id: viewerId },
          ...(isStudent ? [
            { ...buildUserHasRoleWhere(Role.MENTAL_HEALTH) },
            {
              AND: [
                buildUserHasRoleWhere(Role.ADVISOR),
                { advisorAssignments: { some: { studentId: viewerId, isActive: true } } },
              ],
            },
          ] : []),
        ],
      },
    ],
  };
}
