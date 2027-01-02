"use client";

import { useState } from "react";
import { Copy, Loader2 } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { SETTINGS_INPUT, SETTINGS_LABEL, SettingsCard, SettingsField } from "@/components/admin/settings-card";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import {
  parseAiForm, parseEmailForm, parseSsoForm, toAiForm, toEmailForm, toSsoForm,
  type AiForm, type EmailForm, type IntegrationSettings, type LoginMethods, type SsoForm,
} from "@/lib/integration-settings";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_STATUS_DONE, UI_STATUS_NEUTRAL } from "@/lib/ui-classes";

export const INTEGRATIONS_URL = "/api/admin/system/integrations";
type CardProps = { settings: IntegrationSettings; onChange: (next: IntegrationSettings) => void };

/** สถานะของปุ่มในการ์ดเดียว กดซ้ำระหว่างรอไม่ได้ และข้อผิดพลาดอยู่ในการ์ดนั้น */
function useCardAction() {
  const { pushToast } = useDashboardToast();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const run = async <T,>(key: string, request: () => Promise<{ data: T }>, success: string | ((data: T) => string), failure: string): Promise<T | null> => {
    setBusy(key);
    setError("");
    try {
      const { data } = await request();
      pushToast({ title: typeof success === "string" ? success : success(data), tone: "success" });
      return data;
    } catch (cause) {
      setError(getApiErrorMessage(cause, failure));
      return null;
    } finally {
      setBusy("");
    }
  };
  return { busy, error, setError, run };
}

const Spinner = ({ on }: { on: boolean }) => on ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : null;

const METHODS = [
  { key: "password", title: "รหัสนักศึกษาหรืออีเมล กับรหัสผ่าน",
    detail: "นักศึกษาใช้ Nu ตามด้วยรหัสนักศึกษาไม่มีขีด บุคลากรใช้ Nu ตามด้วยอีเมล ผู้ดูแลระบบใช้รหัสที่ตั้งไว้เอง" },
  { key: "sso", title: "KKU SSO", detail: "เข้าด้วยบัญชีมหาวิทยาลัย" },
] as const;

