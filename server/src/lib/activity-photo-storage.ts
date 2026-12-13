import { createHash } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import type { ParsedDataImage } from "./site-media";
import { isMissingUpload, uploadOwnerKey, uploadsRoot, writeUpload } from "./upload-storage";

export const activityPhotoFileSelect = { id: true, activityId: true, digest: true, mime: true } as const;
type ActivityPhotoFile = Prisma.ActivityPhotoGetPayload<{ select: typeof activityPhotoFileSelect }>;
const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

function activityPhotoFile(photo: ActivityPhotoFile): string {
  const extension = extensions[photo.mime];
  if (!extension || !/^[a-f0-9]{64}$/.test(photo.digest) || !Number.isSafeInteger(photo.id) || photo.id < 1) {
    throw new Error("Invalid stored activity photo");
  }
  return path.join(uploadsRoot(), "activity-photos", uploadOwnerKey(photo.activityId), `activity-${photo.id}-${photo.digest.slice(0, 16)}.${extension}`);
}

/** บันทึกไฟล์ใหม่ก่อน commit รายการรูป ส่วนรูปเดิมที่เก็บในฐานยังอ่านได้ */
export async function storeActivityPhoto(tx: Prisma.TransactionClient, activityId: string, image: ParsedDataImage) {
  const digest = createHash("sha256").update(image.buffer).digest("hex");
  const where = { activityId_digest: { activityId, digest } };
  const existing = await tx.activityPhoto.findUnique({ where, select: { ...activityPhotoFileSelect, content: true } });
  if (existing) {
    if (existing.content.length === 0) await writeUpload(activityPhotoFile(existing), image.buffer);
    return { id: existing.id, created: false };
  }
  const photo = await tx.activityPhoto.upsert({
    where,
    create: { activityId, digest, mime: image.mime, content: new Uint8Array() },
    update: {},
    select: activityPhotoFileSelect,
  });
  await writeUpload(activityPhotoFile(photo), image.buffer);
  return { id: photo.id, created: true };
}

/** อ่านรูปใหม่จากดิสก์ และรองรับข้อมูลไบนารีจากรูปที่อัปโหลดไว้เดิม */
export async function readActivityPhoto(photo: ActivityPhotoFile & { content: Uint8Array }): Promise<Buffer | null> {
  if (photo.content.length > 0) return Buffer.from(photo.content);
  try {
    return await readFile(activityPhotoFile(photo));
  } catch (error) {
    if (!isMissingUpload(error)) throw error;
    return null;
  }
}

/** ล้างไฟล์ของรูปที่ลบจากฐานเรียบร้อยแล้ว */
export async function deleteActivityPhotoFile(photo: ActivityPhotoFile): Promise<void> {
  await unlink(activityPhotoFile(photo)).catch(() => undefined);
}
