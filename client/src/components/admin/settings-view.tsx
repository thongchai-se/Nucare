"use client";

import { formatThaiDateTime } from "@/lib/student-dashboard";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  Archive,
  HardDrive,
  Mail,
  RefreshCw,
  Server,
} from "lucide-react";
import { AcademicCalendarSettings } from "@/components/admin/academic-calendar-settings";
import { AiSettingsCard, EmailSettingsCard, INTEGRATIONS_URL, LoginMethodsCard, SsoSettingsCard } from "@/components/admin/integration-settings";
import { SETTINGS_INPUT, SETTINGS_LABEL, SettingsCard } from "@/components/admin/settings-card";
import { WebsiteSettings, type WebsiteSettingsValue } from "@/components/admin/website-settings";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { UiChipGroup } from "@/components/ui/ui-chip-group";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { getApiErrorMessage } from "@/lib/api-error";
import {
  CHAT_DAY_OPTIONS,
  chatHoursSettingsSchema,
  type ChatHoursSettings,
} from "@/lib/open-consultation";
import type { IntegrationSettings } from "@/lib/integration-settings";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import {
  UI_ACTION_SECONDARY_COMPACT, UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_DIALOG_CANCEL, UI_DIALOG_DANGER, UI_FILTER_CHIP,
  UI_PAGE_DESCRIPTION, UI_PAGE_TITLE, UI_STATUS_DONE, UI_STATUS_PENDING,
} from "@/lib/ui-classes";
import api from "@/lib/axios";
import { backupStatusText, type BackupStatus } from "@/lib/backup-status";

type SettingsTab = "system" | "login" | "email" | "ai" | "hours" | "website";

const SETTINGS_TABS: Array<{ value: SettingsTab; label: string; hint: string }> = [
  { value: "system", label: "ระบบ", hint: "ดูสถานะระบบ และปิดปรับปรุงเมื่อจำเป็น" },
  { value: "login", label: "การเข้าสู่ระบบ", hint: "เลือกวิธีเข้าสู่ระบบ และตั้งค่า KKU SSO" },
  { value: "email", label: "อีเมล", hint: "ตั้งบัญชีที่ใช้ส่งอีเมล แล้วทดสอบก่อนใช้จริง" },
  { value: "ai", label: "แชท AI", hint: "ใส่ API key ของ KKU AI แล้วเปิดแชทให้นักศึกษา" },
  { value: "hours", label: "เวลาทำการ", hint: "ตั้งเวลาแชทของผู้เชี่ยวชาญ และวันเริ่มภาคเรียน" },
  { value: "website", label: "เว็บไซต์", hint: "ข้อมูลติดต่อคณะ หน้าแรก และข้อความบน Google" },
];

const MAINTENANCE_CONFIRM_PHRASE = "ปิดปรับปรุง";

type SystemHealth = {
  ok: boolean;
  api: { ok: boolean };
  database: { ok: boolean; latencyMs: number | null };
  backup?: BackupStatus | null;
  email?: { enabled: boolean };
  timestamp: string;
};

type SiteSettingsAdmin = WebsiteSettingsValue & {
  maintenanceEnabled: boolean;
  maintenanceMessage: string;
  facultyNameTh: string;
  universityNameTh: string;
  facultyEnglishBanner: string;
  contactAddress: string;
  contactPhoneDisplay: string;
  contactPhoneTel: string;
  contactFaxDisplay: string;
  contactOfficeHoursLabel: string;
  contactOfficeHours: string;
  chatEnabled: boolean;
  chatDays: number[];
  chatStart: string;
  chatEnd: string;
  updatedAt: string;
};

type BrandFormState = {
  facultyNameTh: string;
  universityNameTh: string;
  facultyEnglishBanner: string;
  contactAddress: string;
  contactPhoneDisplay: string;
  contactPhoneTel: string;
  contactFaxDisplay: string;
  contactOfficeHoursLabel: string;
  contactOfficeHours: string;
};

