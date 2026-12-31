"use client";

import { InlineLoader } from "@/components/ui/page-loader";
import type { Dispatch, SetStateAction } from "react";
import {
  Archive,
  CalendarClock,
  CalendarPlus,
  ClipboardList,
  Copy,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getFollowUpInstrumentLabel } from "@/lib/follow-up-instruments";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { countSurveysWithOpenWave, formatOpenWaveClosesAt, getOpenSurveyWave } from "@/lib/survey-open-wave";
import { UI_ACTION_SECONDARY_COMPACT, UI_STATUS_DONE, UI_STATUS_NEUTRAL, UI_STATUS_SCHEDULED } from "@/lib/ui-classes";
import type { Survey, SurveyStatus } from "@/types/survey";

type SurveyListViewProps = {
  surveys: Survey[];
  activeSurveys: Survey[];
  archivedSurveys: Survey[];
  displaySurveys: Survey[];
  selectedFormId?: string;
  editorOpen: boolean;
  loadingData: boolean;
  serverError: string;
  viewMode: "active" | "archived";
  openMenuSurveyId: string | null;
  restoringId: string | null;
  togglingSurveyId: string | null;
  duplicatingId: string | null;
  statusLabels: Record<SurveyStatus, string>;
  formatThaiDateTime: (value: string | null) => string;
  handleCreateNew: () => void;
  handleSelectSurvey: (surveyId: string) => void | Promise<void>;
  handleToggleSurveyActive: (survey: Survey, nextIsActive: boolean) => void | Promise<void>;
  handleRequestDeleteSurvey: (survey: Survey) => void | Promise<void>;
  handleRestoreSurvey: (survey: Survey) => void | Promise<void>;
  handleDuplicateSurvey: (survey: Survey) => void | Promise<void>;
  /** เปิดหน้าต่างสร้างรอบใหม่จากรายการโดยไม่ต้องเข้าหน้าแก้ไข */
  handleRequestCreateWave?: (survey: Survey) => void;
  /** เปิดหน้าแก้ไขไปยังส่วนจัดการรอบเปิดของแบบสอบถามโดยตรง */
  handleManageWaves?: (survey: Survey) => void | Promise<void>;
  setViewMode: Dispatch<SetStateAction<"active" | "archived">>;
  setOpenMenuSurveyId: Dispatch<SetStateAction<string | null>>;
  setServerError: Dispatch<SetStateAction<string>>;
};

const restoreButtonClass = `${UI_ACTION_SECONDARY_COMPACT} shrink-0 whitespace-nowrap max-lg:min-h-11`;