/** เปิดปิดวิธีเข้าสู่ระบบ มีผลทันทีกับหน้าเข้าสู่ระบบ */
export function LoginMethodsCard({ settings, onChange }: CardProps) {
  const { busy, error, run } = useCardAction();
  const [confirming, setConfirming] = useState(false);
  const { login } = settings;
  const save = async (next: LoginMethods) => {
    const data = await run("save", () => api.put<IntegrationSettings>(`${INTEGRATIONS_URL}/login`, next), "เปลี่ยนวิธีเข้าสู่ระบบแล้ว", "เปลี่ยนวิธีเข้าสู่ระบบไม่สำเร็จ");
    setConfirming(false);
    if (data) onChange(data);
  };
  return (
    <SettingsCard id="settings-login" title="วิธีเข้าสู่ระบบ" error={error}>
      {login.forced ? <InlineAlert tone="info" className="mb-4">เซิร์ฟเวอร์บังคับวิธีเข้าสู่ระบบไว้ด้วย AUTH_LOGIN_MODE_FORCE จึงเปลี่ยนจากหน้านี้ไม่ได้</InlineAlert> : null}
      <ul className="divide-y divide-slate-200 border-y border-slate-200">
        {METHODS.map(({ key, title, detail }) => {
          const on = login[key];
          const last = on && !login[key === "password" ? "sso" : "password"];
          const note = last ? " ปิดไม่ได้เพราะเป็นทางเดียวที่เปิดอยู่"
            : key === "sso" && !settings.sso.clientSecretSet ? " ต้องกรอกค่าเชื่อมต่อด้านล่างก่อน" : "";
          return (
            <li key={key} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6">
              <div>
                <h3 className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">{title}
                  <span className={`${STATUS_BADGE_COMPACT} ${on ? UI_STATUS_DONE : UI_STATUS_NEUTRAL}`}>{on ? "เปิดอยู่" : "ปิดอยู่"}</span>
                </h3>
                <p className="mt-1 max-w-prose text-sm leading-6 text-slate-700">{detail}{note}</p>
              </div>
              <button type="button" disabled={Boolean(busy) || login.forced || last} aria-label={`${on ? "ปิด" : "เปิดใช้"} ${title}`}
                className={on ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT}
                onClick={() => on && key === "password" ? setConfirming(true) : void save({ password: login.password, sso: login.sso, [key]: !on })}>
                {on ? "ปิด" : "เปิดใช้"}
              </button>
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={confirming}
        title="ปิดการเข้าด้วยรหัสผ่านหรือไม่?"
        description="ทุกคนต้องเข้าด้วย KKU SSO คนที่เข้าด้วยรหัสผ่านอยู่ตอนนี้ รวมถึงคุณหากเข้าด้วยรหัสผ่าน จะออกจากระบบทันที"
        confirmLabel="ปิดรหัสผ่าน"
        loading={Boolean(busy)}
        onCancel={() => setConfirming(false)}
        onConfirm={() => void save({ password: false, sso: true })}
      />
    </SettingsCard>
  );
}

const secretPlaceholder = (isSet: boolean) => isSet ? "ตั้งไว้แล้ว เว้นว่างถ้าไม่เปลี่ยน" : "";

/** ค่าที่ได้จากมหาวิทยาลัยเมื่อขอเชื่อมต่อ KKU SSO */
export function SsoSettingsCard({ settings, onChange }: CardProps) {
  const { pushToast } = useDashboardToast();
  const { busy, error, setError, run } = useCardAction();
  const [form, setForm] = useState<SsoForm>(() => toSsoForm(settings.sso));
  const set = (next: Partial<SsoForm>) => { setError(""); setForm((current) => ({ ...current, ...next })); };
  const field = (key: Exclude<keyof SsoForm, "trustEmail">) => ({ id: `sso-${key}`, value: form[key], onChange: (value: string) => set({ [key]: value }) });

  const save = async () => {
    const parsed = parseSsoForm(form, settings.sso.clientSecretSet);
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    const data = await run("save", () => api.put<IntegrationSettings>(`${INTEGRATIONS_URL}/sso`, parsed.data), "บันทึกค่า KKU SSO แล้ว", "บันทึกค่า KKU SSO ไม่สำเร็จ");
    if (data) { onChange(data); setForm(toSsoForm(data.sso)); }
  };
  const copyRedirect = () => navigator.clipboard.writeText(settings.sso.redirectUri)
    .then(() => pushToast({ title: "คัดลอก Redirect URI แล้ว", tone: "success" }))
    .catch(() => setError("คัดลอกไม่ได้ เลือกข้อความในช่องแล้วคัดลอกเอง"));

  return (
    <SettingsCard id="settings-sso" title="ค่าเชื่อมต่อ KKU SSO" description="กรอกค่าที่ได้จากสำนักเทคโนโลยีดิจิทัล รหัสลับเก็บแบบเข้ารหัสและไม่แสดงซ้ำ" error={error}
      onSubmit={() => void save()}
      footer={<>
        <button type="button" className={UI_BUTTON_SECONDARY} disabled={Boolean(busy) || !settings.sso.clientId}
          onClick={() => void run("test", () => api.post<{ message: string }>(`${INTEGRATIONS_URL}/sso/test`), ({ message }) => message, "ทดสอบการเชื่อมต่อไม่สำเร็จ")}>
          <Spinner on={busy === "test"} />ทดสอบการเชื่อมต่อ
        </button>
        <button type="submit" className={UI_BUTTON_PRIMARY} disabled={Boolean(busy)}><Spinner on={busy === "save"} />บันทึก</button>
      </>}>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <label htmlFor="sso-redirect" className={SETTINGS_LABEL}>Redirect URI</label>
          <div className="flex items-end gap-2">
            <input id="sso-redirect" readOnly value={settings.sso.redirectUri} aria-describedby="sso-redirect-hint" className={`${SETTINGS_INPUT} bg-slate-50`} />
            <button type="button" onClick={() => void copyRedirect()} className={`${UI_ACTION_SECONDARY_COMPACT} !min-h-11 shrink-0`}><Copy className="size-4" aria-hidden />คัดลอก</button>
          </div>
          <p id="sso-redirect-hint" className="mt-1 text-sm leading-6 text-slate-600">ส่งที่อยู่นี้ให้มหาวิทยาลัยลงทะเบียน</p>
        </div>
        <SettingsField {...field("issuerUrl")} className="md:col-span-2" label="ที่อยู่ผู้ให้บริการ (Issuer URL)" type="url" maxLength={300} autoComplete="off" />
        <SettingsField {...field("clientId")} label="Client ID" maxLength={200} autoComplete="off" />
        <SettingsField {...field("clientSecret")} label="Client Secret" type="password" maxLength={1000} autoComplete="new-password" placeholder={secretPlaceholder(settings.sso.clientSecretSet)} />
      </div>
      <details className="mt-4 rounded-xl border border-slate-200 px-4 open:pb-4">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-slate-800">ตั้งค่าขั้นสูง</summary>
        <div className="grid gap-4 pt-1 md:grid-cols-2">
          <SettingsField {...field("scopes")} className="md:col-span-2" label="Scopes" maxLength={300} />
          <SettingsField {...field("emailClaim")} label="ฟิลด์อีเมล" maxLength={80} />
          <SettingsField {...field("allowedEmailDomains")} label="โดเมนอีเมลที่เข้าได้" maxLength={300} placeholder="เช่น kku.ac.th, kkumail.com" hint="เว้นว่างคือทุกโดเมน" />
          <SettingsField {...field("studentIdClaim")} label="ฟิลด์รหัสนักศึกษา" maxLength={80} />
          <SettingsField {...field("employeeIdClaim")} label="ฟิลด์รหัสบุคลากร" maxLength={80} />
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-slate-800 md:col-span-2">
            <AnimatedCheckbox checked={form.trustEmail} onChange={({ target }) => set({ trustEmail: target.checked })} />
            ถือว่าอีเมลจาก KKU SSO ยืนยันแล้ว แม้ผู้ให้บริการไม่ได้ระบุ
          </label>
        </div>
      </details>
    </SettingsCard>
  );
}

const PROVIDERS = [["disabled", "ไม่ส่งอีเมล"], ["smtp", "SMTP"], ["http", "HTTP API"]] as const;

/** วิธีและบัญชีที่ใช้ส่งอีเมลแจ้งเตือน */
export function EmailSettingsCard({ settings, onChange }: CardProps) {
  const { busy, error, setError, run } = useCardAction();
  const { email } = settings;
  const [form, setForm] = useState<EmailForm>(() => toEmailForm(email));
  const set = (next: Partial<EmailForm>) => { setError(""); setForm((current) => ({ ...current, ...next })); };
  const field = (key: Exclude<keyof EmailForm, "provider" | "secure">) => ({ id: `email-${key}`, value: form[key], onChange: (value: string) => set({ [key]: value }) });

  const save = async () => {
    const parsed = parseEmailForm(form, email);
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    const data = await run("save", () => api.put<IntegrationSettings>(`${INTEGRATIONS_URL}/email`, parsed.data), "บันทึกการส่งอีเมลแล้ว", "บันทึกการส่งอีเมลไม่สำเร็จ");
    if (data) { onChange(data); setForm(toEmailForm(data.email)); }
  };

  return (
    <SettingsCard id="settings-email" title="การส่งอีเมล" description="ใช้ส่งอีเมลแจ้งเตือน นัดหมาย และประกาศ การแจ้งเตือนในระบบทำงานตามปกติแม้ไม่ส่งอีเมล"
      action={<span className={`${STATUS_BADGE_COMPACT} ${email.provider === "disabled" ? UI_STATUS_NEUTRAL : UI_STATUS_DONE}`}>{email.provider === "disabled" ? "ไม่ส่งอีเมล" : "เปิดส่งอยู่"}</span>}
      error={error} onSubmit={() => void save()}
      footer={<>
        <button type="button" className={UI_BUTTON_SECONDARY} disabled={Boolean(busy) || email.provider === "disabled"}
          onClick={() => void run("test", () => api.post<{ message: string }>(`${INTEGRATIONS_URL}/email/test`), ({ message }) => message, "ส่งอีเมลทดสอบไม่สำเร็จ")}>
          <Spinner on={busy === "test"} />ส่งอีเมลทดสอบถึงฉัน
        </button>
        <button type="submit" className={UI_BUTTON_PRIMARY} disabled={Boolean(busy)}><Spinner on={busy === "save"} />บันทึก</button>
      </>}>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="email-provider" className={SETTINGS_LABEL}>วิธีส่ง</label>
          <select id="email-provider" value={form.provider} onChange={(event) => set({ provider: event.target.value as EmailForm["provider"] })} className={SETTINGS_INPUT}>
            {PROVIDERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        {form.provider === "smtp" ? (
          <>
            <SettingsField {...field("from")} label="ผู้ส่ง" maxLength={200} placeholder="NUCare <nucare@kku.ac.th>" hint="ใส่อีเมล หรือ ชื่อ <อีเมล>" />
            <SettingsField {...field("host")} label="เซิร์ฟเวอร์อีเมล" maxLength={200} placeholder="smtp.kku.ac.th" autoComplete="off" />
            <SettingsField {...field("port")} label="พอร์ต" inputMode="numeric" maxLength={5} />
            <SettingsField {...field("user")} label="ชื่อผู้ใช้" maxLength={200} autoComplete="off" />
            <SettingsField {...field("password")} label="รหัสผ่าน" type="password" maxLength={1000} autoComplete="new-password" placeholder={secretPlaceholder(email.passwordSet)} />
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-slate-800 md:col-span-2">
              <AnimatedCheckbox checked={form.secure} onChange={({ target }) => set({ secure: target.checked })} />
              เข้ารหัสตั้งแต่เริ่มเชื่อมต่อ (SSL) ใช้กับพอร์ต 465
            </label>
          </>
        ) : null}
        {form.provider === "http" ? (
          <>
            <SettingsField {...field("httpFrom")} label="ผู้ส่ง (ไม่บังคับ)" maxLength={200} placeholder="nucare@kku.ac.th" />
            <SettingsField {...field("url")} className="md:col-span-2" label="ที่อยู่ API" type="url" maxLength={300} placeholder="https://" />
            <SettingsField {...field("token")} className="md:col-span-2" label="โทเคน (ไม่บังคับ)" type="password" maxLength={1000} autoComplete="new-password" placeholder={secretPlaceholder(email.tokenSet)} />
          </>
        ) : null}
      </div>
    </SettingsCard>
  );
}

/** เปิดปิดแชท AI ของนักศึกษา และ key ที่ใช้เรียก KKU AI */
export function AiSettingsCard({ settings, onChange }: CardProps) {
  const { busy, error, setError, run } = useCardAction();
  const { ai } = settings;
  const [form, setForm] = useState<AiForm>(() => toAiForm(ai));
  const set = (next: Partial<AiForm>) => { setError(""); setForm((current) => ({ ...current, ...next })); };
  const field = (key: "apiKey" | "baseUrl") => ({ id: `ai-${key}`, value: form[key], onChange: (value: string) => set({ [key]: value }) });

  const save = async (action: "save" | "toggle") => {
    const enabled = action === "toggle" ? !ai.enabled : ai.enabled;
    const parsed = parseAiForm(form, enabled, ai.apiKeySet);
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    const success = action === "save" ? "บันทึกค่าแชท AI แล้ว" : enabled ? "เปิดแชท AI แล้ว" : "ปิดแชท AI แล้ว";
    const data = await run(action, () => api.put<IntegrationSettings>(`${INTEGRATIONS_URL}/ai`, parsed.data), success, "บันทึกค่าแชท AI ไม่สำเร็จ");
    if (data) { onChange(data); setForm(toAiForm(data.ai)); }
  };

  return (
    <SettingsCard id="settings-ai" title="แชท AI ของนักศึกษา" description="ข้อความที่นักศึกษาพิมพ์ในแชทจะส่งไปที่ KKU AI เพื่อใช้ตอบ ระบบลองเรียก KKU AI ก่อนเปิดใช้ทุกครั้ง"
      action={<span className={`${STATUS_BADGE_COMPACT} ${ai.enabled ? UI_STATUS_DONE : UI_STATUS_NEUTRAL}`}>{ai.enabled ? "เปิดอยู่" : "ปิดอยู่"}</span>}
      error={error} onSubmit={() => void save(ai.enabled ? "save" : "toggle")}
      footer={<>
        <button type="button" className={UI_BUTTON_SECONDARY} disabled={Boolean(busy) || !ai.apiKeySet}
          onClick={() => void run("test", () => api.post<{ message: string }>(`${INTEGRATIONS_URL}/ai/test`), ({ message }) => message, "ทดสอบการเชื่อมต่อไม่สำเร็จ")}>
          <Spinner on={busy === "test"} />ทดสอบการเชื่อมต่อ
        </button>
        <button type="button" className={UI_BUTTON_SECONDARY} disabled={Boolean(busy)} onClick={() => void save(ai.enabled ? "toggle" : "save")}>
          <Spinner on={busy === (ai.enabled ? "toggle" : "save")} />{ai.enabled ? "ปิดแชท AI" : "บันทึกโดยยังไม่เปิด"}
        </button>
        <button type="submit" className={UI_BUTTON_PRIMARY} disabled={Boolean(busy)}>
          <Spinner on={busy === (ai.enabled ? "save" : "toggle")} />{ai.enabled ? "บันทึก" : "บันทึกและเปิดใช้"}
        </button>
      </>}>
      <div className="grid gap-4 md:grid-cols-2">
        <SettingsField {...field("apiKey")} label="API key ของ KKU AI" type="password" maxLength={1000} autoComplete="new-password" placeholder={secretPlaceholder(ai.apiKeySet)} hint="เก็บแบบเข้ารหัสและไม่แสดงซ้ำ" />
        <div>
          <label htmlFor="ai-model" className={SETTINGS_LABEL}>โมเดล</label>
          <select id="ai-model" value={form.model} onChange={(event) => set({ model: event.target.value })} className={SETTINGS_INPUT}>
            {ai.models.map((model) => <option key={model} value={model}>{model}</option>)}
          </select>
        </div>
      </div>
      <details className="mt-4 rounded-xl border border-slate-200 px-4 open:pb-4">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-slate-800">ตั้งค่าขั้นสูง</summary>
        <SettingsField {...field("baseUrl")} className="pt-1" label="ที่อยู่ API" type="url" maxLength={300} autoComplete="off" hint="เปลี่ยนที่อยู่แล้วต้องกรอก API key ใหม่" />
      </details>
    </SettingsCard>
  );
}
