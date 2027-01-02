import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";
import { getRequestIpAddress } from "../lib/audit-log";
import { sendAppEmail } from "../lib/email";
import { resolveFormValidationMessage } from "../lib/http-error-message";
import {
  aiSettingsSchema, describeIntegrations, emailSettingsSchema, IntegrationError, loginMethodsSchema, saveAiSettings, saveEmailSettings,
  saveLoginMethods, saveSsoSettings, ssoSettingsSchema, testAi, testSso,
} from "../lib/integration-settings";
import { prisma } from "../lib/prisma";

const handle = (run: (req: Request, res: Response, userId: string) => Promise<void>) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    res.setHeader("Cache-Control", "private, no-store");
    try {
      await run(req, res, req.user!.userId);
    } catch (error) {
      if (error instanceof IntegrationError) res.status(error.status).json({ message: error.message });
      else next(error);
    }
  };

/** ตรวจข้อมูล บันทึก แล้วส่งค่าที่ใช้จริงกลับโดยไม่มีรหัสลับ */
const save = <Schema extends z.ZodTypeAny>(
  schema: Schema, write: (input: z.output<Schema>, actor: { actorUserId: string; ipAddress: string | null }) => Promise<void>,
) => handle(async (req, res, actorUserId) => {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    const fallback = issue && /[ก-๙]/.test(issue.message) ? issue.message : "กรุณาตรวจค่าที่กรอกให้ครบและถูกต้อง";
    throw new IntegrationError(400, resolveFormValidationMessage(parsed.error.issues, fallback));
  }
  await write(parsed.data, { actorUserId, ipAddress: getRequestIpAddress(req) });
  res.json(describeIntegrations());
});

export const getIntegrations = handle(async (_req, res) => { res.json(describeIntegrations()); });
export const putLoginMethods = save(loginMethodsSchema, saveLoginMethods);
export const putSsoSettings = save(ssoSettingsSchema, saveSsoSettings);
export const putEmailSettings = save(emailSettingsSchema, saveEmailSettings);
export const putAiSettings = save(aiSettingsSchema, saveAiSettings);

export const postTestSso = handle(async (_req, res) => {
  await testSso();
  res.json({ message: "ติดต่อ KKU SSO ได้" });
});

export const postTestAi = handle(async (_req, res) => {
  await testAi();
  res.json({ message: "KKU AI ตอบกลับแล้ว" });
});

/** ส่งอีเมลทดสอบถึงผู้ดูแลที่กดเท่านั้น ไม่รับปลายทางจากคำขอ */
export const postTestEmail = handle(async (_req, res, userId) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
  if (!user.email) throw new IntegrationError(409, "บัญชีของคุณยังไม่มีอีเมล");
  const result = await sendAppEmail({
    to: user.email, subject: "[NUCare] ทดสอบการส่งอีเมล", text: "ระบบส่งอีเมลได้แล้ว อีเมลนี้ส่งจากปุ่มทดสอบในหน้าตั้งค่า",
  });
  if (result.skipped) throw new IntegrationError(409, "ยังไม่ได้เปิดการส่งอีเมล บันทึกค่าก่อนทดสอบ");
  if (!result.ok) throw new IntegrationError(502, "ส่งอีเมลไม่สำเร็จ ตรวจที่อยู่เซิร์ฟเวอร์ ชื่อผู้ใช้ และรหัสผ่าน");
  res.json({ message: `ส่งอีเมลทดสอบไปที่ ${user.email} แล้ว` });
});