export function SurveyListView({
  surveys,
  activeSurveys,
  archivedSurveys,
  displaySurveys,
  selectedFormId,
  editorOpen,
  loadingData,
  serverError,
  viewMode,
  openMenuSurveyId,
  restoringId,
  togglingSurveyId,
  duplicatingId,
  statusLabels,
  formatThaiDateTime,
  handleCreateNew,
  handleSelectSurvey,
  handleToggleSurveyActive,
  handleRequestDeleteSurvey,
  handleRestoreSurvey,
  handleDuplicateSurvey,
  handleRequestCreateWave,
  handleManageWaves,
  setViewMode,
  setOpenMenuSurveyId,
  setServerError,
}: SurveyListViewProps) {
  const openWaveSurveyCount = countSurveysWithOpenWave(surveys);
  const openWaveSection = (survey: Survey) =>
    handleManageWaves ? handleManageWaves(survey) : handleSelectSurvey(survey.id);

  return (
    <>
    <div className="min-w-0">
      <h1 className="flex items-start gap-2 text-balance text-xl font-black text-slate-900 sm:text-2xl">
        <ClipboardList className="mt-0.5 h-6 w-6 shrink-0 text-blue-600" />
        แบบสอบถามและแบบประเมินสุขภาพใจ
      </h1>
      <p className="mt-1 text-sm text-slate-600">
        สร้างแบบสอบถาม เปิดรอบให้นักศึกษา และดูผลสรุปโดยไม่เปิดเผยคำตอบเกินจำเป็น
      </p>
    </div>

    {serverError && !editorOpen ? (
      <InlineAlert className="rounded-2xl p-4">
        <div className="flex items-start gap-3">
          <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">{serverError}</p>
          <button
            type="button"
            onClick={() => setServerError("")}
            className="rounded-lg p-1 text-red-600 transition-colors hover:bg-red-100 hover:text-red-600"
            aria-label="ปิด"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </InlineAlert>
    ) : null}

    <div className="space-y-5">
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-bold text-slate-600">แบบสอบถามทั้งหมด</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-950">{surveys.length.toLocaleString()}</p>
          <p className="mt-1 text-xs text-slate-600">
            <span className="font-semibold text-slate-600">{activeSurveys.length}</span> ใช้งาน
            {archivedSurveys.length > 0 ? (
              <>
                {" · "}
                <button
                  type="button"
                  onClick={() => setViewMode("archived")}
                  className="font-semibold text-slate-600 underline decoration-dotted hover:text-slate-700"
                >
                  {archivedSurveys.length} เก็บถาวร
                </button>
              </>
            ) : null}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-bold text-emerald-700">มีรอบเปิดอยู่</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-950">
            {openWaveSurveyCount.toLocaleString()}
          </p>
        </div>
        <div className="col-span-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:col-span-1">
          <p className="text-xs font-bold text-slate-600">ส่งคำตอบรวม</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-950">
            {surveys.reduce((total, survey) => total + survey.responseCount, 0).toLocaleString()}
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4">
          <div className="ui-split-row flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-base font-black text-slate-900">รายการแบบสอบถาม</h2>
              <p className="mt-1 text-sm text-slate-600">
                {viewMode === "active"
                  ? "กดชื่อแบบสอบถามเพื่อเข้าไปแก้ไข เปิดหรือปิดได้จากสวิตช์ในรายการ"
                  : "แบบสอบถามที่เก็บถาวรแล้ว กด ดึงกลับ เพื่อนำกลับมาใช้งาน"}
              </p>
            </div>
            {viewMode === "active" ? (
              <button
                type="button"
                onClick={handleCreateNew}
                className="inline-flex min-h-10 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-blue-800 sm:w-auto"
              >
                <Plus className="h-4 w-4" />
                เพิ่มแบบสอบถาม
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-100/60 p-1 sm:self-start">
            <button
              type="button"
              aria-pressed={viewMode === "active"}
              onClick={() => setViewMode("active")}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-bold transition-colors ${
                viewMode === "active"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-700"
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              ใช้งาน
              <span className={`rounded-full px-1.5 py-0.5 text-xs font-black ${
                viewMode === "active" ? "bg-slate-100 text-slate-600" : "bg-slate-200 text-slate-600"
              }`}>
                {activeSurveys.length}
              </span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "archived"}
              onClick={() => setViewMode("archived")}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-bold transition-colors ${
                viewMode === "archived"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-700"
              }`}
            >
              <Archive className="h-3.5 w-3.5" />
              เก็บถาวร
              <span className={`rounded-full px-1.5 py-0.5 text-xs font-black ${
                viewMode === "archived" ? "bg-slate-100 text-slate-600" : "bg-slate-200 text-slate-600"
              }`}>
                {archivedSurveys.length}
              </span>
            </button>
          </div>
        </div>

        <div className="space-y-3 p-3 xl:hidden">
          {displaySurveys.map((survey) => {
            const isSelected = survey.id === selectedFormId;
            const menuOpen = openMenuSurveyId === survey.id;
            const isToggling = togglingSurveyId === survey.id;
            const isRestoring = restoringId === survey.id;
            const isArchived = viewMode === "archived";
            const openWave = getOpenSurveyWave(survey);
            const openWaveClosesAt = openWave ? formatOpenWaveClosesAt(openWave, formatThaiDateTime) : null;

            return (
              <article
                key={`mobile-${survey.id}`}
                className={`relative rounded-2xl border p-4 transition-colors ${
                  isSelected ? "border-blue-300 bg-blue-50" : "border-slate-200 bg-white"
                }`}
                onClick={() => {
                  void handleSelectSurvey(survey.id);
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="line-clamp-2 text-base font-black text-slate-950 [overflow-wrap:anywhere]">{survey.title}</h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-600 [overflow-wrap:anywhere]">
                      {survey.description || "ไม่มีคำอธิบาย"}
                    </p>
                  </div>

                  <div className="relative shrink-0">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setOpenMenuSurveyId((current) => (current === survey.id ? null : survey.id));
                      }}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-800"
                      aria-label="เมนูแบบสอบถาม"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                    {menuOpen ? (
                      <div
                        className="absolute right-0 top-10 z-40 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-left shadow-lg"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuSurveyId(null);
                            void handleSelectSurvey(survey.id);
                          }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                        >
                          <Pencil className="h-4 w-4" />
                          แก้ไข/รายละเอียด
                        </button>
                        {!isArchived ? (
                          <button
                            type="button"
                            disabled={duplicatingId !== null}
                            onClick={() => {
                              void handleDuplicateSurvey(survey);
                            }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {duplicatingId === survey.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                            ทำสำเนา
                          </button>
                        ) : null}
                        {isArchived ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleRestoreSurvey(survey);
                            }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-50"
                          >
                            <RotateCcw className="h-4 w-4" />
                            ดึงกลับ
                          </button>
                        ) : (
                          <>
                            {getFollowUpInstrumentLabel(survey.instrumentCode) ? null : (
                            <button
                              type="button"
                              onClick={() => {
                                void handleToggleSurveyActive(survey, !survey.isActive);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                            >
                              <Power className="h-4 w-4" />
                              {survey.isActive ? "ปิดแบบสอบถาม" : "เปิดแบบสอบถาม"}
                            </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                void handleRequestDeleteSurvey(survey);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50"
                            >
                              <Trash2 className="h-4 w-4" />
                              ลบ
                            </button>
                          </>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  {openWave ? (
                    <>
                      <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_DONE} whitespace-nowrap`}>
                        เปิดรอบอยู่
                      </span>
                      <span className="font-semibold text-slate-900 [overflow-wrap:anywhere]">
                        {openWave.label}
                      </span>
                      {openWaveClosesAt ? (
                        <span className="text-slate-600">· {openWaveClosesAt}</span>
                      ) : null}
                    </>
                  ) : (
                    <span className="text-slate-600">ยังไม่มีรอบที่เปิด</span>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span
                    className={`${STATUS_BADGE_COMPACT} whitespace-nowrap ${
                      survey.isActive ? UI_STATUS_DONE : survey.status === "ARCHIVED" ? UI_STATUS_NEUTRAL : UI_STATUS_SCHEDULED
                    }`}
                  >
                    {survey.isActive ? "เปิดอยู่" : statusLabels[survey.status]}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
                    {survey.questionCount.toLocaleString()} คำถาม
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
                    ทำแล้ว {survey.responseCount.toLocaleString()}
                  </span>
                </div>

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
                  <div className="min-w-0 text-xs font-medium text-slate-600">
                    แก้ไขล่าสุด {formatThaiDateTime(survey.updatedAt)}
                  </div>
                  {isArchived ? (
                    <button
                      type="button"
                      disabled={isRestoring}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleRestoreSurvey(survey);
                      }}
                      className={restoreButtonClass}
                    >
                      {isRestoring ? (
                        <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />
                      ) : (
                        <RotateCcw className="size-3.5 shrink-0" aria-hidden />
                      )}
                      ดึงกลับ
                    </button>
                  ) : (
                    <div className="flex shrink-0 items-center gap-3">
                    {openWave ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          void openWaveSection(survey);
                        }}
                        className={`${UI_ACTION_SECONDARY_COMPACT} shrink-0 whitespace-nowrap max-lg:min-h-11`}
                      >
                        <CalendarClock className="size-3.5 shrink-0" aria-hidden />
                        ดู/ปิดรอบ
                      </button>
                    ) : handleRequestCreateWave ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleRequestCreateWave(survey);
                        }}
                        className={`${UI_ACTION_SECONDARY_COMPACT} shrink-0 whitespace-nowrap max-lg:min-h-11`}
                      >
                        <CalendarPlus className="size-3.5 shrink-0" aria-hidden />
                        เปิดรอบ
                      </button>
                    ) : null}
                    {getFollowUpInstrumentLabel(survey.instrumentCode) ? (
                      <span className="text-xs font-semibold text-slate-600">ส่งตามผลประเมิน</span>
                    ) : (
                    <button
                      type="button"
                      disabled={isToggling}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleToggleSurveyActive(survey, !survey.isActive);
                      }}
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                        survey.isActive ? "bg-emerald-500" : "bg-slate-300"
                      } disabled:cursor-not-allowed disabled:opacity-60`}
                      aria-label={survey.isActive ? "ปิดแบบสอบถาม" : "เปิดแบบสอบถาม"}
                      aria-pressed={survey.isActive}
                    >
                      <span
                        className={`inline-block h-6 w-6 rounded-full bg-white shadow-sm transition-transform ${
                          survey.isActive ? "translate-x-[22px]" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                    )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}

          {displaySurveys.length === 0 && loadingData ? (
            <InlineLoader label="กำลังโหลดแบบสอบถาม" />
          ) : displaySurveys.length === 0 ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-600">
              {viewMode === "archived" ? (
                "ยังไม่มีแบบสอบถามที่เก็บถาวร"
              ) : (
                'ยังไม่มีแบบสอบถามในระบบ กด “เพิ่มแบบสอบถาม” เพื่อเริ่มสร้าง'
              )}
            </div>
          ) : null}
        </div>

        <div className="hidden xl:block">
          <table className="w-full table-fixed text-left text-sm">
            <colgroup>
              <col />
              <col className="w-52 2xl:w-60" />
              <col className="w-20 xl:w-24" />
              <col className="w-16 xl:w-20" />
              <col className="w-16 xl:w-20" />
              <col className="w-32 xl:w-36" />
              <col className={viewMode === "archived" ? "w-32" : "w-44"} />
            </colgroup>
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
              <tr>
                <th className="whitespace-nowrap px-4 py-3">แบบสอบถาม</th>
                <th className="whitespace-nowrap px-4 py-3">รอบเปิด</th>
                <th className="whitespace-nowrap px-4 py-3 text-center">สถานะ</th>
                <th className="whitespace-nowrap px-4 py-3 text-center">คำถาม</th>
                <th className="whitespace-nowrap px-4 py-3 text-center">ทำแล้ว</th>
                <th className="whitespace-nowrap px-4 py-3">แก้ไขล่าสุด</th>
                <th className="whitespace-nowrap px-4 py-3 text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displaySurveys.map((survey) => {
                const isSelected = survey.id === selectedFormId;
                const menuOpen = openMenuSurveyId === survey.id;
                const isToggling = togglingSurveyId === survey.id;
                const isRestoring = restoringId === survey.id;
                const isArchived = viewMode === "archived";
                const openWave = getOpenSurveyWave(survey);
                const openWaveClosesAt = openWave ? formatOpenWaveClosesAt(openWave, formatThaiDateTime) : null;

                return (
                  <tr
                    key={survey.id}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? "bg-blue-50/70" : "hover:bg-slate-50"
                    }`}
                    onClick={() => {
                      void handleSelectSurvey(survey.id);
                    }}
                  >
                    <td className="px-4 py-4 align-middle">
                      <p className="line-clamp-2 font-black text-slate-950 [overflow-wrap:anywhere]">{survey.title}</p>
                      <p className="mt-1 line-clamp-1 text-xs text-slate-600 [overflow-wrap:anywhere]">{survey.description || "ไม่มีคำอธิบาย"}</p>
                    </td>
                    <td className="px-4 py-4 align-middle">
                      {openWave ? (
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_DONE} whitespace-nowrap`}>
                              เปิดรอบอยู่
                            </span>
                            <span className="line-clamp-1 text-xs font-semibold text-slate-900 [overflow-wrap:anywhere]">
                              {openWave.label}
                            </span>
                          </div>
                          {openWaveClosesAt ? (
                            <p className="text-xs text-slate-600">{openWaveClosesAt}</p>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-600">ยังไม่มีรอบที่เปิด</span>
                      )}
                    </td>
                    <td className="px-4 py-4 align-middle">
                      <div className="flex justify-center">
                        {isArchived ? (
                          <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_NEUTRAL} whitespace-nowrap`}>
                            เก็บถาวร
                          </span>
                        ) : (
                          getFollowUpInstrumentLabel(survey.instrumentCode) ? (
                            <span className="text-xs font-semibold text-slate-600">ส่งตามผลประเมิน</span>
                          ) : (
                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={(event) => {
                              event.stopPropagation();
                              void handleToggleSurveyActive(survey, !survey.isActive);
                            }}
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                              survey.isActive ? "bg-emerald-500" : "bg-slate-300"
                            } disabled:cursor-not-allowed disabled:opacity-60`}
                            aria-label={survey.isActive ? "ปิดแบบสอบถาม" : "เปิดแบบสอบถาม"}
                            aria-pressed={survey.isActive}
                          >
                            <span
                              className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                                survey.isActive ? "translate-x-[22px]" : "translate-x-0.5"
                              }`}
                            />
                          </button>
                          )
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-center text-slate-600 align-middle">{survey.questionCount.toLocaleString()}</td>
                    <td className="px-4 py-4 text-center text-slate-600 align-middle">{survey.responseCount.toLocaleString()}</td>
                    <td className="px-4 py-4 text-slate-600 align-middle">{formatThaiDateTime(survey.updatedAt)}</td>
                    <td className="px-4 py-4 text-right align-middle">
                      {isArchived ? (
                        <button
                          type="button"
                          disabled={isRestoring}
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleRestoreSurvey(survey);
                          }}
                          className={restoreButtonClass}
                        >
                          {isRestoring ? (
                            <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />
                          ) : (
                            <RotateCcw className="size-3.5 shrink-0" aria-hidden />
                          )}
                          ดึงกลับ
                        </button>
                      ) : (
                        <div className="relative inline-flex flex-nowrap items-center gap-2">
                          {openWave ? (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                void openWaveSection(survey);
                              }}
                              className={`${UI_ACTION_SECONDARY_COMPACT} shrink-0 whitespace-nowrap max-lg:min-h-11`}
                            >
                              <CalendarClock className="size-3.5 shrink-0" aria-hidden />
                              ดู/ปิดรอบ
                            </button>
                          ) : handleRequestCreateWave ? (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                handleRequestCreateWave(survey);
                              }}
                              className={`${UI_ACTION_SECONDARY_COMPACT} shrink-0 whitespace-nowrap max-lg:min-h-11`}
                            >
                              <CalendarPlus className="size-3.5 shrink-0" aria-hidden />
                              เปิดรอบ
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              setOpenMenuSurveyId((current) => (current === survey.id ? null : survey.id));
                            }}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-800"
                            aria-label="เมนูแบบสอบถาม"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                          {menuOpen ? (
                            <div
                              className="absolute right-0 top-10 z-40 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-left shadow-lg"
                              onClick={(event) => event.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuSurveyId(null);
                                  void handleSelectSurvey(survey.id);
                                }}
                                className="flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                              >
                                <Pencil className="h-4 w-4" />
                                แก้ไข/รายละเอียด
                              </button>
                              <button
                                type="button"
                                disabled={duplicatingId !== null}
                                onClick={() => {
                                  void handleDuplicateSurvey(survey);
                                }}
                                className="flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {duplicatingId === survey.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Copy className="h-4 w-4" />
                                )}
                                ทำสำเนา
                              </button>
                              {getFollowUpInstrumentLabel(survey.instrumentCode) ? null : (
                              <button
                                type="button"
                                onClick={() => {
                                  void handleToggleSurveyActive(survey, !survey.isActive);
                                }}
                                className="flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                              >
                                <Power className="h-4 w-4" />
                                {survey.isActive ? "ปิดแบบสอบถาม" : "เปิดแบบสอบถาม"}
                              </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  void handleRequestDeleteSurvey(survey);
                                }}
                                className="flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50"
                              >
                                <Trash2 className="h-4 w-4" />
                                ลบ
                              </button>
                            </div>
                          ) : null}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {displaySurveys.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-600">
                    {loadingData ? (
                      <InlineLoader variant="table" label="กำลังโหลดแบบสอบถาม" />
                    ) : viewMode === "archived" ? (
                      "ยังไม่มีแบบสอบถามที่เก็บถาวร"
                    ) : (
                      'ยังไม่มีแบบสอบถามในระบบ กด “เพิ่มแบบสอบถาม” เพื่อเริ่มสร้าง'
                    )}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
    </>
  );
}
