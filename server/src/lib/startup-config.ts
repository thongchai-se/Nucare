import { createHash } from "node:crypto";
import { assertFacultyAuthTransport } from "./auth-cookie";
import { assertEmailReadyForEnvironment } from "./email";
import { readEnv, requireEnv } from "./env";
import { getFieldEncryption } from "./field-encryption";
import { assertSsoReadyForEnvironment } from "./sso";
import { assertChatReadyForEnvironment } from "./student-chat/provider";
import { readPilotFeatures } from "./pilot-features";

const JWT_SECRET_NAMES = ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"] as const;
// SHA-256 ของไฟล์ JWT ตัวอย่างใน secrets/examples/ หลังตัดช่องว่างหัวท้าย
const EXAMPLE_JWT_SECRET_HASHES = new Set([
  "09fd8ac725dfb269c74373cbdc3d707114e65c2246e3847a7d269353bf4ebe91",
  "f4f3a9214c75554e11527ee27f500e99d49d643383b1660b70ebed524ef49ff4",
]);
const JWT_PLACEHOLDER = /^(?:change[-_ ]?me|example|replace(?:[-_ ]?me)?|secret)$/i;
const EXAMPLE_SECRET_PATH = /(?:^|[\\/])examples[\\/]|\.example\.txt$/i;

/** ปฏิเสธ JWT และไฟล์ secret ตัวอย่างใน production โดยไม่แสดงค่าจริง */
function assertProductionSecrets(): void {
  for (const [name, value] of Object.entries(process.env)) {
    // Compose ส่ง path ของไฟล์บนโฮสต์แยกจาก path ที่ mount ใน container
    if (/_SECRET_FILE(?:_SOURCE)?$/.test(name) && EXAMPLE_SECRET_PATH.test(value?.trim() ?? "")) {
      const variable = name.replace(/_SOURCE$/, "");
      throw new Error(`${variable} ต้องชี้ไปที่ไฟล์จริง / Must not point to an example secret file`);
    }
  }

  const [access, refresh] = JWT_SECRET_NAMES.map((name) => {
    const secret = requireEnv(name);
    if (JWT_PLACEHOLDER.test(secret)) {
      throw new Error(`${name} ห้ามใช้ค่าชั่วคราว / Must not use a placeholder`);
    }
    if (secret.length < 32) {
      throw new Error(`${name} ต้องยาวอย่างน้อย 32 อักขระ / Must be at least 32 characters`);
    }
    if (EXAMPLE_JWT_SECRET_HASHES.has(createHash("sha256").update(secret).digest("hex"))) {
      throw new Error(`${name} ห้ามใช้ค่าจากไฟล์ตัวอย่าง / Must not use a published example secret`);
    }
    return secret;
  });

  if (access === refresh) {
    throw new Error("JWT_ACCESS_SECRET และ JWT_REFRESH_SECRET ต้องมีค่าต่างกัน / Must be different");
  }
}

/** ตรวจการตั้งค่าก่อนเชื่อมฐานข้อมูล ใช้ร่วมกันระหว่าง API และ Docker preflight */
export function assertRequiredConfiguration(): void {
  const required = ["DATABASE_URL", ...JWT_SECRET_NAMES];
  const missing = required.filter((name) => !readEnv(name));
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }

  assertSsoReadyForEnvironment();

  if (process.env.NODE_ENV !== "production") {
    getFieldEncryption();
    return;
  }

  assertProductionSecrets();
  getFieldEncryption();
  assertFacultyAuthTransport();
  assertEmailReadyForEnvironment();
  if (readPilotFeatures().studentAiChatEnabled) assertChatReadyForEnvironment();
}
