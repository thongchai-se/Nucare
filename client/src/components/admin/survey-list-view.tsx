"use client";

import { InlineLoader } from "@/components/ui/page-loader";
import type { Dispatch, SetStateAction } from "react";
import { BarChart3, CalendarClock, CalendarPlus, ClipboardList, Copy, Loader2, MoreVertical, Pencil, Plus, Power, RotateCcw, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { getFollowUpInstrumentLabel } from "@/lib/follow-up-instruments";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { formatOpenWaveClosesAt, getOpenSurveyWave } from "@/lib/survey-open-wave";
import {
  UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_STATUS_DONE, UI_STATUS_NEUTRAL,
} from "@/lib/ui-classes";
import type { Survey } from "@/types/survey";

type SurveyListViewProps = {
  activeSurveys: Survey[];
  archivedSurveys: Survey[];
  displaySurveys: Survey[];
  loadingData: boolean;
  viewMode: "active" | "archived";
  openMenuSurveyId: string | null;
  restoringId: string | null;
  duplicatingId: string | null;
  formatThaiDateTime: (value: string | null) => string;
  handleCreateNew: () => void;
  handleSelectSurvey: (surveyId: string) => void | Promise<void>;
  handleToggleSurveyActive: (survey: Survey, nextIsActive: boolean) => void | Promise<void>;
  handleRequestDeleteSurvey: (survey: Survey) => void | Promise<void>;
  handleRestoreSurvey: (survey: Survey) => void | Promise<void>;
  handleDuplicateSurvey: (survey: Survey) => void | Promise<void>;
  /** เปิดหน้าต่างสร้างรอบใหม่จากรายการโดยไม่ต้องเข้าหน้าแก้ไข */
  handleRequestCreateWave: (survey: Survey) => void;
  /** เปิดหน้าแก้ไขไปยังส่วนจัดการรอบเปิดของแบบสอบถามโดยตรง */
  handleManageWaves: (survey: Survey) => void | Promise<void>;
  handleViewResults: (survey: Survey) => void;
  setViewMode: Dispatch<SetStateAction<"active" | "archived">>;
  setOpenMenuSurveyId: Dispatch<SetStateAction<string | null>>;
};

const ROW_BUTTON = "min-h-11 flex-1 justify-center whitespace-nowrap sm:flex-none";
const MENU_ITEM = "flex min-h-11 w-full items-center gap-2 px-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

export function SurveyListView({
  activeSurveys,
  archivedSurveys,
  displaySurveys,
  loadingData,
  viewMode,
  openMenuSurveyId,
  restoringId,
  duplicatingId,
  formatThaiDateTime,
  handleCreateNew,
  handleSelectSurvey,
  handleToggleSurveyActive,
  handleRequestDeleteSurvey,
  handleRestoreSurvey,
  handleDuplicateSurvey,
  handleRequestCreateWave,
  handleManageWaves,
  handleViewResults,
  setViewMode,
  setOpenMenuSurveyId,
}: SurveyListViewProps) {
  const isArchived = viewMode === "archived";

  return (
    <section aria-label="รายการแบบสอบถาม" className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        {archivedSurveys.length > 0 || isArchived ? (
          <div role="group" aria-label="เลือกรายการ" className="flex gap-1 rounded-xl bg-slate-100 p-1 sm:w-fit">
            {([["active", "ใช้งาน", activeSurveys.length], ["archived", "เก็บถาวร", archivedSurveys.length]] as const).map(([mode, label, count]) => (
              <button key={mode} type="button" aria-pressed={viewMode === mode} onClick={() => setViewMode(mode)}
                className={`min-h-11 flex-1 rounded-lg px-4 text-sm font-bold transition-colors sm:flex-none ${viewMode === mode ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-800"}`}>
                {label} {count}
              </button>
            ))}
          </div>
        ) : <h2 className="text-base font-semibold text-slate-900">ทั้งหมด {activeSurveys.length} แบบ</h2>}
        {isArchived ? null : (
          <button type="button" onClick={handleCreateNew} className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11 justify-center`}>
            <Plus className="size-4 shrink-0" aria-hidden />
            เพิ่มแบบสอบถาม
          </button>
        )}
      </div>

      {displaySurveys.length === 0 ? (
        loadingData ? <InlineLoader label="กำลังโหลดแบบสอบถาม" /> : (
          <EmptyState icon={ClipboardList} title={isArchived ? "ยังไม่มีแบบสอบถามที่เก็บถาวร" : "ยังไม่มีแบบสอบถาม"}
            description={isArchived ? "" : "กดเพิ่มแบบสอบถามเพื่อเริ่มสร้าง"} />
        )
      ) : (
        <ul className="divide-y divide-slate-100">
          {displaySurveys.map((survey) => {
            const openWave = getOpenSurveyWave(survey);
            const closesAt = openWave ? formatOpenWaveClosesAt(openWave, formatThaiDateTime) : null;
            const followUp = getFollowUpInstrumentLabel(survey.instrumentCode);
            const menuOpen = openMenuSurveyId === survey.id;

            return (
              <li key={survey.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-6">
                <div className="min-w-0 flex-1">
                  <button type="button" onClick={() => void handleSelectSurvey(survey.id)}
                    className="rounded-md text-left text-base font-semibold text-slate-900 [overflow-wrap:anywhere] hover:text-[#0057A8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40">
                    {survey.title}
                  </button>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
                    {openWave ? (
                      <>
                        <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_DONE}`}>เปิดรับคำตอบ</span>
                        <span className="[overflow-wrap:anywhere]">{openWave.label}{closesAt ? ` · ${closesAt}` : ""}</span>
                      </>
                    ) : isArchived || survey.status === "DRAFT" ? (
                      <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_NEUTRAL}`}>{isArchived ? "เก็บถาวร" : "ฉบับร่าง"}</span>
                    ) : (
                      <span>{followUp ? "ส่งให้อัตโนมัติตามผลประเมิน" : "ยังไม่เปิดรับคำตอบ"}</span>
                    )}
                    {survey.responseCount > 0 ? (
                      <span className="tabular-nums">· ตอบแล้ว {survey.responseCount.toLocaleString()} ครั้ง</span>
                    ) : null}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {isArchived ? (
                    <button type="button" disabled={restoringId === survey.id} onClick={() => void handleRestoreSurvey(survey)}
                      className={`${UI_ACTION_SECONDARY_COMPACT} ${ROW_BUTTON}`}>
                      {restoringId === survey.id
                        ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />
                        : <RotateCcw className="size-4 shrink-0" aria-hidden />}
                      ดึงกลับ
                    </button>
                  ) : openWave ? (
                    <button type="button" onClick={() => void handleManageWaves(survey)}
                      className={`${UI_ACTION_SECONDARY_COMPACT} ${ROW_BUTTON} sm:w-32`}>
                      <CalendarClock className="size-4 shrink-0" aria-hidden />
                      ดู/ปิดรอบ
                    </button>
                  ) : (
                    <button type="button" onClick={() => handleRequestCreateWave(survey)}
                      className={`${followUp ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT} ${ROW_BUTTON} sm:w-32`}>
                      <CalendarPlus className="size-4 shrink-0" aria-hidden />
                      เปิดรอบ
                    </button>
                  )}
                  {survey.responseCount > 0 ? (
                    <button type="button" onClick={() => handleViewResults(survey)} className={`${UI_ACTION_SECONDARY_COMPACT} ${ROW_BUTTON}`}>
                      <BarChart3 className="size-4 shrink-0" aria-hidden />
                      ดูผล
                    </button>
                  ) : null}

                  <div className="relative shrink-0" onKeyDown={(event) => { if (event.key === "Escape") setOpenMenuSurveyId(null); }}>
                    <button type="button" aria-label={`เมนูของ ${survey.title}`} aria-expanded={menuOpen}
                      onClick={() => setOpenMenuSurveyId((current) => (current === survey.id ? null : survey.id))}
                      className="inline-flex size-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-800">
                      <MoreVertical className="size-4" aria-hidden />
                    </button>
                    {menuOpen ? (
                      <div className="absolute right-0 top-12 z-40 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-left shadow-lg">
                        <button type="button" className={MENU_ITEM}
                          onClick={() => { setOpenMenuSurveyId(null); void handleSelectSurvey(survey.id); }}>
                          <Pencil className="size-4" aria-hidden />
                          แก้ไขคำถาม
                        </button>
                        {isArchived ? null : (
                          <>
                            <button type="button" className={MENU_ITEM} disabled={duplicatingId !== null}
                              onClick={() => void handleDuplicateSurvey(survey)}>
                              {duplicatingId === survey.id
                                ? <Loader2 className="size-4 animate-spin" aria-hidden />
                                : <Copy className="size-4" aria-hidden />}
                              ทำสำเนา
                            </button>
                            {openWave ? (
                              <button type="button" className={MENU_ITEM} onClick={() => void handleToggleSurveyActive(survey, false)}>
                                <Power className="size-4" aria-hidden />
                                ปิดรับคำตอบ
                              </button>
                            ) : null}
                            <button type="button" className={`${MENU_ITEM} text-red-700 hover:bg-red-50`}
                              onClick={() => void handleRequestDeleteSurvey(survey)}>
                              <Trash2 className="size-4" aria-hidden />
                              ลบ
                            </button>
                          </>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
