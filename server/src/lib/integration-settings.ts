import { Role } from "@prisma/client";
import { z } from "zod";
import { writeAuditLog } from "./audit-log";
import { resolveEmailProviderKind, parseSmtpPort, parseSmtpSecure, readSmtpPassword } from "./email";
import { getFieldEncryption } from "./field-encryption";
import { readPilotFeatures } from "./pilot-features";
import { prisma } from "./prisma";
import { getPrimaryClientOrigin } from "./request-origin";
import { buildUserHasRoleWhere } from "./roles";
import { readSetting, reloadRuntimeSettings, runtimeEnv, type RuntimeSettingKey } from "./runtime-settings";
import { checkSsoProvider, getLoginMode, getLoginOptions, isHttps, isLoginModeForced, redirectUri, SsoError } from "./sso";
import { KKU_SAFE_CHAT_MODELS, resolveKkuChatModel } from "./student-chat/kku-gen-models";
import { checkKkuGen, resolveKkuGenApiKey, resolveKkuGenBaseUrl } from "./student-chat/kku-gen-provider";

type Values = Partial<Record<RuntimeSettingKey, string>>;
type Actor = { actorUserId: string; ipAddress: string | null };

/** ข้อผิดพลาดที่ผู้ดูแลแก้ได้เอง ข้อความแสดงบนหน้าเว็บได้ทันที */
export class IntegrationError extends Error {
  constructor(readonly status: 400 | 409 | 502, message: string) {
    super(message);
    this.name = "IntegrationError";
  }
}

const line = (max: number) => z.string().trim().max(max).regex(/^[^\r\n]*$/, "ข้อความต้องอยู่ในบรรทัดเดียว");
const secret = z.string().trim().min(1).max(1000).regex(/^[^\r\n]*$/).optional();
/** เครื่องพัฒนาใช้ http ได้เพื่อทดสอบกับผู้ให้บริการจำลอง */
const webAddress = z.string().trim().max(300).refine((value) =>
  isHttps(value) || (process.env.NODE_ENV !== "production" && /^http:\/\/[^/\s]+/.test(value)), "ที่อยู่ต้องขึ้นต้นด้วย https://");
const claim = z.string().trim().max(80).regex(/^[\w.:/-]*$/, "ชื่อฟิลด์ใช้ตัวอักษรอังกฤษ ตัวเลข และ . _ - : / เท่านั้น");

export const loginMethodsSchema = z.strictObject({ password: z.boolean(), sso: z.boolean() })
  .refine(({ password, sso }) => password || sso, "ต้องเปิดวิธีเข้าสู่ระบบอย่างน้อย 1 วิธี");

export const ssoSettingsSchema = z.strictObject({
  issuerUrl: webAddress,
  clientId: line(200).min(1, "กรอก Client ID"),
  clientSecret: secret,
  scopes: line(300).refine((value) => value.split(/\s+/).includes("openid"), "Scopes ต้องมี openid"),
  emailClaim: claim.min(1, "กรอกชื่อฟิลด์อีเมล"),
  studentIdClaim: claim,
  employeeIdClaim: claim,
  allowedEmailDomains: line(300).regex(/^[\w@.,\s-]*$/, "โดเมนอีเมลไม่ถูกต้อง"),
  trustEmail: z.boolean(),
});

const sender = line(200).regex(/^(?:[^<>]*<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)$/, "อีเมลผู้ส่งไม่ถูกต้อง");
export const emailSettingsSchema = z.discriminatedUnion("provider", [
  z.strictObject({ provider: z.literal("disabled") }),
  z.strictObject({
    provider: z.literal("smtp"),
    host: line(200).regex(/^[A-Za-z0-9.-]+$/, "ที่อยู่เซิร์ฟเวอร์อีเมลไม่ถูกต้อง"),
    port: z.number().int().min(1, "พอร์ตไม่ถูกต้อง").max(65_535, "พอร์ตไม่ถูกต้อง"),
    secure: z.boolean(), user: line(200).min(1, "กรอกชื่อผู้ใช้"), password: secret, from: sender,
  }),
  z.strictObject({ provider: z.literal("http"), url: webAddress, token: secret, from: z.union([z.literal(""), sender]) }),
]);

export const aiSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  apiKey: secret,
  baseUrl: webAddress,
  model: z.enum(KKU_SAFE_CHAT_MODELS, { error: "เลือกโมเดลจากรายการ" }),
});

