"use client";

import { useState } from "react";
import { ChevronDown, Send, Users } from "lucide-react";
import { FilterSummaryChip } from "@/components/ui/filter-summary-chip";
import {
  RosterActionLink,
  RosterMobileCard,
  RosterMobileList,
  RosterPersonCell,
  RosterRow,
  RosterTable,
  RosterTd,
} from "@/components/ui/roster-table";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { useListPagination } from "@/hooks/use-list-pagination";
import { incomingSource, incomingSourceText } from "@/lib/incoming-alerts";
import { crisisContactText, crisisCountText, openCrisisSignal, type CrisisContactSummary } from "@/lib/crisis-contact";
import { stripSeedMarkers } from "@/lib/history-display";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_PAGE_DESCRIPTION, UI_PAGE_TITLE, UI_STATUS_ACTIVE, UI_STATUS_DONE, UI_STATUS_PENDING } from "@/lib/ui-classes";
import { SOURCE_ICON } from "./incoming-source-icon";
import { isCrisisSignal, type AdvisorAlertItem, type StudentRiskLevel, type WellnessSignalItem } from "./types";
import { RISK_BADGE_CLASS, RISK_LABELS, type RiskLevelKey } from "@/lib/risk-labels";

/** แปลงระดับความเสี่ยงของนักศึกษาเป็นคีย์ชุดกลาง ค่าอื่นถือเป็นปกติ */
const riskKey = (level: string): RiskLevelKey =>
  level === "high" || level === "medium" || level === "none" ? level : "normal";

export type AcademicAdviseeSignal = {
  id: string;
  name: string;
  studentId: string | null;
  year: string;
  behaviorRecordCount: number;
  riskLevel: StudentRiskLevel;
  wellnessSignals?: WellnessSignalItem[];
  crisisContact?: CrisisContactSummary | null;
};

type AcademicSignalsViewProps = {
  students: AcademicAdviseeSignal[];
  incomingAlerts: AdvisorAlertItem[];
  updatingAlertId: string | null;
  studentsWithActiveReferral: ReadonlySet<string>;
  formatThaiDateTime: (value: string | null) => string;
  onOpenAdvisee: (studentId: string) => void;
  onAcknowledgeAlert: (alertId: string) => void;
  onRecordContact: (studentId: string) => void;
  onRecordConversation: (student: { id: string; name: string }, alertId: string) => void;
  onReferStudent: (studentId: string, alertId: string) => void;
};

