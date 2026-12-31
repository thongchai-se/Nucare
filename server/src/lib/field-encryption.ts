import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readEnv } from "./env";

const PREFIX = "enc:v1:";
const KEY_ID = /^[a-zA-Z0-9_-]+$/;
const IV_BYTES = 12;
const TAG_BYTES = 16;
let warned = false;

/** ระบุข้อมูลที่มีรูปแบบเข้ารหัสแล้วสำหรับงาน backfill */
export function isEncryptedField(value: string): boolean {
  return value.startsWith(PREFIX);
}

function decodeBase64(value: string): Buffer {
  const decoded = Buffer.from(value, "base64");
  if (decoded.toString("base64") !== value) throw new Error("Invalid base64");
  return decoded;
}

/** ตรวจ keyring และใช้กุญแจตัวแรกเขียน โดยเก็บกุญแจเดิมไว้อ่าน */
export function createFieldEncryption(rawKeys: string | undefined, required = false) {
  const keys = new Map<string, Buffer>();
  if (rawKeys?.trim()) {
    for (const entry of rawKeys.split(",")) {
      const [id, encoded, extra] = entry.trim().split(":");
      try {
        if (!KEY_ID.test(id) || !encoded || extra !== undefined || keys.has(id)) throw new Error();
        const key = decodeBase64(encoded);
        if (key.length !== 32) throw new Error();
        keys.set(id, key);
      } catch {
        throw new Error("FIELD_ENCRYPTION_KEYS must list unique keyId:base64 entries with 32-byte keys");
      }
    }
  }

  const active = keys.entries().next().value;
  if (!active && required) {
    throw new Error("FIELD_ENCRYPTION_KEYS or FIELD_ENCRYPTION_KEYS_FILE is required");
  }
  if (!active && !warned) {
    warned = true;
    console.warn("FIELD_ENCRYPTION_KEYS is missing; sensitive text writes use plaintext");
  }

  return {
    /** ไม่มีกุญแจจะเก็บเป็นข้อความเดิม ใช้ได้เฉพาะเครื่องพัฒนา */
    enabled: Boolean(active),

    encrypt<T extends string | null | undefined>(value: T): string | Extract<T, null | undefined> {
      if (value == null || !active) return value as string | Extract<T, null | undefined>;
      const [id, key] = active;
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
      const header = `${PREFIX}${id}`;
      cipher.setAAD(Buffer.from(header));
      const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
      return `${header}:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${data.toString("base64")}`;
    },

    decrypt<T extends string | null | undefined>(value: T): string | Extract<T, null | undefined> {
      if (value == null || !isEncryptedField(value)) return value as string | Extract<T, null | undefined>;
      const [id, encodedIv, encodedTag, encodedData, extra] = value.slice(PREFIX.length).split(":");
      const key = keys.get(id);
      if (!key) throw new Error("No field encryption key for encrypted value");
      try {
        if (encodedData === undefined || extra !== undefined) throw new Error();
        const iv = decodeBase64(encodedIv);
        const tag = decodeBase64(encodedTag);
        if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new Error();
        const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
        decipher.setAAD(Buffer.from(`${PREFIX}${id}`));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(decodeBase64(encodedData)), decipher.final()]).toString("utf8");
      } catch {
        throw new Error("Invalid or tampered encrypted field");
      }
    },
  };
}

let cached: {
  raw: string | undefined;
  required: boolean;
  encryption: ReturnType<typeof createFieldEncryption>;
} | undefined;

/** ใช้ env loader เดิมเพื่อรองรับไฟล์ secret และตรวจตั้งแต่เริ่มแอป */
export function getFieldEncryption(required = process.env.NODE_ENV === "production") {
  const raw = readEnv("FIELD_ENCRYPTION_KEYS");
  if (!cached || cached.raw !== raw || cached.required !== required) {
    cached = { raw, required, encryption: createFieldEncryption(raw, required) };
  }
  return cached.encryption;
}