export type LoginMethodsInput = z.infer<typeof loginMethodsSchema>;
export type SsoSettingsInput = z.infer<typeof ssoSettingsSchema>;
export type EmailSettingsInput = z.infer<typeof emailSettingsSchema>;
export type AiSettingsInput = z.infer<typeof aiSettingsSchema>;

/** ค่าที่หน้าตั้งค่าแสดง รหัสลับบอกเพียงว่าตั้งไว้แล้วหรือยัง */
export function describeIntegrations() {
  const env = runtimeEnv();
  const kind = resolveEmailProviderKind(env);
  const port = parseSmtpPort(env.SMTP_PORT);
  return {
    login: { ...getLoginOptions(), forced: isLoginModeForced() },
    sso: {
      issuerUrl: readSetting("OIDC_ISSUER_URL") ?? "", clientId: readSetting("OIDC_CLIENT_ID") ?? "",
      clientSecretSet: Boolean(readSetting("OIDC_CLIENT_SECRET")),
      scopes: readSetting("OIDC_SCOPES") ?? "openid email profile", emailClaim: readSetting("OIDC_EMAIL_CLAIM") ?? "email",
      studentIdClaim: readSetting("OIDC_STUDENT_ID_CLAIM") ?? "", employeeIdClaim: readSetting("OIDC_EMPLOYEE_ID_CLAIM") ?? "",
      allowedEmailDomains: readSetting("OIDC_ALLOWED_EMAIL_DOMAINS") ?? "",
      trustEmail: readSetting("OIDC_TRUST_EMAIL")?.toLowerCase() === "true",
      redirectUri: redirectUri(),
    },
    email: {
      provider: kind === "smtp" || kind === "http" ? kind : "disabled" as const,
      host: readSetting("SMTP_HOST") ?? "", port, secure: parseSmtpSecure(env.SMTP_SECURE, port),
      user: readSetting("SMTP_USER") ?? "", from: readSetting("SMTP_FROM") ?? "", passwordSet: Boolean(readSmtpPassword(env)),
      url: readSetting("EMAIL_HTTP_URL") ?? "", httpFrom: readSetting("EMAIL_HTTP_FROM") ?? "", tokenSet: Boolean(readSetting("EMAIL_HTTP_TOKEN")),
    },
    ai: {
      enabled: readPilotFeatures().studentAiChatEnabled, apiKeySet: Boolean(resolveKkuGenApiKey()), baseUrl: resolveKkuGenBaseUrl(),
      model: resolveKkuChatModel(readSetting("KKU_GEN_CHAT_MODEL")), models: KKU_SAFE_CHAT_MODELS,
    },
  };
}

/** บันทึกค่าพร้อมประวัติที่ไม่มีรหัสลับ แล้วใช้ค่าใหม่ทันที */
async function saveValues(values: Values, secretKeys: readonly RuntimeSettingKey[], audit: { action: string; description: string }, actor: Actor) {
  if (secretKeys.some((key) => values[key]) && !getFieldEncryption().enabled) {
    throw new IntegrationError(409, "เซิร์ฟเวอร์ยังไม่ได้ตั้งกุญแจเข้ารหัส (FIELD_ENCRYPTION_KEYS) จึงเก็บรหัสลับไม่ได้");
  }
  await prisma.$transaction(async (tx) => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) continue;
      await tx.integrationSetting.upsert({
        where: { key }, create: { key, value, updatedByUserId: actor.actorUserId }, update: { value, updatedByUserId: actor.actorUserId },
      });
    }
    await writeAuditLog({ ...actor, ...audit, entityType: "IntegrationSetting", entityId: null }, tx);
  });
  await reloadRuntimeSettings();
}

const PROVIDER_UNREACHABLE = "ติดต่อ KKU SSO ไม่ได้ ตรวจที่อยู่ผู้ให้บริการแล้วลองใหม่";

/** ตรวจว่าเซิร์ฟเวอร์ติดต่อผู้ให้บริการ SSO ได้ ยังไม่ยืนยัน Client Secret จนกว่าจะเข้าสู่ระบบจริง */
export async function testSso(issuerUrl = readSetting("OIDC_ISSUER_URL")): Promise<void> {
  if (!issuerUrl) throw new IntegrationError(409, "บันทึกค่า SSO ก่อนทดสอบ");
  try {
    await checkSsoProvider(issuerUrl);
  } catch (error) {
    if (error instanceof SsoError) throw new IntegrationError(502, PROVIDER_UNREACHABLE);
    throw error;
  }
}

