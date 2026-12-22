"use client";

import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { useId, useState } from "react";
import Link from "next/link";
import { ClipboardEdit, X } from "lucide-react";
import { AppDialogShell } from "@/components/ui/app-dialog-shell";
import type { PendingSurveyForPopup } from "@/lib/student-home-alerts";
import { getStudentSurveyHref, STUDENT_ASSESSMENT_PATH } from "@/lib/student-survey";
import { UI_DIALOG_CLOSE, UI_DIALOG_PRIMARY, UI_DIALOG_SECONDARY } from "@/lib/ui-classes";

type SiteAnnouncementDialogProps = {
  title: string;
  message: string;
  imageUrl?: string | null;
  imageAlt?: string;
  surveys?: PendingSurveyForPopup[];
  snoozeDays: number;
  onClose: () => void;
  onSnooze?: () => void;
};

function ImageAnnouncementDialog({
  imageUrl, imageAlt, snoozeDays, onClose, onSnooze,
}: Pick<SiteAnnouncementDialogProps, "imageAlt" | "snoozeDays" | "onClose" | "onSnooze"> & { imageUrl: string }) {
  const titleId = useId();
  const [snoozeChecked, setSnoozeChecked] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<number>();
  const close = () => {
    if (snoozeChecked && onSnooze) onSnooze();
    else onClose();
  };

  return (
    <AppDialogShell labelledBy={titleId} unframed onEscape={close}>
      <div className="relative overflow-hidden rounded-xl bg-white [--announcement-bar:3rem] [--announcement-gutter:2rem] sm:[--announcement-gutter:3rem]">
        <h2 id={titleId} className="sr-only">ประกาศ</h2>
        {/* eslint-disable-next-line @next/next/no-img-element -- รองรับรูปอัปโหลดและตัวอย่างจากไฟล์ */}
        <img
          src={imageUrl}
          alt={imageAlt || "ภาพประกาศ"}
          className="block h-auto max-h-[calc(100dvh-var(--announcement-gutter)-var(--announcement-bar))] max-w-[calc(100dvw-var(--announcement-gutter))] object-contain"
          style={aspectRatio ? {
            width: `min(calc(100dvw - var(--announcement-gutter)), calc((100dvh - var(--announcement-gutter) - var(--announcement-bar)) * ${aspectRatio}))`,
          } : undefined}
          onLoad={({ currentTarget }) => setAspectRatio(currentTarget.naturalWidth / currentTarget.naturalHeight)}
        />
        <button
          type="button"
          onClick={close}
          aria-label="ปิดประกาศ"
          className="absolute right-2 top-2 inline-flex size-11 items-center justify-center rounded-full bg-slate-950/75 text-white hover:bg-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <X className="size-5" aria-hidden />
        </button>
        <label className="flex h-12 cursor-pointer items-center justify-center gap-2.5 px-4 text-sm font-medium text-slate-700">
          <AnimatedCheckbox checked={snoozeChecked} onChange={(event) => setSnoozeChecked(event.target.checked)} />
          <span>ไม่แสดงอีก {snoozeDays} วัน</span>
        </label>
      </div>
    </AppDialogShell>
  );
}

export function SiteAnnouncementDialog({
  title, message, imageUrl, imageAlt, surveys = [], snoozeDays, onClose, onSnooze,
}: SiteAnnouncementDialogProps) {
  const titleId = useId();
  const messageId = useId();
  const [snoozeChecked, setSnoozeChecked] = useState(false);
  const hasSurveys = surveys.length > 0;
  const isSurveyReminder = hasSurveys && Boolean(onSnooze);
  const surveyTitle = `มีแบบประเมินรอทำ ${surveys.length} รายการ`;
  const dismiss = () => {
    if (hasSurveys && snoozeChecked && onSnooze) onSnooze();
    else onClose();
  };

  if (imageUrl && !title.trim() && !message.trim() && !hasSurveys) {
    return <ImageAnnouncementDialog key={imageUrl} {...{ imageUrl, imageAlt, snoozeDays, onClose, onSnooze }} />;
  }

  return (
    <AppDialogShell
      labelledBy={titleId}
      describedBy={message ? messageId : undefined}
      panelClassName={imageUrl ? "max-w-3xl" : hasSurveys ? "max-w-lg" : "max-w-xl"}
      onEscape={dismiss}
    >
      <div className="relative shrink-0 border-b border-slate-100 px-5 py-4 pr-16 sm:px-7 sm:pr-16">
        <h2 id={titleId} className={hasSurveys
          ? "break-words font-display text-xl font-medium leading-snug text-slate-950 sm:text-2xl"
          : "break-words text-xl font-bold leading-snug text-slate-950"}>
          {title || (hasSurveys && !message ? surveyTitle : "ประกาศ")}
        </h2>
        <button type="button" onClick={dismiss} className={UI_DIALOG_CLOSE} aria-label="ปิดประกาศ">
          <X className="size-4" aria-hidden />
        </button>
      </div>

      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-7">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- รองรับรูปอัปโหลดและรูปตัวอย่างในเบราว์เซอร์
          <img src={imageUrl} alt={imageAlt || title || "ภาพประกาศ"} className="mx-auto max-h-[55dvh] w-full rounded-xl object-contain" />
        ) : null}
        {message ? <p id={messageId} className="whitespace-pre-wrap break-words text-sm leading-7 text-slate-700">{message}</p> : null}
        {hasSurveys ? (
          <section className="space-y-2">
            {title || message ? <h3 className="font-bold text-slate-900">{surveyTitle}</h3> : null}
            <ul className="divide-y divide-slate-200">
              {surveys.map((survey) => (
                <li key={survey.waveId ?? survey.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#e9f3ff] text-[#00468a]">
                    <ClipboardEdit className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0 break-words">
                    <p className="font-semibold leading-6 text-slate-950">{survey.title}</p>
                    {survey.waveLabel ? <p className="text-sm leading-5 text-slate-600">{survey.waveLabel}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      {isSurveyReminder ? (
        <div className="flex shrink-0 flex-col gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <label className="inline-flex min-h-11 w-fit cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700">
            <AnimatedCheckbox
              checked={snoozeChecked}
              onChange={(event) => setSnoozeChecked(event.target.checked)}
            />
            ไม่แสดงอีก {snoozeDays} วัน
          </label>
          <Link
            href={surveys.length === 1 ? getStudentSurveyHref(surveys[0]) : STUDENT_ASSESSMENT_PATH}
            onClick={dismiss}
            className={UI_DIALOG_PRIMARY}
          >
            ไปทำแบบประเมิน
          </Link>
        </div>
      ) : (
        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-100 px-5 py-4 sm:px-7">
          {onSnooze ? (
            <button type="button" onClick={onSnooze} className={UI_DIALOG_SECONDARY}>ไม่แสดงอีก {snoozeDays} วัน</button>
          ) : null}
          <button type="button" onClick={onClose} className={UI_DIALOG_PRIMARY}>ปิด</button>
        </div>
      )}
    </AppDialogShell>
  );
}
