import assert from "node:assert/strict";
import { afterEach, beforeEach, test, type TestContext } from "node:test";
import { randomBytes } from "node:crypto";
import { Issuer } from "openid-client";
import { callHandler } from "../test-support/fake-http";
import { useFakePrisma } from "../test-support/fake-prisma";
import { getIntegrations, postTestAi, postTestEmail, postTestSso, putAiSettings, putEmailSettings, putLoginMethods, putSsoSettings } from "../controllers/integration-settings.controller";
import { getStudentChatProvider } from "./student-chat/provider";
import { readPilotFeatures } from "./pilot-features";
import { applyRuntimeSettings, readSetting, RUNTIME_SETTING_KEYS } from "./runtime-settings";

const names = [...RUNTIME_SETTING_KEYS, "AUTH_LOGIN_MODE_FORCE", "FIELD_ENCRYPTION_KEYS", "SMTP_PASS", "SMTP_PASSWORD_FILE", "SMTP_PASS_FILE", "aiapikey", "AIAPIKEY", "CLIENT_ORIGIN", "NODE_ENV"];
const original = new Map(names.map((name) => [name, process.env[name]]));
beforeEach(() => {
  for (const name of names) delete process.env[name];
  process.env.NODE_ENV = "test";
  process.env.CLIENT_ORIGIN = "https://nucare.example";
  process.env.FIELD_ENCRYPTION_KEYS = `t:${randomBytes(32).toString("base64")}`;
  applyRuntimeSettings([]);
});
afterEach(() => {
  applyRuntimeSettings([]);
  for (const [name, value] of original) value === undefined ? delete process.env[name] : process.env[name] = value;
});

const admin = { role: "ADMIN" as const };
const sso = {
  issuerUrl: "https://sso.example/", clientId: "nucare", clientSecret: "sso-secret-1", scopes: "openid email", emailClaim: "email",
  studentIdClaim: "kku_cn", employeeIdClaim: "", allowedEmailDomains: "kku.ac.th", trustEmail: false,
};
const smtp = { provider: "smtp", host: "smtp.example", port: 587, secure: false, user: "mailer@example.test", password: "smtp-secret-1", from: "NUCare <mailer@example.test>" };

function store(t: TestContext, options: { linkedAdmins?: number; email?: string | null } = {}) {
  const rows = new Map<string, string>();
  const audits: any[] = [];
  useFakePrisma(t, {
    integrationSetting: {
      findMany: async () => [...rows].map(([key, value]) => ({ key, value })),
      upsert: async ({ where, create }) => { rows.set(where.key, create.value); return create; },
    },
    user: { count: async () => options.linkedAdmins ?? 0, findUniqueOrThrow: async () => ({ email: options.email ?? null }) },
    auditLog: { create: async ({ data }) => { audits.push(data); return data; } },
  });
  return { rows, audits };
}
const provider = (t: TestContext, reachable = true) =>
  t.mock.method(Issuer, "discover", async () => { if (!reachable) throw new Error("unreachable"); return {} as never; });

test("บันทึก SSO แล้วใช้ค่าใหม่ทันที โดยไม่ส่งรหัสลับกลับหรือเขียนลงประวัติ", async (t) => {
  const { audits } = store(t);
  const saved = await callHandler(putSsoSettings, { ...admin, body: sso });
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.body.sso.issuerUrl, saved.body.sso.clientSecretSet, saved.body.sso.redirectUri],
    ["https://sso.example", true, "https://nucare.example/api/auth/sso/callback"]);
  assert.equal(readSetting("OIDC_CLIENT_SECRET"), "sso-secret-1");
  assert.doesNotMatch(JSON.stringify([saved.body, audits, (await callHandler(getIntegrations, admin)).body]), /sso-secret-1/);
  assert.equal(saved.headers["cache-control"], "private, no-store");
  // ไม่ส่งรหัสลับมาแปลว่าใช้ตัวเดิม แต่เปลี่ยนปลายทางต้องกรอกใหม่
  const { clientSecret: _secret, ...rest } = sso;
  assert.equal((await callHandler(putSsoSettings, { ...admin, body: { ...rest, scopes: "openid" } })).status, 200);
  assert.equal(readSetting("OIDC_CLIENT_SECRET"), "sso-secret-1");
  const moved = await callHandler(putSsoSettings, { ...admin, body: { ...rest, issuerUrl: "https://attacker.example" } });
  assert.deepEqual([moved.status, /Client Secret ใหม่/.test(moved.body.message)], [400, true]);
});