/** เปิดปิดวิธีเข้าสู่ระบบ ปิดรหัสผ่านได้เมื่อมีผู้ดูแลที่เคยเข้าด้วย SSO แล้วเท่านั้น ไม่เช่นนั้นจะไม่มีใครเข้าไปแก้ได้ */
export async function saveLoginMethods(input: LoginMethodsInput, actor: Actor): Promise<void> {
  if (isLoginModeForced()) throw new IntegrationError(409, "เซิร์ฟเวอร์บังคับวิธีเข้าสู่ระบบไว้ด้วย AUTH_LOGIN_MODE_FORCE ต้องนำออกก่อน");
  if (input.sso) {
    if (!readSetting("OIDC_ISSUER_URL") || !readSetting("OIDC_CLIENT_ID") || !readSetting("OIDC_CLIENT_SECRET")) {
      throw new IntegrationError(409, "ตั้งค่า KKU SSO ให้ครบก่อนเปิดใช้");
    }
    if (process.env.NODE_ENV === "production" && !isHttps(getPrimaryClientOrigin())) {
      throw new IntegrationError(409, "เว็บต้องใช้ HTTPS ก่อนจึงเปิด KKU SSO ได้");
    }
    await testSso();
  }
  if (!input.password) {
    const linkedAdmins = await prisma.user.count({ where: { ...buildUserHasRoleWhere(Role.ADMIN), isActive: true, ssoSubject: { not: null } } });
    if (!linkedAdmins) {
      throw new IntegrationError(409, "ให้ผู้ดูแลระบบอย่างน้อย 1 คนเข้าด้วย KKU SSO ให้สำเร็จก่อน จึงปิดการเข้าด้วยรหัสผ่านได้");
    }
  }
  const mode = input.password ? (input.sso ? "both" : "password") : "sso";
  const label = { both: "รหัสผ่านและ KKU SSO", password: "รหัสผ่านอย่างเดียว", sso: "KKU SSO อย่างเดียว" }[mode];
  await saveValues({ AUTH_LOGIN_MODE: mode }, [], { action: "admin.integration.login", description: `เปลี่ยนวิธีเข้าสู่ระบบเป็น${label}` }, actor);
}

/** รหัสลับเดิมใช้ต่อได้เฉพาะปลายทางเดิม ไม่เช่นนั้นคนที่เข้าหน้านี้ได้จะส่งรหัสลับไปที่อื่นได้ */
function requireSecret(provided: string | undefined, existing: boolean, sameTarget: boolean, name: string): void {
  if (provided || (existing && sameTarget)) return;
  throw new IntegrationError(400, existing ? `เปลี่ยนปลายทางแล้ว กรอก ${name} ใหม่` : `กรอก ${name}`);
}

export async function saveSsoSettings(input: SsoSettingsInput, actor: Actor): Promise<void> {
  if (getLoginMode() === "sso") throw new IntegrationError(409, "เปิดการเข้าด้วยรหัสผ่านก่อนแก้ค่า SSO เผื่อค่าใหม่ใช้ไม่ได้");
  const issuerUrl = input.issuerUrl.replace(/\/+$/, "");
  const sameTarget = issuerUrl === readSetting("OIDC_ISSUER_URL")?.replace(/\/+$/, "") && input.clientId === readSetting("OIDC_CLIENT_ID");
  requireSecret(input.clientSecret, Boolean(readSetting("OIDC_CLIENT_SECRET")), sameTarget, "Client Secret");
  if (getLoginOptions().sso) await testSso(issuerUrl);
  await saveValues({
    OIDC_ISSUER_URL: issuerUrl, OIDC_CLIENT_ID: input.clientId, OIDC_CLIENT_SECRET: input.clientSecret, OIDC_SCOPES: input.scopes,
    OIDC_EMAIL_CLAIM: input.emailClaim, OIDC_STUDENT_ID_CLAIM: input.studentIdClaim, OIDC_EMPLOYEE_ID_CLAIM: input.employeeIdClaim,
    OIDC_ALLOWED_EMAIL_DOMAINS: input.allowedEmailDomains, OIDC_TRUST_EMAIL: String(input.trustEmail),
  }, ["OIDC_CLIENT_SECRET"], {
    action: "admin.integration.sso", description: `แก้ค่า KKU SSO${input.clientSecret ? " และเปลี่ยน Client Secret" : ""}`,
  }, actor);
}