/** หน้าตั้งค่าระบบแอดมิน — สุขภาพระบบ โหมดปิดปรับปรุง และข้อมูลคณะ */
export function SettingsView() {
  const { pushToast } = useDashboardToast();
  // ลิงก์จากหน้าอื่นเปิดแท็บที่ต้องแก้ได้เลย เช่น ?view=settings&tab=email
  const requestedTab = useSearchParams().get("tab");
  const [tab, setTab] = useState<SettingsTab>(() => SETTINGS_TABS.find(({ value }) => value === requestedTab)?.value ?? "system");
  const [integrations, setIntegrations] = useState<IntegrationSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [settings, setSettings] = useState<SiteSettingsAdmin | null>(null);
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState("");
  const [maintenanceError, setMaintenanceError] = useState<string | null>(null);
  const [brandForm, setBrandForm] = useState<BrandFormState | null>(null);
  const [brandError, setBrandError] = useState<string | null>(null);
  const [chatForm, setChatForm] = useState<ChatHoursSettings | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [savingMaintenance, setSavingMaintenance] = useState(false);
  const [savingBrand, setSavingBrand] = useState(false);
  const [savingChat, setSavingChat] = useState(false);
  const [confirmCloseMaintenance, setConfirmCloseMaintenance] = useState(false);
  const [confirmOpenSystem, setConfirmOpenSystem] = useState(false);
  const [maintenanceConfirmText, setMaintenanceConfirmText] = useState("");

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const response = await api.get<SystemHealth>("/api/admin/system/health");
      setHealth(response.data);
    } catch (err) {
      setHealthError(getApiErrorMessage(err, "โหลดสถานะระบบไม่สำเร็จ"));
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [settingsRes, healthRes, integrationsRes] = await Promise.all([
        api.get<SiteSettingsAdmin>("/api/admin/system/settings"),
        api.get<SystemHealth>("/api/admin/system/health"),
        api.get<IntegrationSettings>(INTEGRATIONS_URL),
      ]);
      setIntegrations(integrationsRes.data);

      const nextSettings = settingsRes.data;
      setSettings(nextSettings);
      setMaintenanceEnabled(nextSettings.maintenanceEnabled);
      setMaintenanceMessage(nextSettings.maintenanceMessage);
      setBrandForm({
        facultyNameTh: nextSettings.facultyNameTh,
        universityNameTh: nextSettings.universityNameTh,
        facultyEnglishBanner: nextSettings.facultyEnglishBanner,
        contactAddress: nextSettings.contactAddress,
        contactPhoneDisplay: nextSettings.contactPhoneDisplay,
        contactPhoneTel: nextSettings.contactPhoneTel,
        contactFaxDisplay: nextSettings.contactFaxDisplay,
        contactOfficeHoursLabel: nextSettings.contactOfficeHoursLabel,
        contactOfficeHours: nextSettings.contactOfficeHours,
      });
      setChatForm({
        chatEnabled: nextSettings.chatEnabled ?? true,
        chatDays: Array.isArray(nextSettings.chatDays) ? [...nextSettings.chatDays].sort((a, b) => a - b) : [1, 2, 3, 4, 5],
        chatStart: nextSettings.chatStart ?? "08:30",
        chatEnd: nextSettings.chatEnd ?? "16:30",
      });
      setHealth(healthRes.data);
    } catch (err) {
      setLoadError(getApiErrorMessage(err, "โหลดการตั้งค่าระบบไม่สำเร็จ"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  /** สลับโหมดปิดปรับปรุงหลังยืนยันแล้ว */
  const applyMaintenanceToggle = async (nextEnabled: boolean) => {
    setSavingMaintenance(true);
    setMaintenanceError(null);
    try {
      const response = await api.patch<SiteSettingsAdmin>("/api/admin/system/settings", {
        maintenanceEnabled: nextEnabled,
        maintenanceMessage,
      });
      setSettings(response.data);
      setMaintenanceEnabled(response.data.maintenanceEnabled);
      setMaintenanceMessage(response.data.maintenanceMessage);
      setConfirmCloseMaintenance(false);
      setConfirmOpenSystem(false);
      setMaintenanceConfirmText("");
      pushToast({
        title: nextEnabled ? "ปิดปรับปรุงระบบแล้ว" : "เปิดระบบแล้ว",
        tone: "success",
      });
    } catch (err) {
      setMaintenanceError(
        getApiErrorMessage(
          err,
          nextEnabled ? "ปิดปรับปรุงไม่สำเร็จ" : "เปิดระบบไม่สำเร็จ"
        )
      );
    } finally {
      setSavingMaintenance(false);
    }
  };

  const requestMaintenanceToggle = () => {
    setMaintenanceError(null);
    if (maintenanceEnabled) {
      setConfirmOpenSystem(true);
      return;
    }
    setMaintenanceConfirmText("");
    setConfirmCloseMaintenance(true);
  };

  /** บันทึกเฉพาะข้อความแจ้ง โดยไม่สลับสถานะโหมด */
  const saveMaintenanceMessage = async () => {
    setSavingMaintenance(true);
    setMaintenanceError(null);
    try {
      const response = await api.patch<SiteSettingsAdmin>("/api/admin/system/settings", {
        maintenanceMessage,
      });
      setSettings(response.data);
      setMaintenanceMessage(response.data.maintenanceMessage);
      pushToast({ title: "บันทึกข้อความแจ้งแล้ว", tone: "success" });
    } catch (err) {
      setMaintenanceError(getApiErrorMessage(err, "บันทึกข้อความไม่สำเร็จ"));
    } finally {
      setSavingMaintenance(false);
    }
  };

  const toggleChatDay = (day: number) => {
    if (!chatForm) return;
    setChatError(null);
    const hasDay = chatForm.chatDays.includes(day);
    const nextDays = hasDay
      ? chatForm.chatDays.filter((item) => item !== day)
      : [...chatForm.chatDays, day].sort((left, right) => left - right);
    setChatForm({ ...chatForm, chatDays: nextDays });
  };

  /** ตรวจด้วย Zod ก่อนบันทึกเวลาทำการแชทผู้เชี่ยวชาญ */
  const saveChatHours = async () => {
    if (!chatForm) return;
    const parsed = chatHoursSettingsSchema.safeParse(chatForm);
    if (!parsed.success) {
      setChatError(parsed.error.issues[0]?.message ?? "กรุณาตรวจสอบเวลาทำการแชท");
      return;
    }
    setSavingChat(true);
    setChatError(null);
    try {
      const response = await api.patch<SiteSettingsAdmin>("/api/admin/system/settings", parsed.data);
      setSettings(response.data);
      setChatForm({
        chatEnabled: response.data.chatEnabled,
        chatDays: [...response.data.chatDays].sort((left, right) => left - right),
        chatStart: response.data.chatStart,
        chatEnd: response.data.chatEnd,
      });
      pushToast({ title: "บันทึกเวลาทำการแชทแล้ว", tone: "success" });
    } catch (err) {
      setChatError(getApiErrorMessage(err, "บันทึกเวลาทำการแชทไม่สำเร็จ"));
    } finally {
      setSavingChat(false);
    }
  };

  const saveBrand = async () => {
    if (!brandForm) return;
    setSavingBrand(true);
    setBrandError(null);
    try {
      const response = await api.patch<SiteSettingsAdmin>("/api/admin/system/settings", brandForm);
      setSettings(response.data);
      setBrandForm({
        facultyNameTh: response.data.facultyNameTh,
        universityNameTh: response.data.universityNameTh,
        facultyEnglishBanner: response.data.facultyEnglishBanner,
        contactAddress: response.data.contactAddress,
        contactPhoneDisplay: response.data.contactPhoneDisplay,
        contactPhoneTel: response.data.contactPhoneTel,
        contactFaxDisplay: response.data.contactFaxDisplay,
        contactOfficeHoursLabel: response.data.contactOfficeHoursLabel,
        contactOfficeHours: response.data.contactOfficeHours,
      });
      pushToast({ title: "บันทึกข้อมูลคณะแล้ว", tone: "success" });
    } catch (err) {
      setBrandError(getApiErrorMessage(err, "บันทึกข้อมูลคณะไม่สำเร็จ"));
    } finally {
      setSavingBrand(false);
    }
  };

  if (loading) {
    return <InlineLoader label="กำลังโหลดการตั้งค่าระบบ" variant="form" className="py-16" />;
  }

  return (
    <div className="space-y-6">
      <ConfirmDialog
        open={confirmOpenSystem}
        loading={savingMaintenance}
        title="ยืนยันเปิดระบบ"
        description="ผู้ใช้ทั่วไปจะเข้าใช้งานได้อีกครั้งหลังเปิดระบบ"
        confirmLabel="เปิดระบบ"
        cancelLabel="ยกเลิก"
        tone="primary"
        onCancel={() => {
          if (!savingMaintenance) {
            setConfirmOpenSystem(false);
          }
        }}
        onConfirm={() => {
          void applyMaintenanceToggle(false);
        }}
      />

      {confirmCloseMaintenance ? (
        <AppDialogShell
          labelledBy="maintenance-confirm-title"
          describedBy="maintenance-confirm-description"
          panelClassName="max-w-md"
          zIndexClassName="z-[10001]"
          onEscape={
            savingMaintenance
              ? undefined
              : () => {
                  setConfirmCloseMaintenance(false);
                  setMaintenanceConfirmText("");
                }
          }
        >
          <div className="relative px-6 pb-6 pt-8 sm:px-8">
            <h2 id="maintenance-confirm-title" className="text-lg font-bold text-slate-900">
              ยืนยันปิดปรับปรุงระบบ
            </h2>
            <p id="maintenance-confirm-description" className="mt-3 text-sm leading-6 text-slate-600">
              ผู้ใช้ทั่วไปจะเข้าใช้งานไม่ได้จนกว่าจะเปิดระบบอีกครั้ง พิมพ์{" "}
              <span className="font-semibold text-slate-900">{MAINTENANCE_CONFIRM_PHRASE}</span>{" "}
              เพื่อยืนยัน
            </p>
            <input
              value={maintenanceConfirmText}
              onChange={(event) => setMaintenanceConfirmText(event.target.value)}
              className="mt-4 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#0057A8] focus:ring-2 focus:ring-[#0057A8]/30"
              placeholder={`พิมพ์ ${MAINTENANCE_CONFIRM_PHRASE}`}
              autoComplete="off"
              disabled={savingMaintenance}
            />
            <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse sm:justify-center">
              <button
                type="button"
                className={UI_DIALOG_DANGER}
                disabled={
                  savingMaintenance ||
                  maintenanceConfirmText.trim() !== MAINTENANCE_CONFIRM_PHRASE
                }
                onClick={() => {
                  void applyMaintenanceToggle(true);
                }}
              >
                <ConfirmSubmitLabel busy={savingMaintenance}>ปิดปรับปรุง</ConfirmSubmitLabel>
              </button>
              <button
                type="button"
                className={UI_DIALOG_CANCEL}
                disabled={savingMaintenance}
                onClick={() => {
                  setConfirmCloseMaintenance(false);
                  setMaintenanceConfirmText("");
                }}
              >
                ยกเลิก
              </button>
            </div>
          </div>
        </AppDialogShell>
      ) : null}

      <div>
        <h1 className={UI_PAGE_TITLE}>ตั้งค่าระบบ</h1>
        <p className={UI_PAGE_DESCRIPTION}>{SETTINGS_TABS.find(({ value }) => value === tab)?.hint}</p>
      </div>
      <UiChipGroup options={SETTINGS_TABS} value={tab} onChange={setTab} />

      {loadError ? (
        <InlineAlert tone="error">{loadError}</InlineAlert>
      ) : null}

      {/* ซ่อนแทนการถอดออก ค่าที่พิมพ์ค้างในแท็บอื่นจึงไม่หาย */}
      <div hidden={tab !== "system"} className="space-y-5">
      <SettingsCard id="settings-status" title="สถานะระบบ" error={healthError}
        description={health?.timestamp ? `ตรวจล่าสุด ${formatThaiDateTime(health.timestamp)}` : undefined}
        action={
          <button type="button" className={UI_ACTION_SECONDARY_COMPACT} onClick={() => void loadHealth()} disabled={healthLoading}>
            <RefreshCw className="size-4" aria-hidden />รีเฟรช
          </button>
        }>
        {healthLoading && health && <LoadingStatus label="กำลังอัปเดตสถานะระบบ" />}
        {healthLoading && !health ? <InlineLoader variant="cards" rows={2} label="กำลังโหลดสถานะระบบ" /> : (
        <div className="grid gap-3 sm:grid-cols-2">
          <StatusCard
            icon={<Server className="h-4 w-4" />}
            label="API"
            value={health?.api.ok ? "ปกติ" : "ไม่พร้อม"}
            ok={Boolean(health?.api.ok)}
          />
          <StatusCard
            icon={<HardDrive className="h-4 w-4" />}
            label="ฐานข้อมูล"
            value={
              health?.database.ok
                ? health.database.latencyMs != null
                  ? `${health.database.latencyMs} ms`
                  : "ปกติ"
                : "เชื่อมต่อไม่ได้"
            }
            ok={Boolean(health?.database.ok)}
          />
          {health?.backup ? (
            <StatusCard
              icon={<Archive className="h-4 w-4" />}
              label="สำรองข้อมูล"
              value={backupStatusText(health.backup)}
              ok={health.backup.ok}
            />
          ) : null}
          {health?.email ? (
            <StatusCard
              icon={<Mail className="h-4 w-4" />}
              label="อีเมลแจ้งเตือน"
              value={health.email.enabled ? "เปิดส่งแล้ว" : "ยังไม่ได้ตั้งค่า"}
              ok={health.email.enabled}
            />
          ) : null}
        </div>
        )}
      </SettingsCard>

      <SettingsCard id="settings-maintenance" title="ปิดปรับปรุง" description="เมื่อปิดปรับปรุง ผู้ใช้ทั่วไปเข้าไม่ได้ ผู้ดูแลระบบยังเข้าได้" error={maintenanceError}
        action={<span className={`${STATUS_BADGE_COMPACT} ${maintenanceEnabled ? UI_STATUS_PENDING : UI_STATUS_DONE}`}>{maintenanceEnabled ? "ปิดปรับปรุงอยู่" : "เปิดใช้งานปกติ"}</span>}
        footer={<>
          <button type="button" className={UI_BUTTON_SECONDARY} onClick={() => void saveMaintenanceMessage()} disabled={savingMaintenance}>บันทึกข้อความ</button>
          <button type="button" className={UI_BUTTON_PRIMARY} onClick={requestMaintenanceToggle} disabled={savingMaintenance}>
            {savingMaintenance ? <span className="loader h-4 w-4 text-white" aria-hidden="true" /> : null}
            {maintenanceEnabled ? "เปิดระบบ" : "ปิดปรับปรุง"}
          </button>
        </>}>
        <label className={SETTINGS_LABEL} htmlFor="maintenance-message">
          ข้อความแจ้งผู้ใช้
        </label>
        <textarea
          id="maintenance-message"
          className={`${SETTINGS_INPUT} min-h-24`}
          value={maintenanceMessage}
          onChange={(event) => setMaintenanceMessage(event.target.value)}
          maxLength={500}
          placeholder="ระบบกำลังปิดปรับปรุงชั่วคราว กรุณาลองใหม่ภายหลัง"
        />
      </SettingsCard>
      </div>

      {integrations ? (
        <>
          <div hidden={tab !== "login"} className="space-y-5">
            <LoginMethodsCard settings={integrations} onChange={setIntegrations} />
            <SsoSettingsCard settings={integrations} onChange={setIntegrations} />
          </div>
          <div hidden={tab !== "email"}>
            <EmailSettingsCard settings={integrations} onChange={(next) => { setIntegrations(next); void loadHealth(); }} />
          </div>
          <div hidden={tab !== "ai"}>
            <AiSettingsCard settings={integrations} onChange={setIntegrations} />
          </div>
        </>
      ) : null}

      <div hidden={tab !== "hours"} className="space-y-5">
      <SettingsCard id="settings-chat" title="เวลาทำการแชทผู้เชี่ยวชาญ" description="ห้องสนทนาที่เปิดอยู่แล้วคุยต่อได้จนจบแม้เลยเวลาปิด" error={chatError}
        footer={
          <button type="button" className={UI_BUTTON_PRIMARY} onClick={() => void saveChatHours()} disabled={savingChat || !chatForm}>
            {savingChat ? <span className="loader h-4 w-4 text-white" aria-hidden="true" /> : null}บันทึกเวลาทำการแชท
          </button>
        }>
        {chatForm ? (
          <div className="space-y-4">
            <label className="flex cursor-pointer items-center gap-3 text-sm font-medium text-slate-800">
              <AnimatedCheckbox
                checked={chatForm.chatEnabled}
                onChange={() => {
                  setChatError(null);
                  setChatForm({ ...chatForm, chatEnabled: !chatForm.chatEnabled });
                }}
              />
              <span>เปิดรับการเปิดห้องแชทใหม่กับผู้เชี่ยวชาญ</span>
            </label>

            <div>
              <p className={SETTINGS_LABEL}>วันเปิดทำการ</p>
              <div role="group" aria-label="วันเปิดทำการแชท" className="mt-1.5 flex flex-wrap gap-2">
                {CHAT_DAY_OPTIONS.map((option) => {
                  const active = chatForm.chatDays.includes(option.value);
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={active}
                      disabled={savingChat}
                      onClick={() => toggleChatDay(option.value)}
                      className={`${UI_FILTER_CHIP.base} min-h-10 ${
                        active ? UI_FILTER_CHIP.active : UI_FILTER_CHIP.inactive
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={SETTINGS_LABEL} htmlFor="chat-start-time">
                  เวลาเริ่มเปิดรับแชท
                </label>
                <input
                  id="chat-start-time"
                  type="time"
                  step={60}
                  value={chatForm.chatStart}
                  onChange={(event) => {
                    setChatError(null);
                    setChatForm({ ...chatForm, chatStart: event.target.value });
                  }}
                  className={`${SETTINGS_INPUT} tabular-nums`}
                />
              </div>
              <div>
                <label className={SETTINGS_LABEL} htmlFor="chat-end-time">
                  เวลาปิดรับแชท
                </label>
                <input
                  id="chat-end-time"
                  type="time"
                  step={60}
                  value={chatForm.chatEnd}
                  onChange={(event) => {
                    setChatError(null);
                    setChatForm({ ...chatForm, chatEnd: event.target.value });
                  }}
                  className={`${SETTINGS_INPUT} tabular-nums`}
                />
              </div>
            </div>
          </div>
        ) : null}
      </SettingsCard>

      <AcademicCalendarSettings />
      </div>

      <div hidden={tab !== "website"} className="space-y-5">
      <SettingsCard id="settings-contact" title="ข้อมูลติดต่อคณะ" error={brandError}
        description={settings?.updatedAt ? `แสดงท้ายเว็บไซต์ แก้ล่าสุด ${formatThaiDateTime(settings.updatedAt)}` : "แสดงท้ายเว็บไซต์"}
        footer={
          <button type="button" className={UI_BUTTON_PRIMARY} onClick={() => void saveBrand()} disabled={savingBrand || !brandForm}>
            {savingBrand ? <span className="loader h-4 w-4 text-white" aria-hidden="true" /> : null}บันทึกข้อมูลคณะ
          </button>
        }>
        {brandForm ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Field
              label="ชื่อคณะ (ไทย)"
              value={brandForm.facultyNameTh}
              onChange={(value) => setBrandForm({ ...brandForm, facultyNameTh: value })}
            />
            <Field
              label="ชื่อมหาวิทยาลัย (ไทย)"
              value={brandForm.universityNameTh}
              onChange={(value) => setBrandForm({ ...brandForm, universityNameTh: value })}
            />
            <Field
              className="md:col-span-2"
              label="ชื่อคณะและมหาวิทยาลัย (อังกฤษ)"
              value={brandForm.facultyEnglishBanner}
              onChange={(value) => setBrandForm({ ...brandForm, facultyEnglishBanner: value })}
            />
            <Field
              className="md:col-span-2"
              label="ที่อยู่"
              value={brandForm.contactAddress}
              onChange={(value) => setBrandForm({ ...brandForm, contactAddress: value })}
              multiline
            />
            <Field
              label="โทรศัพท์ที่แสดง"
              value={brandForm.contactPhoneDisplay}
              onChange={(value) => setBrandForm({ ...brandForm, contactPhoneDisplay: value })}
            />
            <Field
              label="เบอร์ที่โทรออกเมื่อกด"
              value={brandForm.contactPhoneTel}
              onChange={(value) => setBrandForm({ ...brandForm, contactPhoneTel: value })}
            />
            <Field
              label="แฟกซ์"
              value={brandForm.contactFaxDisplay}
              onChange={(value) => setBrandForm({ ...brandForm, contactFaxDisplay: value })}
            />
            <Field
              label="หัวข้อเวลาทำการ"
              value={brandForm.contactOfficeHoursLabel}
              onChange={(value) => setBrandForm({ ...brandForm, contactOfficeHoursLabel: value })}
            />
            <Field
              className="md:col-span-2"
              label="เวลาทำการ"
              value={brandForm.contactOfficeHours}
              onChange={(value) => setBrandForm({ ...brandForm, contactOfficeHours: value })}
            />
          </div>
        ) : null}
      </SettingsCard>
      {settings ? <WebsiteSettings settings={settings} /> : null}
      </div>
    </div>
  );
}

function StatusCard({
  icon,
  label,
  value,
  ok,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  ok: boolean;
}) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
      <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
        {icon}
        {label}
      </div>
      <p className={`mt-1 text-sm font-bold ${ok ? "text-emerald-700" : "text-amber-700"}`}>{value}</p>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  multiline,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  className?: string;
}) {
  const id = `field-${label}`;
  return (
    <div className={className}>
      <label className={SETTINGS_LABEL} htmlFor={id}>
        {label}
      </label>
      {multiline ? (
        <textarea
          id={id}
          className={`${SETTINGS_INPUT} min-h-24`}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          id={id}
          className={SETTINGS_INPUT}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}
