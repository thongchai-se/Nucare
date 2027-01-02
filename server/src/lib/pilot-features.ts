import type { RequestHandler } from "express";
import { runtimeEnv } from "./runtime-settings";

/** ปิดฟังก์ชันข้อมูลอ่อนไหวเป็นค่าเริ่มต้นใน production จนกว่าจะเปิดอย่างชัดเจน */
export function readPilotFeatures(env: NodeJS.ProcessEnv = runtimeEnv()) {
  const enabled = (value: string | undefined) =>
    value === undefined ? env.NODE_ENV !== "production" : value.trim().toLowerCase() === "true";
  return {
    executiveDetailsEnabled: enabled(env.EXECUTIVE_DETAILS_ENABLED),
    studentAiChatEnabled: enabled(env.STUDENT_AI_CHAT_ENABLED),
  };
}

/** คุมการเข้าถึงที่ API แม้ผู้ใช้เปิดหน้าจาก URL เดิม */
export function requirePilotFeature(feature: keyof ReturnType<typeof readPilotFeatures>): RequestHandler {
  return (_req, res, next) => {
    if (!readPilotFeatures()[feature]) {
      res.status(403).json({ code: "FEATURE_DISABLED", message: "ฟังก์ชันนี้ยังไม่เปิดใช้งาน" });
      return;
    }
    next();
  };
}
