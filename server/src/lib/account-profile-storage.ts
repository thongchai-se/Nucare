import { readFile, rm, unlink } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { isMissingUpload, uploadOwnerKey, uploadsRoot, uploadStamp, uploadSuffix, writeUpload } from "./upload-storage";
import { sanitizeMediaHref, type ParsedDataImage } from "./site-media";

const route = "/api/auth/profile/avatar/";
const revisionPattern = /^(\d{8}-[a-f0-9]{20})$/;
const filePattern = /^avatar-\d{8}-[a-f0-9]{20}\.(jpg|png|webp)$/;
const metadataSchema = z.strictObject({
  phone: z.string().regex(/^0\d{8,9}$/).nullable(),
  file: z.string().regex(filePattern).nullable(),
  legacyImage: z.string().max(2048).nullable(),
});

type ProfileMetadata = z.infer<typeof metadataSchema>;
const profileDirectory = (id: string) => path.join(uploadsRoot(), "profiles", uploadOwnerKey(id));
const metadataFile = (id: string, revision: string) => path.join(profileDirectory(id), `profile-${revision}.json`);

/** ลบรูปและ metadata ทุกรุ่นในโฟลเดอร์เจ้าของบัญชีเท่านั้น */
export async function deleteAccountProfileFiles(ownerKey: string): Promise<void> {
  if (!/^[a-f0-9]{32}$/.test(ownerKey)) throw new Error("Invalid profile owner key");
  const root = path.resolve(uploadsRoot(), "profiles");
  const directory = path.resolve(root, ownerKey);
  if (path.dirname(directory) !== root) throw new Error("Invalid profile directory");
  await rm(directory, { recursive: true, force: true });
}

function profileRevision(id: string, image: string | null): string | null {
  const prefix = `${route}${encodeURIComponent(id)}?v=`;
  if (!image?.startsWith(prefix)) return null;
  return revisionPattern.exec(image.slice(prefix.length).replace(/&empty=1$/, ""))?.[1] ?? null;
}

/** ซ่อนตัวชี้โปรไฟล์ที่เก็บเบอร์อย่างเดียวจากอวตาร์ของแอป */
export function displayAccountImage(id: string, image: string | null): string | null {
  return image?.endsWith("&empty=1") && profileRevision(id, image) ? null : image;
}

/** อ่านเบอร์ที่อนุญาตให้แชร์และชื่อไฟล์รูปของรุ่นที่บันทึกสำเร็จ */
export async function readAccountProfileMetadata(id: string, image: string | null): Promise<ProfileMetadata> {
  const revision = profileRevision(id, image);
  if (!revision) {
    return { phone: null, file: null, legacyImage: image?.startsWith(route) ? null : sanitizeMediaHref(image) };
  }
  try {
    const raw = await readFile(metadataFile(id, revision), "utf8");
    return metadataSchema.parse(JSON.parse(raw));
  } catch (error) {
    if (!isMissingUpload(error)) throw error;
    return { phone: null, file: null, legacyImage: null };
  }
}

/** เตรียมรูปและข้อมูลในดิสก์ก่อนเผยแพร่ตัวชี้ผ่าน User.image */
export async function stageAccountProfile(id: string, previous: ProfileMetadata, changes: {
  phone?: string | null;
  image?: ParsedDataImage | null;
}) {
  const revision = `${uploadStamp()}-${uploadSuffix()}`;
  const createdFile = changes.image ? `avatar-${revision}.${changes.image.extension}` : null;
  const metadata = {
    phone: changes.phone === undefined ? previous.phone : changes.phone,
    file: changes.image === undefined ? previous.file : createdFile,
    legacyImage: changes.image === undefined ? previous.legacyImage : null,
  };
  if (changes.image && createdFile) {
    await writeUpload(path.join(profileDirectory(id), createdFile), changes.image.buffer);
  }
  if (!metadata.phone && !metadata.file && !metadata.legacyImage) {
    return { reference: null, metadata };
  }
  try {
    await writeUpload(metadataFile(id, revision), JSON.stringify(metadata));
  } catch (error) {
    if (createdFile) await unlink(path.join(profileDirectory(id), createdFile)).catch(() => undefined);
    throw error;
  }
  return {
    reference: `${route}${encodeURIComponent(id)}?v=${revision}${metadata.file || metadata.legacyImage ? "" : "&empty=1"}`,
    metadata,
  };
}

/** ล้างรุ่นที่ไม่ถูกอ้างถึงหลังบันทึกตัวชี้ใหม่แล้ว */
export async function retireAccountProfile(id: string, reference: string | null, file: string | null, keepFile: string | null): Promise<void> {
  const revision = profileRevision(id, reference);
  if (!revision) return;
  await unlink(metadataFile(id, revision)).catch(() => undefined);
  if (file && file !== keepFile) await unlink(path.join(profileDirectory(id), file)).catch(() => undefined);
}

/** อ่านไฟล์ใต้โฟลเดอร์เจ้าของจากชื่อที่ได้จาก metadata ที่ตรวจแล้ว */
export async function readAccountAvatarFile(id: string, file: string): Promise<Buffer | null> {
  try {
    return await readFile(path.join(profileDirectory(id), file));
  } catch (error) {
    if (!isMissingUpload(error)) throw error;
    return null;
  }
}