test("ตรวจค่าก่อนบันทึก", async (t) => {
  const { rows } = store(t);
  process.env.NODE_ENV = "production";
  for (const body of [{ ...sso, issuerUrl: "http://sso.example" }, { ...sso, scopes: "email" }, { ...sso, extra: 1 }, { ...sso, emailClaim: "a b" }]) {
    assert.equal((await callHandler(putSsoSettings, { ...admin, body })).status, 400, JSON.stringify(body));
  }
  for (const body of [{ ...smtp, port: 0 }, { ...smtp, from: "a@b.test\r\nBcc: x@y.test" }, { ...smtp, host: "smtp example" }, { provider: "console" }]) {
    assert.equal((await callHandler(putEmailSettings, { ...admin, body })).status, 400, JSON.stringify(body));
  }
  assert.equal(rows.size, 0);
});

test("ไม่เก็บรหัสลับเมื่อเซิร์ฟเวอร์ไม่มีกุญแจเข้ารหัส", async (t) => {
  const { rows } = store(t);
  delete process.env.FIELD_ENCRYPTION_KEYS;
  assert.equal((await callHandler(putSsoSettings, { ...admin, body: sso })).status, 409);
  assert.equal(rows.size, 0);
});

test("เปิด SSO ได้เมื่อค่าครบและติดต่อผู้ให้บริการได้", async (t) => {
  store(t);
  const both = { ...admin, body: { password: true, sso: true } };
  assert.match((await callHandler(putLoginMethods, both)).body.message, /ให้ครบ/);
  await callHandler(putSsoSettings, { ...admin, body: sso });
  provider(t, false);
  assert.equal((await callHandler(putLoginMethods, both)).status, 502);
  assert.equal((await callHandler(postTestSso, admin)).status, 502);
  t.mock.restoreAll();
  provider(t);
  assert.deepEqual((await callHandler(putLoginMethods, both)).body.login, { password: true, sso: true, forced: false });
  assert.equal((await callHandler(postTestSso, admin)).status, 200);
});

test("ปิดรหัสผ่านไม่ได้จนกว่าจะมีผู้ดูแลที่เข้าด้วย SSO แล้ว และแก้ SSO ไม่ได้ระหว่างเปิดทางเดียว", async (t) => {
  const only = { ...admin, body: { password: false, sso: true } };
  const blocked = store(t);
  provider(t);
  await callHandler(putSsoSettings, { ...admin, body: sso });
  assert.match((await callHandler(putLoginMethods, only)).body.message, /ผู้ดูแลระบบอย่างน้อย 1 คน/);
  assert.equal(blocked.rows.has("AUTH_LOGIN_MODE"), false);
  assert.equal((await callHandler(putLoginMethods, { ...admin, body: { password: false, sso: false } })).status, 400);
  applyRuntimeSettings([]);
  const ready = store(t, { linkedAdmins: 1 });
  await callHandler(putSsoSettings, { ...admin, body: sso });
  assert.deepEqual((await callHandler(putLoginMethods, only)).body.login, { password: false, sso: true, forced: false });
  assert.match(ready.audits.at(-1).description, /KKU SSO อย่างเดียว/);
  assert.equal((await callHandler(putSsoSettings, { ...admin, body: sso })).status, 409);
  process.env.AUTH_LOGIN_MODE_FORCE = "password";
  assert.deepEqual((await callHandler(getIntegrations, admin)).body.login, { password: true, sso: false, forced: true });
  assert.equal((await callHandler(putLoginMethods, only)).status, 409);
});

test("ตั้งอีเมล เปลี่ยนปลายทางต้องกรอกรหัสใหม่ และปิดได้", async (t) => {
  const { audits } = store(t, { email: "admin@example.test" });
  const saved = await callHandler(putEmailSettings, { ...admin, body: smtp });
  assert.deepEqual([saved.status, saved.body.email.provider, saved.body.email.passwordSet], [200, "smtp", true]);
  const { password: _password, ...rest } = smtp;
  assert.equal((await callHandler(putEmailSettings, { ...admin, body: { ...rest, port: 465, secure: true } })).body.email.secure, true);
  assert.equal((await callHandler(putEmailSettings, { ...admin, body: { ...rest, host: "other.example" } })).status, 400);
  assert.equal((await callHandler(putEmailSettings, { ...admin, body: { provider: "http", url: "https://mail.example/send", token: "http-token-1", from: "" } })).body.email.tokenSet, true);
  assert.equal((await callHandler(putEmailSettings, { ...admin, body: { provider: "http", url: "https://other.example/send", from: "" } })).status, 400);
  assert.equal((await callHandler(putEmailSettings, { ...admin, body: { provider: "disabled" } })).body.email.provider, "disabled");
  assert.equal((await callHandler(postTestEmail, admin)).status, 409, "ปิดอยู่จึงทดสอบไม่ได้");
  assert.doesNotMatch(JSON.stringify(audits), /smtp-secret-1|http-token-1/);
});

