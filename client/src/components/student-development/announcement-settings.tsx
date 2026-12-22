"use client";

import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { SiteAnnouncementDialog } from "@/components/site-announcement-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { useSiteSettings } from "@/context/site-settings.context";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import {
  announcementFieldsSchema,
  announcementContentSchema,
  DEFAULT_ANNOUNCEMENT_SNOOZE_DAYS,
  surveyReminderFieldsSchema,
  type AnnouncementContent,
  type PublicAnnouncement,
  type StudentAnnouncement,
  type SurveyReminderFields,
} from "@/lib/site-announcements";
import { readFileAsDataUrl } from "@/lib/site-media-api";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_FILTER_CHIP } from "@/lib/ui-classes";
import type { SurveyStatus } from "@/types/survey";

const endpoint = "/api/student-development/announcements";
const inputClass = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100";
const labelClass = "block space-y-1 text-sm font-medium text-slate-700";
const editorClass = "min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6";
const editorTitleClass = "text-lg font-semibold text-slate-950 sm:text-xl";
const footerClass = "flex flex-wrap gap-2 border-t border-slate-200 pt-4";
const settingsTabs = ["หน้าเว็บ", "หน้านักศึกษา", "แบบสอบถาม"] as const;
const surveyReminderOptions = [
  {
    value: "legacy",
    label: "เตือนตามการแจ้งเตือนของนักศึกษา",
    hint: "แสดงแบบสอบถามที่ค้างทำเมื่อนักศึกษามีแจ้งเตือนที่ยังไม่ได้รับทราบ",
  },
  {
    value: "selected",
    label: "เลือกแบบสอบถามที่จะเตือน",
    hint: "แสดงแบบที่เลือกและยังเปิดรับคำตอบ เฉพาะนักศึกษาที่มีสิทธิ์ทำและยังไม่ได้ส่ง",
  },
  {
    value: "off",
    label: "ปิดการเตือน",
    hint: "นักศึกษายังเปิดทำแบบสอบถามได้จากหน้าแบบประเมิน",
  },
] as const;
type SurveyOption = { id: string; title: string; status: SurveyStatus };
type Settings = { public: PublicAnnouncement; student: StudentAnnouncement; surveys: SurveyOption[] };
type StudentPatch = (AnnouncementContent & { audience: "student" }) | (SurveyReminderFields & { audience: "surveyReminder" });
type StudentEditorProps = {
  initial: StudentAnnouncement;
  saving: boolean;
  onSave: (patch: StudentPatch) => Promise<StudentAnnouncement>;
};

function AnnouncementTextFields<T extends Pick<AnnouncementContent, "title" | "message">>({
  value, onChange,
}: { value: T; onChange: (value: T) => void }) {
  return (
    <>
      <label className={labelClass}>
        <span>หัวข้อ</span>
        <input className={inputClass} value={value.title} onChange={(event) => onChange({ ...value, title: event.target.value })} maxLength={120} />
      </label>
      <label className={labelClass}>
        <span>ข้อความ</span>
        <textarea className={inputClass} value={value.message} onChange={(event) => onChange({ ...value, message: event.target.value })} maxLength={2000} rows={4} />
      </label>
    </>
  );
}

function SnoozeDaysField({
  value, onChange,
}: { value: number; onChange: (days: number) => void }) {
  return (
    <label className={labelClass}>
      <span>ซ่อนป๊อปอัปกี่วันเมื่อเลือก “ไม่แสดงอีก”</span>
      <span className="flex items-center gap-2">
        <input
          type="number" min={1} step={1} required
          className={`${inputClass} min-h-11 max-w-28 tabular-nums`}
          value={Number.isNaN(value) ? "" : value}
          onChange={(event) => onChange(event.target.valueAsNumber)}
        />
        วัน
      </span>
    </label>
  );
}

