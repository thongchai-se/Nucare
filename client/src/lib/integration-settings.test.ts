import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAiForm, parseEmailForm, parseSsoForm, toAiForm, toEmailForm, toSsoForm, type IntegrationSettings } from "./integration-settings";

const sso: IntegrationSettings["sso"] = {
  issuerUrl: "", clientId: "", clientSecretSet: false, scopes: "openid email profile", emailClaim: "email", studentIdClaim: "", employeeIdClaim: "",
  allowedEmailDomains: "", trustEmail: false, redirectUri: "https://nucare.example/api/auth/sso/callback",
};
const email: IntegrationSettings["email"] = {
  provider: "disabled", host: "", port: 587, secure: false, user: "", from: "", passwordSet: false, url: "", httpFrom: "", tokenSet: false,
};

test("SSO ที่ยังไม่เคยตั้งเติมค่าของ มข. ให้ ส่วนค่าที่ตั้งแล้วไม่ถูกทับ", () => {
  const first = toSsoForm(sso);
  assert.deepEqual([first.issuerUrl, first.studentIdClaim, first.clientSecret], ["https://oauth.kku.ac.th", "kku_cn", ""]);
  assert.equal(toSsoForm({ ...sso, issuerUrl: "https://own.example" }).studentIdClaim, "");
  assert.match(parseSsoForm(first, false).error!.issues[0].message, /Client ID/);
  assert.match(parseSsoForm({ ...first, clientId: "nucare" }, false).error!.issues[0].message, /Client Secret/);
  assert.equal(parseSsoForm({ ...first, clientId: "nucare" }, true).data!.clientSecret, undefined, "เว้นว่างใช้รหัสลับเดิม");
  assert.equal(parseSsoForm({ ...first, clientId: "nucare", issuerUrl: "oauth.kku.ac.th" }, true).success, false);
});

test("อีเมลส่งเฉพาะค่าของวิธีที่เลือก", () => {
  const form = toEmailForm(email);
  assert.deepEqual(parseEmailForm(form, email).data, { provider: "disabled" });
  const smtp = { ...form, provider: "smtp" as const, host: "smtp.example", user: "mailer", from: "a@b.test" };
  assert.match(parseEmailForm(smtp, email).error!.issues[0].message, /รหัสผ่านอีเมล/);
  assert.deepEqual(parseEmailForm({ ...smtp, password: "x" }, email).data,
    { provider: "smtp", host: "smtp.example", port: 587, secure: false, user: "mailer", password: "x", from: "a@b.test" });
  assert.equal(parseEmailForm({ ...smtp, port: "70000" }, { passwordSet: true, tokenSet: false }).success, false);
  assert.deepEqual(parseEmailForm({ ...form, provider: "http", url: "https://mail.example" }, email).data, { provider: "http", url: "https://mail.example", token: undefined, from: "" });
});

test("แชท AI ต้องมี key ก่อนเปิด และเว้นว่างใช้ key เดิม", () => {
  const form = toAiForm({ enabled: false, apiKeySet: false, baseUrl: "https://ai.example/v1", model: "m1", models: ["m1"] });
  assert.match(parseAiForm(form, true, false).error!.issues[0].message, /API key/);
  assert.deepEqual(parseAiForm(form, true, true).data, { enabled: true, apiKey: undefined, baseUrl: "https://ai.example/v1", model: "m1" });
  assert.equal(parseAiForm(form, false, false).success, true);
  assert.equal(parseAiForm({ ...form, baseUrl: "ai.example" }, false, true).success, false);
});