/** แสดงคิวดูแลจากผู้สอนและงานพัฒนานิสิตพร้อมข้อสังเกตของผู้สอน */
export function AcademicSignalsView({
  students,
  incomingAlerts,
  updatingAlertId,
  studentsWithActiveReferral,
  formatThaiDateTime,
  onOpenAdvisee,
  onAcknowledgeAlert,
  onRecordContact,
  onRecordConversation,
  onReferStudent,
}: AcademicSignalsViewProps) {
  const flaggedStudents = students.filter((student) => student.behaviorRecordCount > 0)
    .sort((left, right) => right.behaviorRecordCount - left.behaviorRecordCount);
  const pagination = useListPagination(flaggedStudents, "academic-signals", { fixedRowsPerPage: 10 });

  const [tab, setTab] = useState<"active" | "closed">("active");
  const activeAlerts = incomingAlerts.filter((alert) => alert.status !== "CLOSED")
    .sort((left, right) => Number(isCrisisSignal(right)) - Number(isCrisisSignal(left)));
  const closedTime = (alert: AdvisorAlertItem) => Date.parse(alert.closedAt ?? alert.createdAt);
  const closedAlerts = incomingAlerts.filter((alert) => alert.status === "CLOSED")
    .sort((left, right) => closedTime(right) - closedTime(left));
  const shownAlerts = tab === "active" ? activeAlerts : closedAlerts;
  const studentById = new Map(students.map((student) => [student.id, student]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className={UI_PAGE_TITLE}>เรื่องที่แจ้งเข้ามา</h1>
        <p className={UI_PAGE_DESCRIPTION}>
          เรื่องที่อาจารย์ งานพัฒนานักศึกษา หรือแชท AI แจ้งเกี่ยวกับนักศึกษาของคุณ
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3" role="tablist" aria-label="สถานะเรื่องที่แจ้งเข้ามา">
        <FilterSummaryChip label="ต้องติดตาม" value={activeAlerts.length} selected={tab === "active"} onClick={() => setTab("active")} />
        <FilterSummaryChip label="ปิดเรื่องแล้ว" value={closedAlerts.length} selected={tab === "closed"} onClick={() => setTab("closed")} />
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-6 py-5">
          <h3 className="text-lg font-bold text-slate-800">{tab === "active" ? "เรื่องที่ต้องติดตาม" : "เรื่องที่ปิดแล้ว"}</h3>
          <p className="mt-1 text-sm text-slate-600">
            {tab === "active" ? "คุยแล้วกดบันทึกการพูดคุย ถ้ายังไม่ได้คุย กดรับเรื่องให้ผู้แจ้งรู้ว่าเห็นแล้ว" : "สรุปการพูดคุยฉบับเต็มอยู่ในประวัตินักศึกษา"}
          </p>
        </div>
        {shownAlerts.length === 0 ? (
          <div className="px-6 py-8 text-center text-sm text-slate-600">
            {tab === "active" ? "ไม่มีเรื่องที่ต้องติดตาม" : "ยังไม่มีเรื่องที่ปิดแล้ว"}
          </div>
        ) : (
          <ul className="max-h-[36rem] divide-y divide-slate-100 overflow-y-auto">
            {shownAlerts.map((alert) => {
              const busy = updatingAlertId === alert.id;
              const linkedStudentId = alert.studentId;
              const student = linkedStudentId ? studentById.get(linkedStudentId) : undefined;
              const studentName = student?.name;
              const source = incomingSource(alert) ?? "teacher";
              const SourceIcon = SOURCE_ICON[source];
              const closed = alert.status === "CLOSED";
              const crisisSignal = isCrisisSignal(alert) && !closed ? openCrisisSignal(student?.wellnessSignals) : null;
              const missedContact = student?.crisisContact?.outcome === "UNREACHABLE" ? student.crisisContact : null;
              const hasOpenReferral = Boolean(
                linkedStudentId && studentsWithActiveReferral.has(linkedStudentId)
              );
              const canRefer = Boolean(linkedStudentId) && !hasOpenReferral;
              const rawTitle = stripSeedMarkers(alert.title) || alert.title;
              const heading = studentName ?? (rawTitle || "ข้อสังเกตจากอาจารย์");

              return (
                <li key={alert.id} className="px-6 py-4">
                  <div className="ui-split-row flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-2">
                        <span
                          className={`${STATUS_BADGE_COMPACT} ${
                            closed ? UI_STATUS_DONE : alert.status === "OPEN" ? UI_STATUS_PENDING : UI_STATUS_ACTIVE
                          }`}
                        >
                          {closed ? "ปิดเรื่องแล้ว" : alert.status === "OPEN" ? "รอรับเรื่อง" : "รับเรื่องแล้ว"}
                        </span>
                        {crisisSignal ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ติดต่อโดยเร็ว</span> : null}
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                          <SourceIcon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                          {incomingSourceText(source, alert.reporterName)}
                        </span>
                      </div>
                      {studentName && linkedStudentId ? (
                        <button type="button" onClick={() => onOpenAdvisee(linkedStudentId)} className="block min-h-8 text-left text-sm font-bold text-[#0057A8] hover:underline">{heading}</button>
                      ) : <p className="text-sm font-bold text-slate-900">{heading}</p>}
                      <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600 [overflow-wrap:anywhere]">
                        {stripSeedMarkers(alert.message) || alert.message}
                      </p>
                      {crisisSignal ? (
                        <p className="mt-1 text-sm text-slate-800">
                          {crisisCountText(crisisSignal, formatThaiDateTime)}
                          {missedContact ? ` · ${crisisContactText(missedContact, formatThaiDateTime)}` : ""}
                        </p>
                      ) : null}
                      {closed ? (
                        <div className="mt-3 rounded-xl bg-slate-50 px-3.5 py-3">
                          <p className="text-xs font-semibold text-slate-600">ข้อความตอนปิดเรื่อง</p>
                          <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800 [overflow-wrap:anywhere]">
                            {stripSeedMarkers(alert.resolutionNote) || "ปิดโดยไม่มีข้อความ"}
                          </p>
                        </div>
                      ) : null}
                      <p className="mt-2 text-xs text-slate-600">
                        แจ้งเมื่อ {formatThaiDateTime(alert.createdAt)}
                        {closed && alert.closedAt ? ` · ปิดเมื่อ ${formatThaiDateTime(alert.closedAt)}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 sm:justify-end">
                      {closed && studentName && linkedStudentId ? (
                        <button type="button" onClick={() => onOpenAdvisee(linkedStudentId)} className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11`}>
                          ดูบันทึกในประวัติ
                        </button>
                      ) : null}
                      {alert.status === "OPEN" ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onAcknowledgeAlert(alert.id)}
                          className={`${studentName ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT} min-h-11`}
                        >
                          รับเรื่อง
                        </button>
                      ) : null}
                      {alert.status === "ACKNOWLEDGED" && linkedStudentId || alert.status === "OPEN" && studentName ? (
                        <button
                          type="button"
                          disabled={busy || !canRefer}
                          title={
                            hasOpenReferral
                              ? "ส่งต่อไว้แล้วและยังไม่ปิดเรื่อง"
                              : "ส่งต่อได้ตามดุลพินิจ — ต้องเขียนข้อมูลให้ผู้เชี่ยวชาญอ่าน"
                          }
                          onClick={() => { if (linkedStudentId) onReferStudent(linkedStudentId, alert.id); }}
                          className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11`}
                        >
                          <Send className="h-3.5 w-3.5" />
                          ส่งต่อ
                        </button>
                      ) : null}
                      {crisisSignal && student ? (
                        <button type="button" onClick={() => onRecordContact(student.id)} className={`${UI_ACTION_PRIMARY_COMPACT} min-h-11`}>
                          บันทึกผลการติดต่อ
                        </button>
                      ) : alert.status === "ACKNOWLEDGED" || (alert.status === "OPEN" && studentName) ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onRecordConversation({ id: linkedStudentId ?? "", name: heading }, alert.id)}
                          className={`${UI_ACTION_PRIMARY_COMPACT} min-h-11`}
                        >
                          บันทึกการพูดคุย
                        </button>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {flaggedStudents.length ? (
      <details className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-5 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 sm:px-6 [&::-webkit-details-marker]:hidden">
          นักศึกษาที่เคยมีข้อสังเกตจากอาจารย์ {flaggedStudents.length.toLocaleString("th-TH")} คน
          <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <RosterTable
          scrollLabel="นักศึกษาที่เคยมีข้อสังเกตจากอาจารย์"
          columns={[
            { key: "student", label: "ชื่อ-นามสกุล", width: "40%" },
            { key: "records", label: "ข้อสังเกต", width: "14%", align: "center" },
            { key: "risk", label: "สถานะ", width: "20%", align: "center" },
            { key: "actions", label: "จัดการ", width: "26%", align: "right" },
          ]}
          emptyMessage="ไม่มีรายชื่อ"
        >
          {pagination.pageItems.map((student) => (
            <RosterRow key={student.id}>
              <RosterTd>
                <RosterPersonCell name={student.name} meta={`${student.studentId || "-"}${student.year ? ` · ปี ${student.year}` : ""}`} />
              </RosterTd>
              <RosterTd align="center">{student.behaviorRecordCount}</RosterTd>
              <RosterTd align="center">
                <span className={`${STATUS_BADGE_COMPACT} ${RISK_BADGE_CLASS[riskKey(student.riskLevel)]}`}>{RISK_LABELS[riskKey(student.riskLevel)]}</span>
              </RosterTd>
              <RosterTd align="right">
                <RosterActionLink onClick={() => onOpenAdvisee(student.id)}>
                  <Users className="h-3.5 w-3.5" />
                  เปิดประวัติ
                </RosterActionLink>
              </RosterTd>
            </RosterRow>
          ))}
        </RosterTable>
        <RosterMobileList
          emptyMessage="ไม่มีรายชื่อ"
        >
          {pagination.pageItems.map((student) => (
            <RosterMobileCard key={student.id}>
              <RosterPersonCell
                name={student.name}
                meta={`${student.studentId || "-"}${student.year ? ` · ปี ${student.year}` : ""}`}
              />
              <p className="text-sm text-slate-600">ข้อสังเกต {student.behaviorRecordCount} รายการ</p>
              <div className="flex items-center justify-between">
                <span className={`${STATUS_BADGE_COMPACT} ${RISK_BADGE_CLASS[riskKey(student.riskLevel)]}`}>{RISK_LABELS[riskKey(student.riskLevel)]}</span>
                <RosterActionLink onClick={() => onOpenAdvisee(student.id)}>
                  <Users className="h-3.5 w-3.5" />
                  เปิดประวัติ
                </RosterActionLink>
              </div>
            </RosterMobileCard>
          ))}
        </RosterMobileList>
        {pagination.totalPages > 1 ? (
          <ListPaginationFooter
            total={pagination.total}
            rangeStart={pagination.rangeStart}
            rangeEnd={pagination.rangeEnd}
            currentPage={pagination.currentPage}
            canGoPrev={pagination.canGoPrev}
            canGoNext={pagination.canGoNext}
            onPrev={() => pagination.setCurrentPage(pagination.currentPage - 1)}
            onNext={() => pagination.setCurrentPage(pagination.currentPage + 1)}
          />
        ) : null}
      </details>
      ) : null}
    </div>
  );
}