function PublicAnnouncementEditor({
  initial, onSavingChange,
}: { initial: PublicAnnouncement; onSavingChange: (saving: boolean) => void }) {
  const { pushToast } = useDashboardToast();
  const { refresh } = useSiteSettings();
  const [value, setValue] = useState(initial);
  const [imageChange, setImageChange] = useState<string | null>();
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [error, setError] = useState("");
  const imageUrl = imageChange === undefined ? value.imageUrl : imageChange;
  const fileHintId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const pickImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 2 * 1024 * 1024) {
      setError("กรุณาเลือกไฟล์ JPEG, PNG หรือ WebP ขนาดไม่เกิน 2 MB");
      return;
    }
    setError("");
    setReading(true);
    try {
      setImageChange(await readFileAsDataUrl(file));
    } catch {
      setError("อ่านไฟล์รูปไม่สำเร็จ กรุณาลองเลือกใหม่");
    } finally {
      setReading(false);
    }
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = announcementFieldsSchema.safeParse(value);
    const imageAlt = value.imageAlt.trim();
    if (!fields.success || imageAlt.length > 200) {
      setError("กรุณาตรวจหัวข้อ ข้อความ คำอธิบายภาพ และจำนวนวันที่ซ่อนป๊อปอัป");
      return;
    }
    if (value.enabled && !imageUrl && !fields.data.title && !fields.data.message) {
      setError("กรุณาใส่รูป หัวข้อ หรือข้อความประกาศ");
      return;
    }
    setSaving(true);
    onSavingChange(true);
    setError("");
    try {
      const { data } = await api.patch<PublicAnnouncement>(endpoint, {
        ...fields.data, audience: "public", imageAlt, imageDataUrl: imageChange,
      });
      setValue(data);
      setImageChange(undefined);
      pushToast({ tone: "success", title: "บันทึกประกาศหน้าเว็บแล้ว" });
      void refresh();
    } catch (err) {
      setError(getApiErrorMessage(err, "บันทึกประกาศหน้าเว็บไม่สำเร็จ"));
    } finally {
      setSaving(false);
      onSavingChange(false);
    }
  };

  return (
    <form onSubmit={save} aria-labelledby="public-announcement-heading" className={editorClass}>
      <div className="mb-5">
        <h2 id="public-announcement-heading" className={editorTitleClass}>ประกาศหน้าเว็บสาธารณะ</h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">แสดงบนหน้าแรกที่ทุกคนเข้าชมได้</p>
      </div>
      <fieldset disabled={saving || reading} className="min-w-0 space-y-4">
        <legend className="sr-only">เนื้อหาประกาศหน้าเว็บสาธารณะ</legend>
        <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
          <AnimatedCheckbox checked={value.enabled} onChange={(event) => setValue({ ...value, enabled: event.target.checked })} />
          แสดงประกาศบนหน้าแรก
        </label>
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="min-w-0 space-y-4">
            <AnnouncementTextFields value={value} onChange={setValue} />
            <SnoozeDaysField value={value.snoozeDays} onChange={(snoozeDays) => setValue({ ...value, snoozeDays })} />
          </div>
          <div className="min-w-0 space-y-2">
            <label className={labelClass}>
              <span>รูปประกาศ</span>
              <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" aria-describedby={fileHintId} className={`${inputClass} file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:font-medium file:text-blue-800`} onChange={(event) => void pickImage(event)} />
            </label>
            <p id={fileHintId} className="text-sm text-slate-600">JPEG, PNG หรือ WebP ขนาดไม่เกิน 2 MB</p>
            {imageUrl ? (
              <div className="space-y-2">
                <div className="relative w-fit max-w-full">
                  {/* eslint-disable-next-line @next/next/no-img-element -- แสดงไฟล์ตัวอย่างก่อนอัปโหลด */}
                  <img src={imageUrl} alt={value.imageAlt || "รูปประกาศตัวอย่าง"} className="block h-auto max-h-56 max-w-full rounded-lg object-contain" />
                  <button
                    type="button" aria-label="เอารูปออก"
                    className="absolute right-2 top-2 grid size-11 place-items-center rounded-full border border-slate-200 bg-white text-slate-800 shadow-sm hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800"
                    onClick={() => {
                      setImageChange(null);
                      setError("");
                      fileInputRef.current?.focus();
                    }}
                  >
                    <X className="size-5" aria-hidden />
                  </button>
                </div>
                <label className={labelClass}>
                  <span>คำอธิบายภาพ (ไม่บังคับ)</span>
                  <input className={inputClass} value={value.imageAlt} maxLength={200} onChange={(event) => setValue({ ...value, imageAlt: event.target.value })} />
                </label>
              </div>
            ) : imageChange === null && value.imageUrl ? (
              <p role="status" className="text-sm text-slate-600">รูปจะถูกนำออกเมื่อกดบันทึกหน้าเว็บ</p>
            ) : null}
          </div>
        </div>
        {error ? <InlineAlert tone="error">{error}</InlineAlert> : null}
        <div className={footerClass}>
          <button type="submit" className={UI_BUTTON_PRIMARY}>{saving ? "กำลังบันทึก…" : "บันทึกหน้าเว็บ"}</button>
          <button type="button" className={UI_BUTTON_SECONDARY} disabled={!imageUrl && !value.title.trim() && !value.message.trim()} onClick={() => setPreviewOpen(true)}>ดูตัวอย่าง</button>
        </div>
      </fieldset>
      {previewOpen ? <SiteAnnouncementDialog {...value} imageUrl={imageUrl} onClose={() => setPreviewOpen(false)} /> : null}
    </form>
  );
}

