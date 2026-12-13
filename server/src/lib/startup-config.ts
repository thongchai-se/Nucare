import { assertFacultyAuthTransport } from "./auth-cookie";
import { assertEmailReadyForEnvironment } from "./email";
import { readEnv, requireEnv } from "./env";
import { assertChatReadyForEnvironment } from "./student-chat/provider";
import { readPilotFeatures } from "./pilot-features";

/** ตรวจการตั้งค่าก่อนเชื่อมฐานข้อมูล ใช้ร่วมกันระหว่าง API และ Docker preflight */
export function assertRequiredConfiguration(): void {
  const required = ["DATABASE_URL", "JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"];
  const missing = required.filter((name) => !readEnv(name));
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }

  if (process.env.NODE_ENV !== "production") {
    return;
  }

  const weak = ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"].filter(
    (name) => requireEnv(name).length < 32
  );
  if (weak.length > 0) {
    throw new Error(`Production JWT secrets must be at least 32 characters: ${weak.join(", ")}`);
  }

  assertFacultyAuthTransport();
  assertEmailReadyForEnvironment();
  if (readPilotFeatures().studentAiChatEnabled) assertChatReadyForEnvironment();
}
