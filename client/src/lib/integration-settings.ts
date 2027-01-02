import { z } from "zod";

export type LoginMethods = { password: boolean; sso: boolean };
export type IntegrationSettings = {
  /** forced คือเซิร์ฟเวอร์บังคับวิธีเข้าไว้ หน้าเว็บแก้ไม่ได้ */
  login: LoginMethods & { forced: boolean };
  sso: {
    issuerUrl: string; clientId: string; clientSecretSet: boolean; scopes: string; emailClaim: string; studentIdClaim: string;
    employeeIdClaim: string; allowedEmailDomains: string; trustEmail: boolean; redirectUri: string;
  };
  email: {
    provider: "disabled" | "smtp" | "http"; host: string; port: number; secure: boolean; user: string; from: string; passwordSet: boolean;
    url: string; httpFrom: string; tokenSet: boolean;
  };
  ai: { enabled: boolean; apiKeySet: boolean; baseUrl: string; model: string; models: string[] };
};

export type SsoForm = Omit<IntegrationSettings["sso"], "clientSecretSet" | "redirectUri"> & { clientSecret: string };
export type EmailForm = {
  provider: IntegrationSettings["email"]["provider"]; host: string; port: string; secure: boolean; user: string; password: string; from: string;
  url: string; token: string; httpFrom: string;
};

export type AiForm = Pick<IntegrationSettings["ai"], "baseUrl" | "model"> & { apiKey: string };

/** ค่าของ KKU SSO ที่เติมให้ก่อนเมื่อยังไม่เคยตั้ง เหลือให้กรอกเพียง Client ID กับ Client Secret */
const KKU_SSO = { issuerUrl: "https://oauth.kku.ac.th", scopes: "openid email profile kku.account", studentIdClaim: "kku_cn", employeeIdClaim: "kku_cn" };

export function toSsoForm({ issuerUrl, clientId, scopes, emailClaim, studentIdClaim, employeeIdClaim, allowedEmailDomains, trustEmail }: IntegrationSettings["sso"]): SsoForm {
  const saved = { issuerUrl, clientId, scopes, emailClaim, studentIdClaim, employeeIdClaim, allowedEmailDomains, trustEmail, clientSecret: "" };
  return issuerUrl || clientId ? saved : { ...saved, ...KKU_SSO };
}

export const toEmailForm = ({ provider, host, port, secure, user, from, url, httpFrom }: IntegrationSettings["email"]): EmailForm =>
  ({ provider, host, port: String(port), secure, user, from, url, httpFrom, password: "", token: "" });

const filled = (message: string) => z.string().trim().min(1, message);
/** ช่องรหัสลับที่เว้นว่างแปลว่าใช้ค่าเดิม จึงไม่ส่งไป */
const secret = (isSet: boolean, message: string) => z.string().trim().refine((value) => Boolean(value) || isSet, message).transform((value) => value || undefined);
const address = z.string().trim().regex(/^https?:\/\/[^/\s]+/, "ที่อยู่ต้องขึ้นต้นด้วย https://");

/** ตรวจค่าที่ผู้ดูแลกรอก เซิร์ฟเวอร์ตรวจซ้ำอีกครั้งก่อนบันทึก */
export const parseSsoForm = (form: SsoForm, clientSecretSet: boolean) => z.object({
  issuerUrl: address, clientId: filled("กรอก Client ID"), clientSecret: secret(clientSecretSet, "กรอก Client Secret"),
  scopes: z.string().trim().refine((value) => value.split(/\s+/).includes("openid"), "Scopes ต้องมี openid"),
  emailClaim: filled("กรอกชื่อฟิลด์อีเมล"), studentIdClaim: z.string().trim(), employeeIdClaim: z.string().trim(),
  allowedEmailDomains: z.string().trim(), trustEmail: z.boolean(),
}).safeParse(form);

export const toAiForm = ({ baseUrl, model }: IntegrationSettings["ai"]): AiForm => ({ baseUrl, model, apiKey: "" });

/** ปิดแชทอยู่บันทึกโดยยังไม่มี key ได้ แต่เปิดต้องมี key */
export const parseAiForm = (form: AiForm, enabled: boolean, apiKeySet: boolean) => z.object({
  enabled: z.boolean(), apiKey: secret(apiKeySet || !enabled, "กรอก API key ก่อนเปิดใช้"), baseUrl: address, model: filled("เลือกโมเดล"),
}).safeParse({ ...form, enabled });

export function parseEmailForm(form: EmailForm, { passwordSet, tokenSet }: Pick<IntegrationSettings["email"], "passwordSet" | "tokenSet">) {
  if (form.provider === "disabled") return z.object({ provider: z.literal("disabled") }).safeParse(form);
  if (form.provider === "http") {
    return z.object({
      provider: z.literal("http"), url: address, token: secret(true, ""), from: z.string().trim(),
    }).safeParse({ ...form, from: form.httpFrom, tokenSet });
  }
  return z.object({
    provider: z.literal("smtp"), host: filled("กรอกที่อยู่เซิร์ฟเวอร์อีเมล"),
    port: z.string().trim().regex(/^\d{1,5}$/, "พอร์ตต้องเป็นตัวเลข").transform(Number).refine((value) => value >= 1 && value <= 65_535, "พอร์ตไม่ถูกต้อง"),
    secure: z.boolean(), user: filled("กรอกชื่อผู้ใช้"), password: secret(passwordSet, "กรอกรหัสผ่านอีเมล"), from: filled("กรอกอีเมลผู้ส่ง"),
  }).safeParse(form);
}