function StudentAnnouncementEditor({ initial, saving, onSave }: StudentEditorProps) {
  const [value, setValue] = useState<AnnouncementContent>(initial);
  const [error, setError] = useState("");
  const { pushToast } = useDashboardToast();

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const fields = announcementContentSchema.safeParse(value);
    if (!fields.success) {
      setError("กรุณาตรวจหัวข้อ ข้อความ และจำนวนวันที่ซ่อนป๊อปอัป");
      return;
    }
    if (fields.data.enabled && !fields.data.title && !fields.data.message) {
      setError("กรุณาใส่หัวข้อหรือข้อความประกาศ");
      return;
    }
    setError("");
    try {
      setValue(await onSave({ audience: "student", ...fields.data }));
      pushToast({ tone: "success", title: "บันทึกประกาศหน้านักศึกษาแล้ว" });
    } catch (err) {
      setError(getApiErrorMessage(err, "บันทึกประกาศหน้านักศึกษาไม่สำเร็จ"));
    }
  };

  return (
    <form onSubmit={save} onChange={() => setError("")} aria-labelledby="student-announcement-heading" className={editorClass}>
      <div className="mb-5">
        <h2 id="student-announcement-heading" className={editorTitleClass}>ประกาศหน้านักศึกษา</h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">แสดงข้อความบนหน้าแรกของนักศึกษาหลังเข้าสู่ระบบ</p>
      </div>
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        <legend className="sr-only">ข้อความประกาศและจำนวนวันที่ซ่อน</legend>
        <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
          <AnimatedCheckbox checked={value.enabled} onChange={(event) => setValue({ ...value, enabled: event.target.checked })} />
          แสดงประกาศให้นักศึกษา
        </label>
        <div className="max-w-2xl space-y-4">
          <AnnouncementTextFields value={value} onChange={setValue} />
        </div>
        <div className="space-y-2">
          <SnoozeDaysField value={value.snoozeDays} onChange={(snoozeDays) => setValue({ ...value, snoozeDays })} />
          <p className="text-sm leading-6 text-slate-600">หากป๊อปอัปมีแบบสอบถามรอทำ จะใช้จำนวนวันจากแท็บแบบสอบถาม</p>
        </div>
        {error ? <InlineAlert tone="error">{error}</InlineAlert> : null}
        <div className={footerClass}>
          <button type="submit" className={UI_BUTTON_PRIMARY}>{saving ? "กำลังบันทึก…" : "บันทึกประกาศหน้านักศึกษา"}</button>
        </div>
      </fieldset>
    </form>
  );
}

