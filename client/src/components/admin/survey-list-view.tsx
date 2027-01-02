"use client";

import { RecordTable } from "@/components/ui/record-table";
import { RosterSelectFilter, RosterTableCard } from "@/components/ui/roster-table";
import { ROW_MENU_ITEM, RowMenu } from "@/components/ui/row-menu";
import { InlineLoader } from "@/components/ui/page-loader";
import type { Dispatch, SetStateAction } from "react";
import { Copy, Loader2, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { formatOpenWaveClosesAt, getOpenSurveyWave } from "@/lib/survey-open-wave";
import {
  UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_BUTTON_PRIMARY, UI_STATUS_DONE, UI_STATUS_NEUTRAL,
} from "@/lib/ui-classes";
import type { Survey } from "@/types/survey";

type SurveyListViewProps = {
  activeSurveys: Survey[];
  archivedSurveys: Survey[];
  displaySurveys: Survey[];
  loadingData: boolean;
  viewMode: "active" | "archived";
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
  /** แบบที่มีเส้นโยงเข้ามา ระบบส่งให้ทีละคนตามผลของแบบก่อนหน้า */
  linkedSurveyIds: ReadonlySet<string>;
};


export function SurveyListView({
  activeSurveys,
  archivedSurveys,
  displaySurveys,
  loadingData,
  viewMode,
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
  linkedSurveyIds,
}: SurveyListViewProps) {
  const isArchived = viewMode === "archived";

  return (
    <section aria-label="รายการแบบสอบถาม" className="space-y-4">
      {isArchived ? null : (
        <div className="flex justify-end">
          <button type="button" onClick={handleCreateNew} className={UI_BUTTON_PRIMARY}><Plus className="size-4 shrink-0" aria-hidden />เพิ่มแบบสอบถาม</button>
        </div>
      )}
      <RosterTableCard toolbar={archivedSurveys.length || isArchived ? (
        <RosterSelectFilter value={viewMode} onChange={(value) => setViewMode(value as typeof viewMode)} aria-label="เลือกรายการ">
          <option value="active">{`ใช้งาน (${activeSurveys.length})`}</option>
          <option value="archived">{`เก็บถาวร (${archivedSurveys.length})`}</option>
        </RosterSelectFilter>
      ) : undefined}>
        {displaySurveys.length === 0 && loadingData ? <InlineLoader variant="table" flush label="กำลังโหลดแบบสอบถาม" /> : (
          <RecordTable
            label="แบบสอบถาม" items={displaySurveys} rowKey={({ id }) => id} actionsWidth="34%"
            emptyMessage={isArchived ? "ยังไม่มีแบบสอบถามที่เก็บถาวร" : "ยังไม่มีแบบสอบถาม กดเพิ่มแบบสอบถามเพื่อเริ่มสร้าง"}
            columns={[
              { key: "title", label: "แบบสอบถาม", width: "32%", render: (survey) => (
                <button type="button" onClick={() => void handleSelectSurvey(survey.id)}
                  className="rounded-md text-left font-medium text-slate-900 hover:text-[#0057A8] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40">
                  {survey.title}
                </button>
              ) },
              { key: "status", label: "สถานะ", width: "22%", render: (survey) => {
                const openWave = getOpenSurveyWave(survey);
                const closesAt = openWave ? formatOpenWaveClosesAt(openWave, formatThaiDateTime) : null;
                if (openWave) {
                  return (
                    <>
                      <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_DONE}`}>เปิดรับคำตอบ</span>
                      <p className="mt-1 text-xs text-slate-600">{openWave.label}{closesAt ? ` · ${closesAt}` : ""}</p>
                    </>
                  );
                }
                if (isArchived || survey.status === "DRAFT") return <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_NEUTRAL}`}>{isArchived ? "เก็บถาวร" : "ฉบับร่าง"}</span>;
                return linkedSurveyIds.has(survey.id) ? "ส่งให้อัตโนมัติตามผลประเมิน" : "ยังไม่เปิดรับคำตอบ";
              } },
              { key: "count", label: "ตอบแล้ว", width: "12%", render: (survey) => `${survey.responseCount.toLocaleString("th-TH")} ครั้ง` },
            ]}
            actions={(survey) => {
              const openWave = getOpenSurveyWave(survey);
              const followUp = linkedSurveyIds.has(survey.id);
              return (
                <>
                  <RowMenu label={`เมนูของ ${survey.title}`}>
                    <button type="button" className={ROW_MENU_ITEM} onClick={() => void handleSelectSurvey(survey.id)}><Pencil className="size-4" aria-hidden />แก้ไขคำถาม</button>
                    {isArchived ? null : (
                      <>
                        <button type="button" className={ROW_MENU_ITEM} disabled={duplicatingId !== null} onClick={() => void handleDuplicateSurvey(survey)}><Copy className="size-4" aria-hidden />ทำสำเนา</button>
                        {openWave ? <button type="button" className={ROW_MENU_ITEM} onClick={() => void handleToggleSurveyActive(survey, false)}><Power className="size-4" aria-hidden />ปิดรับคำตอบ</button> : null}
                        <button type="button" className={`${ROW_MENU_ITEM} !text-red-700 hover:bg-red-50`} onClick={() => void handleRequestDeleteSurvey(survey)}><Trash2 className="size-4" aria-hidden />ลบ</button>
                      </>
                    )}
                  </RowMenu>
                  {survey.responseCount > 0 ? <button type="button" onClick={() => handleViewResults(survey)} className={UI_ACTION_SECONDARY_COMPACT}>ดูผล</button> : null}
                  {isArchived ? (
                    <button type="button" disabled={restoringId === survey.id} onClick={() => void handleRestoreSurvey(survey)} className={UI_ACTION_PRIMARY_COMPACT}>
                      {restoringId === survey.id ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden /> : null}ดึงกลับ
                    </button>
                  ) : openWave ? (
                    <button type="button" onClick={() => void handleManageWaves(survey)} className={UI_ACTION_PRIMARY_COMPACT}>ดู/ปิดรอบ</button>
                  ) : (
                    <button type="button" onClick={() => handleRequestCreateWave(survey)} className={followUp ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT}>เปิดรอบ</button>
                  )}
                </>
              );
            }}
          />
        )}
      </RosterTableCard>
    </section>
  );
}
