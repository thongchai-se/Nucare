"use client";

import { useState, type FormEvent } from "react";
import { Globe, LayoutTemplate } from "lucide-react";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { HOME_SECTIONS, HOME_TEXTS, type HomeSection, type HomeTexts } from "@/lib/site-settings";
import { SEO_PAGES, type SeoPages } from "@/lib/seo-pages";
import { UI_BUTTON_PRIMARY } from "@/lib/ui-classes";

export type WebsiteSettingsValue = {
  gaMeasurementId?: string;
  seoPages?: SeoPages;
  hiddenHomeSections?: HomeSection[];
  homeTexts?: HomeTexts;
};

const SETTINGS_URL = "/api/admin/system/settings";
const card = "scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const emptySeo = () => Object.fromEntries(SEO_PAGES.map(({ path }) => [path, { title: "", description: "" }])) as SeoPages;

function TextField({ id, label, value, onChange, hint, multiline = false, ...input }: {
  id: string; label: string; value: string; onChange: (value: string) => void; hint?: string; multiline?: boolean;
  maxLength: number; placeholder?: string; type?: string; disabled?: boolean;
}) {
  const shared = {
    ...input, id, value, "aria-describedby": hint ? `${id}-hint` : undefined,
    className: "mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm placeholder:text-slate-500 focus:border-[#0057A8] focus:outline-none focus:ring-2 focus:ring-[#0057A8]/30",
  };
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-slate-600">{label}</label>
      {multiline ? <textarea {...shared} rows={2} onChange={(event) => onChange(event.target.value)} />
        : <input {...shared} onChange={(event) => onChange(event.target.value)} />}
      {hint ? <p id={`${id}-hint`} className="mt-1 text-xs leading-5 text-slate-600">{hint}</p> : null}
    </div>
  );
}

