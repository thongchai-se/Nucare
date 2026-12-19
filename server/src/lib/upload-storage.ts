import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, rename, unlink, writeFile } from "node:fs/promises";

/** ใช้ root เดียวกันกับ volume และชุดสำรองของเซิร์ฟเวอร์ */
export function uploadsRoot(): string {
  return path.resolve(process.env.UPLOADS_DIR?.trim() || path.join(process.cwd(), "uploads"));
}

/** ใช้ชื่อโฟลเดอร์ทึบแสงแทนรหัสบัญชีและชื่องาน */
export function uploadOwnerKey(id: string): string {
  return createHash("sha256").update(id).digest("hex").slice(0, 32);
}

export const uploadStamp = () => new Date().toISOString().slice(0, 10).replace(/-/g, "");
export const uploadSuffix = () => randomBytes(10).toString("hex");

/** เขียนไฟล์ชั่วคราวในโฟลเดอร์เดียวกันก่อนเปลี่ยนชื่อให้ผู้อ่านเห็นทั้งไฟล์ */
export async function writeUpload(file: string, contents: Buffer | string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${uploadSuffix()}.tmp`;
  try {
    await writeFile(temporary, contents, { flag: "wx", mode: 0o600 });
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}

/** ตรวจว่าข้อผิดพลาดเกิดจากไม่มีไฟล์โดยเฉพาะ */
export function isMissingUpload(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
}