export async function saveEmailSettings(input: EmailSettingsInput, actor: Actor): Promise<void> {
  const action = "admin.integration.email";
  if (input.provider === "disabled") {
    await saveValues({ EMAIL_PROVIDER: "disabled" }, [], { action, description: "ปิดการส่งอีเมล" }, actor);
    return;
  }
  if (input.provider === "smtp") {
    const sameTarget = input.host === readSetting("SMTP_HOST") && input.user === readSetting("SMTP_USER");
    requireSecret(input.password, Boolean(readSmtpPassword(runtimeEnv())), sameTarget, "รหัสผ่านอีเมล");
    await saveValues({
      EMAIL_PROVIDER: "smtp", SMTP_HOST: input.host, SMTP_PORT: String(input.port), SMTP_SECURE: String(input.secure),
      SMTP_USER: input.user, SMTP_PASSWORD: input.password, SMTP_FROM: input.from,
    }, ["SMTP_PASSWORD"], { action, description: `ตั้งส่งอีเมลผ่าน SMTP${input.password ? " และเปลี่ยนรหัสผ่าน" : ""}` }, actor);
    return;
  }
  const hadToken = Boolean(readSetting("EMAIL_HTTP_TOKEN"));
  // บริการบางรายไม่ใช้โทเคน จึงบังคับเฉพาะเมื่อโทเคนเดิมจะถูกส่งไปปลายทางใหม่
  if (hadToken) requireSecret(input.token, true, input.url === readSetting("EMAIL_HTTP_URL"), "โทเคน");
  await saveValues({
    EMAIL_PROVIDER: "http", EMAIL_HTTP_URL: input.url, EMAIL_HTTP_TOKEN: input.token, EMAIL_HTTP_FROM: input.from,
  }, ["EMAIL_HTTP_TOKEN"], { action, description: `ตั้งส่งอีเมลผ่าน HTTP API${input.token ? " และเปลี่ยนโทเคน" : ""}` }, actor);
}

const AI_PROBLEMS = {
  unauthorized: "KKU AI ไม่รับ API key นี้ ตรวจ key แล้วลองใหม่",
  limited: "API key นี้ใช้ครบโควตาแล้ว ลองใหม่ภายหลังหรือขอโควตาเพิ่ม",
  rejected: "KKU AI ไม่รับคำขอ ตรวจโมเดลและที่อยู่ API",
  unreachable: "ติดต่อ KKU AI ไม่ได้ ตรวจที่อยู่ API แล้วลองใหม่",
} as const;

/** ลองเรียก KKU AI จริงหนึ่งครั้ง ไม่ระบุค่าแปลว่าใช้ค่าที่บันทึกไว้ */
export async function testAi(options: { apiKey?: string; baseUrl?: string; model?: AiSettingsInput["model"] } = {}): Promise<void> {
  const apiKey = options.apiKey ?? resolveKkuGenApiKey();
  if (!apiKey) throw new IntegrationError(409, "บันทึก API key ก่อนทดสอบ");
  const result = await checkKkuGen({
    apiKey, baseUrl: options.baseUrl ?? resolveKkuGenBaseUrl(), model: options.model ?? resolveKkuChatModel(readSetting("KKU_GEN_CHAT_MODEL")),
  });
  if (result !== "ok") throw new IntegrationError(502, AI_PROBLEMS[result]);
}

/** บันทึกค่าแชท AI จะเปิดให้นักศึกษาใช้ได้เมื่อ KKU AI ตอบกลับด้วยค่าชุดนี้แล้วเท่านั้น ส่วนการปิดทำได้เสมอ */
export async function saveAiSettings(input: AiSettingsInput, actor: Actor): Promise<void> {
  const baseUrl = input.baseUrl.replace(/\/+$/, "");
  const hadKey = Boolean(resolveKkuGenApiKey());
  // ปิดอยู่ก็ต้องตรวจ ไม่เช่นนั้น key เดิมจะถูกส่งไปที่อยู่ใหม่ตอนเปิดครั้งหน้า
  if (input.enabled || hadKey) requireSecret(input.apiKey, hadKey, baseUrl === resolveKkuGenBaseUrl(), "API key");
  if (input.enabled) await testAi({ apiKey: input.apiKey, baseUrl, model: input.model });
  await saveValues({
    STUDENT_AI_CHAT_ENABLED: String(input.enabled), CHAT_PROVIDER: "kku", AI_API_KEY: input.apiKey, KKU_GEN_BASE_URL: baseUrl, KKU_GEN_CHAT_MODEL: input.model,
  }, ["AI_API_KEY"], {
    action: "admin.integration.ai", description: `${input.enabled ? "เปิด" : "ปิด"}แชท AI โมเดล ${input.model}${input.apiKey ? " และเปลี่ยน API key" : ""}`,
  }, actor);
}
