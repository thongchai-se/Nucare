"use client";

import { useId, useState } from "react";
import { CareStatusBadge } from "@/components/care-status-badge";
import { CarePlanPanel } from "@/components/care-plan-panel";
import { CaseFollowUpPanel } from "@/components/case-follow-up-panel";
import { StudentContactPanel } from "@/components/student-contact-panel";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { PromptDialog } from "@/components/ui/prompt-dialog";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { caseCareStatus } from "@/lib/care-level";
import { formatQueueWait } from "@/lib/format-queue-wait";
import { referralStatusBadgeClass, STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { formatStudentIdDisplay } from "@/lib/student-id";
import { UI_ACTION_SECONDARY_COMPACT, UI_DIALOG_CANCEL, UI_DIALOG_DANGER, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";
import { MonitorHistory } from "./care-monitor-view";
import { MeetingDialog, meetingSummary, useStudentMeetings } from "./meeting-dialog";
import type { WelfareCaseOrigin, WelfareReferralStatus, WelfareTask } from "./types";

export type CaseStatusExtras = { staffNote?: string; closedReason?: string; advisorMessage?: string };

const ORIGIN_LABEL: Record<WelfareCaseOrigin, string> = {
  SCREENING: "มาจากผลแบบประเมิน",
  INTAKE: "เจ้าหน้าที่เปิดเคส",
  CONSULTATION: "มาจากคำขอปรึกษา",
  STUDENT: "นักศึกษาขอนัดเอง",
  DIRECT: "ส่งต่อโดยตรง",
};

const STATUS_LABEL: Record<WelfareReferralStatus, string> = {
  PENDING: "รอรับเคส",
  ACCEPTED: "กำลังดูแล",
  CLOSED: "ปิดเคสแล้ว",
};

const FIELD = "w-full rounded-xl border border-slate-300 bg-white p-3 text-base outline-none focus:ring-2 focus:ring-blue-500 sm:text-sm";
const LABEL = "mb-1 block text-xs font-semibold text-slate-700";

/** ฟอร์มปิดเคส เหตุผลจำเป็น ข้อความถึงผู้ส่งต่อไม่บังคับ */
function CloseCaseDialog({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: (extras: CaseStatusExtras) => void }) {
  const id = useId();
  const [closedReason, setClosedReason] = useState("");
  const [staffNote, setStaffNote] = useState("");
  const [advisorMessage, setAdvisorMessage] = useState("");
  const [error, setError] = useState("");

  return (
    <AppDialogShell labelledBy={`${id}-title`} onEscape={onCancel} panelClassName="max-w-md">
      <AppDialogHeader titleId={`${id}-title`} title="ปิดเคส" onClose={onCancel} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
        <label className="block">
          <span className={LABEL}>เหตุผลที่ปิดเคส</span>
          <textarea rows={3} value={closedReason} onChange={(event) => { setClosedReason(event.target.value); setError(""); }}
            placeholder="เช่น ช่วยเหลือเรียบร้อย / ส่งต่อหน่วยงานอื่นแล้ว" className={FIELD} />
        </label>
        <label className="block">
          <span className={LABEL}>บันทึกสรุปเพิ่มเติม (ไม่บังคับ)</span>
          <textarea rows={2} value={staffNote} onChange={(event) => setStaffNote(event.target.value)} className={FIELD} />
        </label>
        <label className="block">
          <span className={LABEL}>ฝากถึงอาจารย์ผู้ส่งต่อ (ไม่บังคับ อาจารย์จะเห็นข้อความ)</span>
          <textarea rows={2} maxLength={1000} value={advisorMessage} onChange={(event) => setAdvisorMessage(event.target.value)}
            placeholder="เช่น ได้รับทุนแล้ว ดูแลการเรียนตามปกติ" className={FIELD} />
        </label>
        {error ? <InlineAlert>{error}</InlineAlert> : null}
      </div>
      <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
        <button type="button" onClick={onCancel} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
        <button
          type="button"
          className={UI_DIALOG_DANGER}
          onClick={() => {
            if (!closedReason.trim()) {
              setError("กรุณาระบุเหตุผลที่ปิดเคส");
              return;
            }
            onConfirm({
              closedReason: closedReason.trim(),
              staffNote: staffNote.trim() || undefined,
              advisorMessage: advisorMessage.trim() || undefined,
            });
          }}
        >
          ปิดเคส
        </button>
      </div>
    </AppDialogShell>
  );
}

type CaseDialogProps = {
  task: WelfareTask;
  currentUserId: string;
  busy: boolean;
  onClose: () => void;
  onUpdateStatus: (referralId: string, status: WelfareReferralStatus, extras?: CaseStatusExtras) => Promise<boolean>;
  /** รับช่วงเคสที่เพื่อนร่วมทีมกำลังประสาน */
  onClaim: (referralId: string, staffNote?: string) => void | Promise<void>;
  onFollowUpSaved: () => void | Promise<void>;
};

/** หน้าต่างเคสเดียวของงานพัฒนานักศึกษา รับเคส ติดตาม แผนดูแล และปิดเคสอยู่ที่เดียว */
export function CaseDialog({ task, currentUserId, busy, onClose, onUpdateStatus, onClaim, onFollowUpSaved }: CaseDialogProps) {
  const nameOrYou = useNameOrYou();
  const id = useId();
  const [action, setAction] = useState<"close" | "claim" | "meeting" | null>(null);
  const { byStudent, reload } = useStudentMeetings(true);
  const meeting = byStudent.get(task.studentUserId) ?? null;
  const mine = task.acceptedByUserId === currentUserId;
  const status = task.referralStatus;
  const ownedByOther = status === "ACCEPTED" && Boolean(task.acceptedByUserId) && !mine;
  const heldByOther = status === "PENDING" && task.holder?.mine === false;
  const subtitle = [formatStudentIdDisplay(task.studentCode), task.year && task.year !== "-" ? `ชั้นปี ${task.year}` : ""]
    .filter(Boolean).join(" · ");

  return (
    <>
      <AppDialogShell labelledBy={`${id}-title`} onEscape={busy ? undefined : onClose} panelClassName="max-w-2xl">
        <AppDialogHeader titleId={`${id}-title`} title={task.studentName} subtitle={subtitle} onClose={onClose} busy={busy} />
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          <div>
            <p className="flex flex-wrap items-center gap-2">
              {task.isUrgent ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span> : null}
              <span className={`${STATUS_BADGE_COMPACT} ${referralStatusBadgeClass(status)}`}>{STATUS_LABEL[status]}</span>
              {status === "PENDING" ? null : <CareStatusBadge status={caseCareStatus(status, task.careLevel)} />}
            </p>
            <p className="mt-2 text-sm text-slate-700 [overflow-wrap:anywhere]">
              ส่งต่อโดย {nameOrYou(task.owner)}{mine ? " · คุณดูแลเคสนี้" : task.acceptedByName ? ` · ผู้ดูแล ${task.acceptedByName}` : ""}
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              {ORIGIN_LABEL[task.origin]} · {status === "PENDING" ? formatQueueWait(task.createdAt) : task.updatedAt}
            </p>
          </div>

          {mine || status === "PENDING" ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-xs font-semibold text-slate-600">เหตุผลที่ส่งต่อ</p>
              <p className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-900 [overflow-wrap:anywhere]">{task.note || "—"}</p>
            </div>
          ) : null}
          {mine ? (
            <StudentContactPanel email={task.email} phone={task.phone} guardianPhone={task.guardianPhone} />
          ) : (
            <InlineAlert tone="info">
              {status !== "PENDING" ? "เหตุผลที่ส่งต่อและเบอร์ติดต่อแสดงเฉพาะผู้รับเคส"
                : heldByOther ? `${task.holder?.name} ดูแลนักศึกษาคนนี้อยู่ เรื่องเพิ่มจึงรับได้เฉพาะผู้ดูแลเดิม`
                : task.holder?.mine ? "เรื่องเพิ่มของนักศึกษาที่คุณดูแลอยู่ เบอร์ติดต่อจะแสดงหลังกดรับเคส"
                : "เบอร์ติดต่อจะแสดงหลังกดรับเคส"}
            </InlineAlert>
          )}

          {(mine && status === "ACCEPTED") || meeting ? (
            <section aria-label="นัดพบ" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">นัดพบตัว</p>
                <p className="mt-1 text-sm text-slate-600 [overflow-wrap:anywhere]">{meeting ? meetingSummary(meeting) : "ยังไม่มีนัด"}</p>
              </div>
              {(mine && status === "ACCEPTED" && !meeting) || meeting?.canManage ? (
                <button type="button" onClick={() => setAction("meeting")} className={UI_ACTION_SECONDARY_COMPACT}>
                  {meeting ? "แก้ไขนัด" : "นัดพบ"}
                </button>
              ) : null}
            </section>
          ) : null}

          {mine && status === "ACCEPTED" ? (
            <CaseFollowUpPanel key={task.id} basePath="/api/student-development" item={{ ...task, referralId: task.id }} onSaved={onFollowUpSaved} />
          ) : status === "PENDING" ? null : (
            <MonitorHistory referralId={task.id} />
          )}
          {mine && status !== "PENDING" ? (
            <CarePlanPanel key={`plan-${task.id}`} basePath="/api/student-development" referralId={task.id}
              studentName={task.studentName} readOnly={status === "CLOSED"} />
          ) : null}

          {task.staffNote ? (
            <div className="rounded-xl border border-slate-200 px-4 py-3">
              <p className="text-xs font-semibold text-slate-600">บันทึกประสาน</p>
              <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{task.staffNote}</p>
            </div>
          ) : null}
          {task.closedReason ? (
            <div className="rounded-xl border border-slate-200 px-4 py-3">
              <p className="text-xs font-semibold text-slate-600">เหตุผลปิดเคส</p>
              <p className="mt-1 text-sm text-slate-700">{task.closedReason}</p>
            </div>
          ) : null}
        </div>

        {status === "CLOSED" ? null : (
          <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
            {ownedByOther ? (
              <button type="button" disabled={busy} onClick={() => setAction("claim")} className={UI_DIALOG_PRIMARY}>รับช่วงเคสนี้</button>
            ) : (
              <button type="button" disabled={busy} onClick={() => setAction("close")} className={UI_DIALOG_CANCEL}>
                {status === "PENDING" ? "ปิดโดยไม่รับเคส" : "ปิดเคส"}
              </button>
            )}
            {status === "PENDING" && !heldByOther ? (
              <button type="button" disabled={busy} onClick={() => void onUpdateStatus(task.id, "ACCEPTED")} className={UI_DIALOG_PRIMARY}>
                <ConfirmSubmitLabel busy={busy}>รับเคส</ConfirmSubmitLabel>
              </button>
            ) : null}
          </div>
        )}
      </AppDialogShell>

      {action === "meeting" ? (
        <MeetingDialog studentId={task.studentUserId} studentName={task.studentName} meeting={meeting}
          onClose={() => setAction(null)} onChanged={() => void reload()} />
      ) : null}
      {action === "close" ? (
        <CloseCaseDialog
          onCancel={() => setAction(null)}
          onConfirm={async (extras) => {
            setAction(null);
            if (await onUpdateStatus(task.id, "CLOSED", extras)) onClose();
          }}
        />
      ) : null}
      <PromptDialog
        open={action === "claim"}
        optional
        title="รับช่วงเคส"
        description={`รับช่วงจาก ${task.acceptedByName || "เพื่อนร่วมทีม"} — คุณจะเป็นผู้รับเคสและปิดเคสได้ เรื่องอื่นของนักศึกษาคนนี้ที่คนเดิมดูแลจะย้ายมาด้วย`}
        placeholder="บันทึกสั้น ๆ ตอนรับช่วง (ไม่บังคับ)"
        confirmLabel="ยืนยันรับช่วง"
        cancelLabel="ยกเลิก"
        onCancel={() => setAction(null)}
        onConfirm={(value) => {
          setAction(null);
          void onClaim(task.id, value || undefined);
        }}
      />
    </>
  );
}