test("ปุ่มทดสอบส่งถึงผู้ดูแลที่กดเท่านั้น", async (t) => {
  store(t, { email: "admin@example.test" });
  await callHandler(putEmailSettings, { ...admin, body: { provider: "http", url: "https://mail.example/send", token: "http-token-1", from: "" } });
  const calls: any[] = [];
  let status = 200;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => { calls.push(JSON.parse(String(init.body))); return new Response(null, { status }); });
  assert.equal((await callHandler(postTestEmail, { ...admin, body: { to: "other@example.test" } })).status, 200);
  assert.equal(calls[0].to, "admin@example.test");
  status = 500;
  assert.equal((await callHandler(postTestEmail, admin)).status, 502);
});

const ai = { enabled: true, apiKey: "ai-secret-1", baseUrl: "https://ai.example/v1/", model: "gemini-3.8-flash" };
function fakeAi(t: TestContext) {
  const state = { status: 200, calls: [] as { url: string; key: string; model: string }[] };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    state.calls.push({ url, key: new Headers(init.headers).get("authorization")!, model: JSON.parse(String(init.body)).model });
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ reply: "สวัสดี" }) } }] }, { status: state.status });
  });
  return state;
}

test("แชท AI เปิดได้เมื่อ KKU AI ตอบด้วยค่าชุดนั้น แล้วห้องแชทใช้ค่าใหม่ทันที", async (t) => {
  const { rows, audits } = store(t);
  const state = fakeAi(t);
  process.env.NODE_ENV = "production";
  assert.equal(readPilotFeatures().studentAiChatEnabled, false);
  assert.equal((await callHandler(postTestAi, admin)).status, 409, "ยังไม่มี key");
  const { apiKey: _key, ...withoutKey } = ai;
  assert.match((await callHandler(putAiSettings, { ...admin, body: withoutKey })).body.message, /กรอก API key/);
  for (const [status, message] of [[401, /ไม่รับ API key/], [429, /โควตา/], [404, /โมเดล/], [503, /ติดต่อ KKU AI ไม่ได้/]] as const) {
    state.status = status;
    const failed = await callHandler(putAiSettings, { ...admin, body: ai });
    assert.deepEqual([failed.status, message.test(failed.body.message)], [502, true]);
  }
  assert.equal(rows.size, 0, "ค่าที่ใช้ไม่ได้ไม่ถูกบันทึก");

  state.status = 200;
  const saved = await callHandler(putAiSettings, { ...admin, body: ai });
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.body.ai.enabled, saved.body.ai.apiKeySet, saved.body.ai.baseUrl], [true, true, "https://ai.example/v1"]);
  assert.equal(readPilotFeatures().studentAiChatEnabled, true);
  state.calls.length = 0;
  const reply = await getStudentChatProvider().reply({ personaId: "peer-female", content: "วันนี้เหนื่อย", history: [] });
  assert.equal(reply.content, "สวัสดี");
  assert.deepEqual(state.calls[0], { url: "https://ai.example/v1/chat/completions", key: "Bearer ai-secret-1", model: "gemini-3.8-flash" });
  assert.equal((await callHandler(postTestAi, admin)).status, 200);
  assert.doesNotMatch(JSON.stringify([saved.body, audits]), /ai-secret-1/);
});

test("ที่อยู่ใหม่ต้องกรอก key ใหม่แม้ปิดอยู่ และปิดได้โดยไม่ต้องติดต่อ KKU AI", async (t) => {
  store(t);
  const state = fakeAi(t);
  await callHandler(putAiSettings, { ...admin, body: ai });
  const { apiKey: _key, ...rest } = ai;
  for (const enabled of [true, false]) {
    assert.match((await callHandler(putAiSettings, { ...admin, body: { ...rest, enabled, baseUrl: "https://attacker.example" } })).body.message, /API key ใหม่/);
  }
  state.status = 503;
  const before = state.calls.length;
  const off = await callHandler(putAiSettings, { ...admin, body: { ...rest, enabled: false } });
  assert.deepEqual([off.status, off.body.ai.enabled, off.body.ai.apiKeySet, state.calls.length], [200, false, true, before]);
  assert.equal((await callHandler(putAiSettings, { ...admin, body: { ...ai, model: "qwen3.7-plus" } })).status, 400);
  delete process.env.FIELD_ENCRYPTION_KEYS;
  assert.equal((await callHandler(putAiSettings, { ...admin, body: { ...ai, enabled: false } })).status, 409);
});
