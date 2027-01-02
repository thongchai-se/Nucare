import type { Prisma, User } from "@prisma/client";
import { custom, errors, generators, Issuer, type Client } from "openid-client";
import { readEnv } from "./env";
import { getPrimaryClientOrigin } from "./request-origin";
import { readSetting, type RuntimeSettingKey } from "./runtime-settings";

export const SSO_CALLBACK_PATH = "/api/auth/sso/callback";
const PROVIDER_TIMEOUT_MS = 10_000;
const REQUIRED_SETTINGS = ["OIDC_ISSUER_URL", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET"] as const;
const LOGIN_MODES = ["password", "both", "sso"] as const;

export type LoginMode = (typeof LOGIN_MODES)[number];
export type SsoTransaction = { state: string; nonce: string; codeVerifier: string };
export type SsoIdentity = {
  issuer: string;
  subject: string;
  email: string | null;
  studentId: string | null;
  employeeId: string | null;
  /** ชื่อจากผู้ให้บริการ ใช้เติมในคำขอเข้าใช้ระบบเท่านั้น */
  name: string | null;
};
export type SsoFailureReason =
  | "state_invalid" | "cancelled" | "provider_unavailable" | "token_invalid" | "domain_not_allowed"
  | "not_found" | "ambiguous" | "inactive" | "subject_conflict";

/** เหตุผลเป็นรหัสคงที่ เพื่อให้ audit ไม่มี token หรือข้อมูลจากผู้ให้บริการ */
export class SsoError extends Error {
  constructor(readonly reason: SsoFailureReason) {
    super(reason);
  }
}

const requireSetting = (name: RuntimeSettingKey): string => {
  const value = readSetting(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

/** ทางเข้าสำรองของผู้ดูแลเซิร์ฟเวอร์ เมื่อ SSO ใช้ไม่ได้และไม่มีใครเข้าไปแก้หน้าตั้งค่าได้ */
export const isLoginModeForced = (): boolean => Boolean(readEnv("AUTH_LOGIN_MODE_FORCE"));

/** โหมดเข้าสู่ระบบ ค่าเริ่มต้นใช้รหัสผ่าน ค่าที่ไม่รู้จักถือเป็นการตั้งค่าผิด */
export function getLoginMode(): LoginMode {
  const value = (readEnv("AUTH_LOGIN_MODE_FORCE") ?? readSetting("AUTH_LOGIN_MODE") ?? "password").toLowerCase();
  const mode = LOGIN_MODES.find((candidate) => candidate === value);
  if (!mode) throw new Error("AUTH_LOGIN_MODE must be password, both or sso");
  return mode;
}

export function getLoginOptions() {
  const mode = getLoginMode();
  return { password: mode !== "sso", sso: mode !== "password" };
}

/** ในโหมด sso เซสชันที่เริ่มด้วยรหัสผ่านใช้ต่อไม่ได้ */
export function isSessionMethodAllowed(session: { sso?: boolean }): boolean {
  return session.sso === true || getLoginMode() !== "sso";
}

export const isHttps = (value: string): boolean => {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};

/** ตรวจค่าที่จำเป็นตอนเริ่มระบบ แจ้งเฉพาะชื่อตัวแปร */
export function assertSsoReadyForEnvironment(): void {
  if (getLoginMode() === "password") return;
  const missing = REQUIRED_SETTINGS.filter((name) => !readSetting(name));
  if (missing.length > 0) throw new Error(`SSO requires: ${missing.join(", ")}`);
  if (process.env.NODE_ENV !== "production") return;
  if (!isHttps(requireSetting("OIDC_ISSUER_URL"))) throw new Error("OIDC_ISSUER_URL must use HTTPS");
  if (!isHttps(getPrimaryClientOrigin())) throw new Error("CLIENT_ORIGIN must use HTTPS for SSO");
}

export const redirectUri = (): string => `${getPrimaryClientOrigin()}${SSO_CALLBACK_PATH}`;

/** ใช้ RS256 ตามค่าเริ่มต้นของ OIDC ถ้าผู้ให้บริการไม่ประกาศให้ใช้ชนิดที่ประกาศ เช่น ES384 ของ KKU ไม่รับ none และ HS* */
function resolveIdTokenAlg(announced: unknown): string {
  const algs: unknown[] = Array.isArray(announced) ? announced : [];
  const usable = algs.filter((alg): alg is string => typeof alg === "string" && /^(?:RS|PS|ES)(?:256|384|512)$/.test(alg));
  return usable.length === 0 || usable.includes("RS256") ? "RS256" : usable[0];
}

let cachedClient: { key: string; client: Promise<Client> } | null = null;

async function discoverClient(): Promise<Client> {
  custom.setHttpOptionsDefaults({ timeout: PROVIDER_TIMEOUT_MS });
  const issuer = await Issuer.discover(requireSetting("OIDC_ISSUER_URL"));
  const methods = issuer.metadata.token_endpoint_auth_methods_supported as string[] | undefined;
  const client = new issuer.Client({
    client_id: requireSetting("OIDC_CLIENT_ID"),
    client_secret: requireSetting("OIDC_CLIENT_SECRET"),
    redirect_uris: [redirectUri()],
    response_types: ["code"],
    id_token_signed_response_alg: resolveIdTokenAlg(issuer.metadata.id_token_signing_alg_values_supported),
    token_endpoint_auth_method: methods?.includes("client_secret_post") && !methods.includes("client_secret_basic")
      ? "client_secret_post"
      : "client_secret_basic",
  });
  client[custom.clock_tolerance] = 30;
  return client;
}

/** ติดต่อผู้ให้บริการเมื่อใช้งานครั้งแรก หากล้มเหลวให้ลองใหม่ในคำขอถัดไป */
async function getClient(): Promise<Client> {
  // ค่าที่แก้จากหน้าตั้งค่าต้องมีผลทันทีโดยไม่เริ่มระบบใหม่
  const key = JSON.stringify([...REQUIRED_SETTINGS.map(readSetting), redirectUri()]);
  if (cachedClient?.key !== key) cachedClient = { key, client: discoverClient() };
  const current = cachedClient;
  try {
    return await current.client;
  } catch {
    if (cachedClient === current) cachedClient = null;
    throw new SsoError("provider_unavailable");
  }
}

/** ติดต่อผู้ให้บริการเพื่อทดสอบที่อยู่ก่อนใช้จริง */
export async function checkSsoProvider(issuerUrl: string): Promise<void> {
  custom.setHttpOptionsDefaults({ timeout: PROVIDER_TIMEOUT_MS });
  try {
    await Issuer.discover(issuerUrl);
  } catch {
    throw new SsoError("provider_unavailable");
  }
}

export const resetSsoClientCache = (): void => { cachedClient = null; };

/** เริ่ม authorization code flow พร้อม PKCE, state และ nonce */
export async function beginSso(): Promise<{ url: string; transaction: SsoTransaction }> {
  const client = await getClient();
  const transaction = {
    state: generators.state(),
    nonce: generators.nonce(),
    codeVerifier: generators.codeVerifier(),
  };
  const url = client.authorizationUrl({
    scope: readSetting("OIDC_SCOPES") ?? "openid email profile",
    state: transaction.state,
    nonce: transaction.nonce,
    code_challenge: generators.codeChallenge(transaction.codeVerifier),
    code_challenge_method: "S256",
  });
  return { url, transaction };
}

type Claims = Record<string, unknown>;

const readClaim = (claims: Claims, name: string | undefined): string | null => {
  const value = name ? claims[name] : undefined;
  if (typeof value === "number") return String(value);
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

const claimNames = () => ({
  email: readSetting("OIDC_EMAIL_CLAIM") ?? "email",
  studentId: readSetting("OIDC_STUDENT_ID_CLAIM"),
  employeeId: readSetting("OIDC_EMPLOYEE_ID_CLAIM"),
});

/** แปลง claim ที่ตรวจลายเซ็นแล้วเป็นตัวตนที่ใช้จับคู่บัญชี */
export function readSsoIdentity(issuer: string, claims: Claims & { sub: string }): SsoIdentity {
  const names = claimNames();
  const verified = claims.email_verified === true || claims.email_verified === "true" ||
    readSetting("OIDC_TRUST_EMAIL")?.toLowerCase() === "true";
  const email = verified ? readClaim(claims, names.email)?.toLowerCase() ?? null : null;
  const allowedDomains = (readSetting("OIDC_ALLOWED_EMAIL_DOMAINS") ?? "")
    .split(",").map((domain) => domain.trim().toLowerCase().replace(/^@/, "")).filter(Boolean);
  if (allowedDomains.length > 0 && !allowedDomains.includes(email?.split("@").at(-1) ?? "")) {
    throw new SsoError("domain_not_allowed");
  }
  return {
    issuer,
    subject: claims.sub,
    email,
    studentId: readClaim(claims, names.studentId),
    employeeId: readClaim(claims, names.employeeId),
    name: readClaim(claims, "name"),
  };
}

/** แลก code และให้ไลบรารีตรวจ state, nonce, issuer, audience, อายุ และลายเซ็น */
export async function completeSso(
  query: Record<string, unknown>,
  transaction: SsoTransaction,
): Promise<SsoIdentity> {
  const text = (name: string) => typeof query[name] === "string" ? query[name] as string : undefined;
  if (!text("state") || text("state") !== transaction.state) throw new SsoError("state_invalid");
  if (text("error")) throw new SsoError(text("error") === "access_denied" ? "cancelled" : "token_invalid");

  const client = await getClient();
  try {
    const tokens = await client.callback(
      redirectUri(),
      { code: text("code"), state: text("state"), iss: text("iss") },
      {
        state: transaction.state, nonce: transaction.nonce,
        code_verifier: transaction.codeVerifier, response_type: "code",
      },
    );
    const idClaims = tokens.claims();
    const names = claimNames();
    const needed = [names.email, names.email === "email" ? "email_verified" : undefined, names.studentId, names.employeeId]
      .filter((name): name is string => Boolean(name));
    // ผู้ให้บริการบางรายส่งข้อมูลเฉพาะทาง userinfo ไลบรารีตรวจว่า sub ตรงกับ ID token
    const extra = needed.some((name) => idClaims[name] === undefined) &&
      client.issuer.metadata.userinfo_endpoint && tokens.access_token
      ? await client.userinfo(tokens)
      : {};
    return readSsoIdentity(client.issuer.metadata.issuer, { ...extra, ...idClaims });
  } catch (error) {
    if (error instanceof SsoError) throw error;
    // ข้อผิดพลาดของไลบรารีอาจมี token จึงเก็บไว้เพียงรหัสเหตุผล
    throw new SsoError(error instanceof errors.RPError || error instanceof errors.OPError
      ? "token_invalid" : "provider_unavailable");
  }
}

export const studentIdForms = (value: string): string[] => {
  const digits = value.replace(/\D/g, "");
  return digits.length === 10 ? [digits, `${digits.slice(0, 9)}-${digits.slice(9)}`] : [value];
};

type UserStore = {
  user: Pick<Prisma.TransactionClient["user"], "findUnique" | "findMany" | "updateMany">;
};

/** ค่าที่ต้องไม่ซ้ำถูกบัญชีอื่นใช้ไปแล้ว ให้ถือว่าไม่ได้บันทึก */
const ignoreDuplicate = (error: { code?: string }): Prisma.BatchPayload => {
  if (error.code === "P2002") return { count: 0 };
  throw error;
};

/**
 * รายชื่อที่นำเข้ามักไม่มีอีเมล จึงเติมจากบัญชีมหาวิทยาลัยที่ยืนยันแล้ว เพื่อให้ผู้ใช้ได้รับอีเมลแจ้งเตือน
 * ไม่ทับอีเมลเดิม และถ้าบัญชีอื่นใช้อีเมลนี้อยู่ให้เข้าระบบต่อโดยไม่บันทึก
 */
async function fillMissingEmail(user: User, email: string | null, db: UserStore): Promise<User> {
  if (user.email || !email?.includes("@")) return user;
  const saved = await db.user.updateMany({ where: { id: user.id, email: null }, data: { email } }).catch(ignoreDuplicate);
  return saved.count === 1 ? { ...user, email } : user;
}

/** หาบัญชีเดิมที่ตรงเพียงบัญชีเดียวแล้วผูก ไม่สร้างบัญชีและไม่เปลี่ยนบทบาท */
export async function resolveSsoUser(identity: SsoIdentity, db: UserStore): Promise<User> {
  const { issuer, subject, email, studentId, employeeId } = identity;
  const linked = await db.user.findUnique({
    where: { ssoIssuer_ssoSubject: { ssoIssuer: issuer, ssoSubject: subject } },
  });
  if (linked) {
    if (!linked.isActive) throw new SsoError("inactive");
    return fillMissingEmail(linked, email, db);
  }

  const matchers: Prisma.UserWhereInput[] = [
    ...(email ? [{ email: { equals: email, mode: "insensitive" as const } }] : []),
    ...(studentId ? [{ studentId: { in: studentIdForms(studentId) } }] : []),
    ...(employeeId ? [{ employeeId }] : []),
  ];
  if (matchers.length === 0) throw new SsoError("not_found");
  // ทุกเงื่อนไขเป็นค่าที่ไม่ซ้ำ จึงตรงได้ไม่กี่บัญชี
  const matches = await db.user.findMany({ where: { OR: matchers } });
  if (matches.length === 0) throw new SsoError("not_found");
  // คนเดียวอาจมีบัญชี มข. หลายบัญชีที่ใช้อีเมลเดียวกัน บัญชีที่ผูกกับบัญชีอื่นแล้วและตรงแค่อีเมลจึงไม่ใช่บัญชีนี้
  const candidates = matches.length === 1 ? matches : matches.filter((match) =>
    !match.ssoSubject || (employeeId && match.employeeId === employeeId) ||
    (studentId && match.studentId && studentIdForms(studentId).includes(match.studentId)));
  if (candidates.length !== 1) throw new SsoError("ambiguous");
  const [user] = candidates;
  if (!user.isActive) throw new SsoError("inactive");
  if (user.ssoSubject) throw new SsoError("subject_conflict");

  // เงื่อนไขและ unique index กันการผูกซ้อนเมื่อมีสองคำขอพร้อมกัน
  const claimed = await db.user.updateMany({
    where: { id: user.id, isActive: true, ssoSubject: null },
    data: { ssoIssuer: issuer, ssoSubject: subject },
  }).catch(ignoreDuplicate);
  if (claimed.count !== 1) throw new SsoError("subject_conflict");
  return fillMissingEmail(user, email, db);
}