/** บันทึกทีละการ์ด ค่าที่พิมพ์ค้างในการ์ดอื่นจึงไม่ถูกส่งไปด้วย */
function useSettingsSave(success: string) {
  const { pushToast } = useDashboardToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = async (patch: WebsiteSettingsValue) => {
    setSaving(true);
    setError("");
    try {
      const { data } = await api.patch<WebsiteSettingsValue>(SETTINGS_URL, patch);
      pushToast({ title: success, tone: "success" });
      return data;
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ กรุณาตรวจข้อมูลแล้วลองใหม่"));
      return null;
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, setError, save };
}

/** ส่วนของหน้าแรก Meta ของหน้าสาธารณะ และรหัส Google Analytics */
export function WebsiteSettings({ settings }: { settings: WebsiteSettingsValue }) {
  const [seoPages, setSeoPages] = useState<SeoPages>(() => ({ ...emptySeo(), ...settings.seoPages }));
  const [gaMeasurementId, setGaMeasurementId] = useState(settings.gaMeasurementId ?? "");
  const [hiddenSections, setHiddenSections] = useState<HomeSection[]>(settings.hiddenHomeSections ?? []);
  const [homeTexts, setHomeTexts] = useState<HomeTexts>(() => ({ heading: "", assessmentTitle: "", assessmentDescription: "", supportHeading: "", ...settings.homeTexts }));
  const homeSave = useSettingsSave("บันทึกหน้าแรกแล้ว");
  const webSave = useSettingsSave("บันทึกการตั้งค่าเว็บไซต์แล้ว");

  const saveWebsite = async (event: FormEvent) => {
    event.preventDefault();
    const id = gaMeasurementId.trim().toUpperCase();
    if (id && !/^G-[A-Z0-9]{4,20}$/.test(id)) {
      webSave.setError("รหัส Google Analytics ต้องขึ้นต้นด้วย G- เช่น G-ABC123DEF4");
      return;
    }
    const data = await webSave.save({ gaMeasurementId: id, seoPages });
    if (data) {
      setGaMeasurementId(data.gaMeasurementId ?? "");
      setSeoPages({ ...emptySeo(), ...data.seoPages });
    }
  };

  const saveHome = async (event: FormEvent) => {
    event.preventDefault();
    const data = await homeSave.save({ hiddenHomeSections: hiddenSections, homeTexts });
    if (data) {
      setHiddenSections(data.hiddenHomeSections ?? []);
      if (data.homeTexts) setHomeTexts(data.homeTexts);
    }
  };

  return (
    <>
      <form id="settings-home" noValidate className={card} onSubmit={saveHome}>
        <div className="mb-1 flex items-center gap-2">
          <LayoutTemplate className="h-5 w-5 text-[#0057A8]" aria-hidden />
          <h3 className="font-bold text-slate-800">หน้าแรก</h3>
        </div>
        <p className="mb-3 text-sm leading-6 text-slate-600">แถบสายด่วนสุขภาพจิตแสดงเสมอ</p>
        <fieldset disabled={homeSave.saving} className="relative grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
          <legend className="sr-only">ส่วนที่แสดงบนหน้าแรก</legend>
          {HOME_SECTIONS.map(({ value, label }) => (
            <label key={value} className="flex min-h-11 items-center gap-3 text-sm font-medium text-slate-800">
              <AnimatedCheckbox checked={!hiddenSections.includes(value)}
                onChange={({ target }) => {
                  homeSave.setError("");
                  setHiddenSections((current) => target.checked ? current.filter((section) => section !== value) : [...current, value]);
                }} />
              {label}
            </label>
          ))}
        </fieldset>
        <fieldset disabled={homeSave.saving} className="mt-4 grid gap-4 border-t border-slate-200 pt-4 md:grid-cols-2">
          <legend className="sr-only">ข้อความบนหน้าแรก</legend>
          {HOME_TEXTS.map(({ key, label, text, maxLength }) => (
            <TextField key={key} id={`home-text-${key}`} label={label} value={homeTexts[key]} maxLength={maxLength} placeholder={text}
              onChange={(value) => { homeSave.setError(""); setHomeTexts({ ...homeTexts, [key]: value }); }} />
          ))}
        </fieldset>
        {homeSave.error ? <InlineAlert className="mt-3">{homeSave.error}</InlineAlert> : null}
        <button type="submit" className={`${UI_BUTTON_PRIMARY} mt-4`} disabled={homeSave.saving}>บันทึกหน้าแรก</button>
      </form>

      <form id="settings-website" noValidate className={card} onSubmit={saveWebsite}>
        <div className="mb-1 flex items-center gap-2">
          <Globe className="h-5 w-5 text-[#0057A8]" aria-hidden />
          <h3 className="font-bold text-slate-800">การค้นหาและสถิติเว็บไซต์</h3>
        </div>
        <p className="mb-4 text-sm leading-6 text-slate-600">ข้อความที่แสดงบน Google และตอนแชร์ลิงก์ เว้นว่างไว้จะใช้ข้อความตัวอย่างในช่อง</p>
        <div className="divide-y divide-slate-200 border-y border-slate-200">
          {SEO_PAGES.map((page) => {
            const value = seoPages[page.path];
            const update = (change: Partial<typeof value>) => {
              webSave.setError("");
              setSeoPages({ ...seoPages, [page.path]: { ...value, ...change } });
            };
            return (
              <fieldset key={page.path} className="grid gap-3 py-4 md:grid-cols-[9rem_minmax(0,1fr)]" disabled={webSave.saving}>
                <legend className="contents"><span className="text-sm font-semibold text-slate-800">{page.label}</span></legend>
                <div className="grid gap-3">
                  <TextField id={`seo-title-${page.path}`} label="Meta Title" value={value.title} maxLength={70} placeholder={page.title} onChange={(title) => update({ title })} />
                  <TextField id={`seo-description-${page.path}`} label="Meta Description" multiline value={value.description} maxLength={200} placeholder={page.description} onChange={(description) => update({ description })} />
                </div>
              </fieldset>
            );
          })}
        </div>
        <div className="mt-4 max-w-md">
          <TextField id="ga-measurement-id" label="Google Analytics Measurement ID" value={gaMeasurementId} maxLength={30} placeholder="G-XXXXXXXXXX" disabled={webSave.saving}
            hint="นับเฉพาะหน้าสาธารณะ และเฉพาะผู้ที่ยอมรับคุกกี้เพื่อการวิเคราะห์" onChange={(value) => { webSave.setError(""); setGaMeasurementId(value); }} />
        </div>
        {webSave.error ? <InlineAlert className="mt-3">{webSave.error}</InlineAlert> : null}
        <button type="submit" className={`${UI_BUTTON_PRIMARY} mt-4`} disabled={webSave.saving}>บันทึกการตั้งค่าเว็บไซต์</button>
      </form>
    </>
  );
}
