"use client";

import { RecordTable } from "@/components/ui/record-table";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { studentLine } from "@/lib/student-id";
import { useState } from "react";
import { Send } from "lucide-react";
import { FILTER_CHIP_GROUP, FilterSummaryChip } from "@/components/ui/filter-summary-chip";
import { RosterPersonCell, RosterTableCard } from "@/components/ui/roster-table";
import { ROW_MENU_ITEM, RowMenu } from "@/components/ui/row-menu";
import { WorkspaceHeading } from "@/components/ui/workspace-heading";
import { incomingSource, incomingSourceText, isUrgentReport } from "@/lib/incoming-alerts";
import { crisisContactText, crisisCountText, openCrisisSignal, type CrisisContactSummary } from "@/lib/crisis-contact";
import { stripSeedMarkers } from "@/lib/history-display";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_STATUS_ACTIVE, UI_STATUS_DONE, UI_STATUS_PENDING } from "@/lib/ui-classes";
import { isCrisisSignal, type AdvisorAlertItem, type StudentRiskLevel, type WellnessSignalItem } from "./types";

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

/** แชทพบข้อความวิกฤตขึ้นก่อน แล้วเรื่องที่ผู้แจ้งเลือกว่าเร่งด่วน */
const urgencyOf = (alert: AdvisorAlertItem) => isCrisisSignal(alert) ? 2 : Number(isUrgentReport(alert));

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
  const nameOrYou = useNameOrYou();
  const [tab, setTab] = useState<"active" | "closed">("active");
  const activeAlerts = incomingAlerts.filter((alert) => alert.status !== "CLOSED")
    .sort((left, right) => urgencyOf(right) - urgencyOf(left));
  const closedTime = (alert: AdvisorAlertItem) => Date.parse(alert.closedAt ?? alert.createdAt);
  const closedAlerts = incomingAlerts.filter((alert) => alert.status === "CLOSED")
    .sort((left, right) => closedTime(right) - closedTime(left));
  const shownAlerts = tab === "active" ? activeAlerts : closedAlerts;
  const studentById = new Map(students.map((student) => [student.id, student]));

  const headingOf = (alert: AdvisorAlertItem) => stripSeedMarkers(alert.title) || alert.title || "ข้อสังเกตจากอาจารย์";

  return (
    <div className="space-y-6">
      <WorkspaceHeading title="เรื่องที่แจ้งเข้ามา" description="มีผู้เป็นห่วงนักศึกษาของคุณ คุยกับนักศึกษาแล้วบันทึกการพูดคุย" />

      <div className={FILTER_CHIP_GROUP} role="tablist" aria-label="สถานะเรื่องที่แจ้งเข้ามา">
        <FilterSummaryChip label="รอคุณติดตาม" value={activeAlerts.length} selected={tab === "active"} onClick={() => setTab("active")} />
        <FilterSummaryChip label="จบแล้ว" value={closedAlerts.length} selected={tab === "closed"} onClick={() => setTab("closed")} />
      </div>

      <RosterTableCard>
        <RecordTable
          label={tab === "active" ? "เรื่องที่รอคุณติดตาม" : "เรื่องที่จบแล้ว"} items={shownAlerts} rowKey={({ id }) => id} actionsWidth="36%"
          emptyMessage={tab === "active" ? "ไม่มีเรื่องที่รอคุณติดตาม" : "ยังไม่มีเรื่องที่จบแล้ว"}
          columns={[
            { key: "student", label: "นักศึกษา", width: "22%", render: (alert) => {
              const student = alert.studentId ? studentById.get(alert.studentId) : undefined;
              return student
                ? <RosterPersonCell name={student.name} meta={studentLine(student.studentId, student.year)} onClick={() => onOpenAdvisee(student.id)} />
                : <RosterPersonCell name={headingOf(alert)} />;
            } },
            { key: "message", label: "เรื่องที่แจ้ง", width: "28%", render: (alert) => {
              const source = incomingSource(alert) ?? "teacher";
              const student = alert.studentId ? studentById.get(alert.studentId) : undefined;
              const crisisSignal = isCrisisSignal(alert) && alert.status !== "CLOSED" ? openCrisisSignal(student?.wellnessSignals) : null;
              const missedContact = student?.crisisContact?.outcome === "UNREACHABLE" ? student.crisisContact : null;
              return (
                <>
                  <p className="whitespace-pre-wrap text-slate-900">{stripSeedMarkers(alert.message) || alert.message}</p>
                  {crisisSignal ? (
                    <p className="mt-1">{crisisCountText(crisisSignal, formatThaiDateTime)}{missedContact ? ` · ${crisisContactText(missedContact, formatThaiDateTime, nameOrYou)}` : ""}</p>
                  ) : null}
                  {alert.status === "CLOSED" ? <p className="mt-1 text-xs text-slate-700">ผล: {stripSeedMarkers(alert.resolutionNote) || "ปิดโดยไม่มีข้อความ"}</p> : null}
                  <p className="mt-1 text-xs text-slate-600">{incomingSourceText(source, nameOrYou(alert.reporterName))} · {formatThaiDateTime(alert.createdAt)}</p>
                </>
              );
            } },
            { key: "status", label: "สถานะ", width: "14%", render: (alert) => {
              const student = alert.studentId ? studentById.get(alert.studentId) : undefined;
              const urgent = alert.status !== "CLOSED" && (isUrgentReport(alert) || (isCrisisSignal(alert) && openCrisisSignal(student?.wellnessSignals)));
              return (
                <span className="flex flex-wrap gap-1.5">
                  {urgent ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ติดต่อโดยเร็ว</span> : null}
                  <span className={`${STATUS_BADGE_COMPACT} ${alert.status === "CLOSED" ? UI_STATUS_DONE : alert.status === "OPEN" ? UI_STATUS_PENDING : UI_STATUS_ACTIVE}`}>
                    {alert.status === "CLOSED" ? "จบแล้ว" : alert.status === "OPEN" ? "เรื่องใหม่" : "รับเรื่องแล้ว"}
                  </span>
                </span>
              );
            } },
          ]}
          actions={(alert) => {
            const busy = updatingAlertId === alert.id;
            const linkedStudentId = alert.studentId;
            const student = linkedStudentId ? studentById.get(linkedStudentId) : undefined;
            if (alert.status === "CLOSED") {
              return student ? <button type="button" onClick={() => onOpenAdvisee(student.id)} className={UI_ACTION_SECONDARY_COMPACT}>ดูบันทึก</button> : null;
            }
            const open = alert.status === "OPEN";
            const crisisSignal = isCrisisSignal(alert) ? openCrisisSignal(student?.wellnessSignals) : null;
            const hasOpenReferral = Boolean(linkedStudentId && studentsWithActiveReferral.has(linkedStudentId));
            return (
              <>
                {linkedStudentId && student ? (
                  <RowMenu label={`คำสั่งอื่นของ ${student.name}`}>
                    <button type="button" disabled={busy || hasOpenReferral} className={ROW_MENU_ITEM} onClick={() => onReferStudent(linkedStudentId, alert.id)}>
                      <Send className="size-4" aria-hidden />{hasOpenReferral ? "ส่งต่อไว้แล้ว" : "ส่งต่อให้ทีมอื่น"}
                    </button>
                  </RowMenu>
                ) : null}
                {open ? <button type="button" disabled={busy} onClick={() => onAcknowledgeAlert(alert.id)} className={student ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT}>รับเรื่อง</button> : null}
                {crisisSignal && student ? (
                  <button type="button" onClick={() => onRecordContact(student.id)} className={UI_ACTION_PRIMARY_COMPACT}>บันทึกผลการติดต่อ</button>
                ) : !open || student ? (
                  <button type="button" disabled={busy} onClick={() => onRecordConversation({ id: linkedStudentId ?? "", name: student?.name ?? headingOf(alert) }, alert.id)} className={UI_ACTION_PRIMARY_COMPACT}>บันทึกการพูดคุย</button>
                ) : null}
              </>
            );
          }}
        />
      </RosterTableCard>
    </div>
  );
}