function SurveyReminderEditor({ initial, surveys, saving, onSave }: StudentEditorProps & { surveys: SurveyOption[] }) {
  const [value, setValue] = useState<SurveyReminderFields>({
    surveyMode: initial.surveyMode,
    surveyIds: initial.surveyIds,
    surveySnoozeDays: initial.surveySnoozeDays ?? DEFAULT_ANNOUNCEMENT_SNOOZE_DAYS,
  });
  const [error, setError] = useState("");
  const { pushToast } = useDashboardToast();
  const reminderGroupId = useId();
  const selected = new Set(value.surveyIds);
  const knownSurveyIds = new Set(surveys.map(({ id }) => id));
  const removed = value.surveyIds.filter((id) => !knownSurveyIds.has(id));

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const fields = surveyReminderFieldsSchema.safeParse(value);
    if (!fields.success) {
      setError("กรุณาตรวจจำนวนวันที่ซ่อนป๊อปอัปและเลือกแบบสอบถามไม่เกิน 100 รายการ");
      return;
    }
    if (value.surveyMode === "selected" && (!selected.size || removed.length)) {
      setError(removed.length ? "กรุณาเอาแบบสอบถามที่ถูกลบออกจากรายการที่เลือก" : "กรุณาเลือกแบบสอบถามอย่างน้อยหนึ่งรายการ");
      return;
    }
    setError("");
    try {
      setValue(await onSave({
        audience: "surveyReminder", ...fields.data,
        surveyIds: fields.data.surveyMode === "selected" ? fields.data.surveyIds : [],
      }));
      pushToast({ tone: "success", title: "บันทึกการเตือนทำแบบสอบถามแล้ว" });
    } catch (err) {
      setError(getApiErrorMessage(err, "บันทึกการเตือนทำแบบสอบถามไม่สำเร็จ"));
    }
  };

  return (
    <form onSubmit={save} onChange={() => setError("")} aria-labelledby="survey-reminder-heading" className={editorClass}>
      <div className="mb-5">
        <h2 id="survey-reminder-heading" className={editorTitleClass}>เตือนทำแบบสอบถาม</h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">ตั้งวิธีแจ้งเตือนนักศึกษาที่ยังไม่ได้ทำแบบสอบถาม</p>
      </div>
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        <legend className="sr-only">วิธีเตือนและจำนวนวันที่ซ่อน</legend>
        <fieldset className="min-w-0 max-w-2xl space-y-2">
          <legend className="mb-2 text-sm font-semibold text-slate-900">วิธีเตือน</legend>
          {surveyReminderOptions.map((option) => {
            const hintId = `${reminderGroupId}-${option.value}`;
            return (
              <div key={option.value} className="flex items-start gap-2.5 rounded-lg border border-slate-200 px-3 py-2.5 hover:bg-slate-50 has-[:checked]:border-blue-300 has-[:checked]:bg-blue-50/60">
                <input
                  id={`${hintId}-control`}
                  name={reminderGroupId}
                  type="radio"
                  value={option.value}
                  aria-labelledby={`${hintId}-label`}
                  aria-describedby={hintId}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-blue-700"
                  checked={value.surveyMode === option.value}
                  onChange={() => setValue({ ...value, surveyMode: option.value })}
                />
                <label htmlFor={`${hintId}-control`} className="min-w-0 flex-1 cursor-pointer">
                  <span id={`${hintId}-label`} className="block text-sm font-semibold text-slate-900">{option.label}</span>
                  <span id={hintId} className="mt-1 block text-sm leading-5 text-slate-600">{option.hint}</span>
                </label>
              </div>
            );
          })}
        </fieldset>
        {value.surveyMode === "selected" ? (
          <fieldset className="min-w-0 max-w-2xl space-y-2">
            <legend className="text-sm font-semibold text-slate-800">เลือกแบบสอบถาม ({selected.size})</legend>
            {surveys.length > 0 ? (
              <div className="max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                {surveys.map((survey) => (
                  <label key={survey.id} className="flex cursor-pointer items-start gap-2.5 px-3 py-2.5 text-sm text-slate-800 hover:bg-slate-50">
                    <AnimatedCheckbox
                      checked={selected.has(survey.id)}
                      onChange={(event) => setValue({
                        ...value,
                        surveyIds: event.target.checked ? [...value.surveyIds, survey.id] : value.surveyIds.filter((id) => id !== survey.id),
                      })}
                    />
                    <span className="min-w-0 break-words">
                      {survey.title}
                      {survey.status === "DRAFT" ? <span className="ml-2 text-slate-500">ฉบับร่าง</span> : null}
                      {survey.status === "ARCHIVED" ? <span className="ml-2 text-slate-500">เก็บถาวร</span> : null}
                    </span>
                  </label>
                ))}
              </div>
            ) : <p className="text-sm text-slate-600">ยังไม่มีแบบสอบถามในระบบ</p>}
            {removed.length > 0 ? (
              <button type="button" className={UI_BUTTON_SECONDARY} onClick={() => setValue({ ...value, surveyIds: value.surveyIds.filter((id) => knownSurveyIds.has(id)) })}>
                เอา {removed.length} รายการที่ถูกลบออก
              </button>
            ) : null}
          </fieldset>
        ) : null}
        <SnoozeDaysField value={value.surveySnoozeDays} onChange={(surveySnoozeDays) => setValue({ ...value, surveySnoozeDays })} />
        {error ? <InlineAlert tone="error">{error}</InlineAlert> : null}
        <div className={footerClass}>
          <button type="submit" className={UI_BUTTON_PRIMARY}>{saving ? "กำลังบันทึก…" : "บันทึกการเตือน"}</button>
        </div>
      </fieldset>
    </form>
  );
}

export function AnnouncementSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [savingPublic, setSavingPublic] = useState(false);
  const [savingStudent, setSavingStudent] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  const tabsId = useId();

  useEffect(() => {
    const controller = new AbortController();
    void api.get<Settings>(endpoint, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setSettings(data);
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(getApiErrorMessage(err, "โหลดการตั้งค่าประกาศไม่สำเร็จ"));
    });
    return () => controller.abort();
  }, [revision]);

  const saveStudent = async (patch: StudentPatch) => {
    if (!settings) throw new Error("ยังไม่ได้โหลดการตั้งค่า");
    setSavingStudent(true);
    try {
      const { data } = await api.patch<StudentAnnouncement>(endpoint, { ...patch, revision: settings.student.revision });
      setSettings((current) => current && { ...current, student: data });
      return data;
    } finally {
      setSavingStudent(false);
    }
  };

  const navigateTabs = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = settingsTabs.length - 1;
    const direction = { ArrowLeft: index > 0 ? index - 1 : last, ArrowRight: index < last ? index + 1 : 0, Home: 0, End: last };
    const next = direction[event.key as keyof typeof direction];
    if (typeof next !== "number") return;
    event.preventDefault();
    setActiveTab(next);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <section className="space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-xl font-medium text-slate-950 sm:text-2xl">จัดการป๊อปอัป</h1>
        {settings || error ? (
          <button type="button" className={UI_BUTTON_SECONDARY} disabled={savingPublic || savingStudent} onClick={() => {
            setSettings(null);
            setError("");
            setRevision((current) => current + 1);
          }}>{error ? "ลองโหลดอีกครั้ง" : "โหลดค่าที่บันทึกล่าสุด"}</button>
        ) : null}
      </div>
      {error ? <InlineAlert tone="error">{error}</InlineAlert> : null}
      {settings ? (
        <>
          <div role="tablist" aria-label="ประเภทป๊อปอัป" className="flex flex-wrap gap-2">
            {settingsTabs.map((tab, index) => (
              <button
                key={tab} type="button" role="tab" id={`${tabsId}-tab-${index}`}
                aria-controls={`${tabsId}-panel-${index}`} aria-selected={activeTab === index}
                tabIndex={activeTab === index ? 0 : -1}
                onClick={() => setActiveTab(index)}
                onKeyDown={(event) => navigateTabs(event, index)}
                className={`${UI_FILTER_CHIP.base} ${activeTab === index ? UI_FILTER_CHIP.active : UI_FILTER_CHIP.inactive}`}
              >
                {tab}
              </button>
            ))}
          </div>
          {[
            <PublicAnnouncementEditor key="public" initial={settings.public} onSavingChange={setSavingPublic} />,
            <StudentAnnouncementEditor key="student" initial={settings.student} saving={savingStudent} onSave={saveStudent} />,
            <SurveyReminderEditor key="reminder" initial={settings.student} surveys={settings.surveys} saving={savingStudent} onSave={saveStudent} />,
          ].map((panel, index) => (
            <div
              key={settingsTabs[index]} id={`${tabsId}-panel-${index}`} role="tabpanel"
              aria-labelledby={`${tabsId}-tab-${index}`} hidden={activeTab !== index}
            >
              {panel}
            </div>
          ))}
        </>
      ) : !error ? <InlineLoader variant="form" label="กำลังโหลดการตั้งค่าประกาศ" /> : null}
    </section>
  );
}
