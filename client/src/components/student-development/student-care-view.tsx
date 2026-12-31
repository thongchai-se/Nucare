"use client";

import { Send } from "lucide-react";
import { isAxiosError } from "axios";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { CareStatusBadge, FollowUpDueText } from "@/components/care-status-badge";
import { CaseIntakeDialog } from "@/components/case-intake-dialog";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import {
  RosterMobileCard, RosterMobileList, RosterPersonCell, RosterRow, RosterSearchInput, RosterSelectFilter,
  RosterTable, RosterTableCard, RosterTd, RosterToolbarEnd, RosterWideFallback,
} from "@/components/ui/roster-table";
import { getApiErrorMessage } from "@/lib/api-error";
import { SHORT_TOAST_DURATION_MS } from "@/lib/expandable-toast";
import api from "@/lib/axios";
import { CARE_STATUS, careStatusHint, type StudentCareStatus } from "@/lib/care-level";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { formatThaiDate } from "@/lib/student-dashboard";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_BUTTON_SECONDARY, UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY, UI_PAGE_DESCRIPTION, UI_PAGE_TITLE, UI_STATUS_ACTIVE, UI_STATUS_DANGER, UI_STATUS_DONE, UI_STATUS_NEUTRAL, UI_STATUS_PENDING } from "@/lib/ui-classes";
import { RISK_GROUPS, type RiskGroup } from "./types";

const CARE_PATH = "/api/student-development/care-students";
const MESSAGE_LIMIT = 500;
const reminderMessage = z.string().trim().min(1).max(MESSAGE_LIMIT);
const screeningStatus = {
  high: { text: "เสี่ยงสูง", style: UI_STATUS_DANGER },
  medium: { text: "เสี่ยงปานกลาง", style: UI_STATUS_PENDING },
  normal: { text: "ปกติ", style: UI_STATUS_DONE },
};
const reminderStatus = {
  OPEN: { text: "รออาจารย์รับเรื่อง", style: UI_STATUS_PENDING },
  ACKNOWLEDGED: { text: "อาจารย์รับเรื่องแล้ว", style: UI_STATUS_ACTIVE },
  CLOSED: { text: "ติดตามเสร็จแล้ว", style: UI_STATUS_DONE },
};

const riskFilterLabel: Record<RiskGroup, string> = {
  high: "เสี่ยงสูง",
  medium: "เสี่ยงปานกลาง",
  normal: "ปกติ",
  none: "ยังไม่มีผล",
};

/** เรียงจากที่ต้องติดตามถี่ที่สุด */
const careFilters: StudentCareStatus[] = ["RED", "ORANGE", "YELLOW", "GREEN", "BLUE", "UNSET"];

type CareStudent = {
  id: string;
  name: string;
  studentCode: string | null;
  advisor: { id: string; name: string } | null;
  screening: { level: keyof typeof screeningStatus; date: string | null } | null;
  care: { status: StudentCareStatus; dueAt: string | null } | null;
  /** resolutionNote คือผลที่อาจารย์บันทึกตอนปิดเรื่อง */
  reminder: { status: keyof typeof reminderStatus; createdAt: string; resolutionNote: string | null } | null;
};
type CareRoster = { careCounts: Record<StudentCareStatus, number>; students: CareStudent[]; total: number; page: number; pageSize: number };
type CareRecipient = CareStudent & { advisor: NonNullable<CareStudent["advisor"]> };

function CareStatus({ status, date }: { status: { text: string; style: string }; date?: string | null }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:block">
      <span className={`${STATUS_BADGE_COMPACT} ${status.style}`}>{status.text}</span>
      {date ? <p className="text-xs text-slate-600 sm:mt-1">{formatThaiDate(date)}</p> : null}
    </div>
  );
}

/** สถานะของเรื่องที่ขอให้อาจารย์ติดตาม พร้อมผลที่อาจารย์ตอบกลับ */
function AdvisorFollowUp({ reminder }: { reminder: NonNullable<CareStudent["reminder"]> }) {
  return (
    <>
      <CareStatus status={reminderStatus[reminder.status]} date={reminder.createdAt} />
      {reminder.resolutionNote ? (
        <details className="mt-1 text-sm text-slate-800">
          <summary className="min-h-8 cursor-pointer py-1.5 font-semibold text-[#0057A8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40">
            อ่านผลติดตาม
          </summary>
          <p className="whitespace-pre-line pb-1 [overflow-wrap:anywhere]">{reminder.resolutionNote}</p>
        </details>
      ) : null}
    </>
  );
}

/** สีรวมของทุกเคส คนที่ไม่มีเคสไม่มีสี เพราะยังไม่มีใครประเมินให้ */
function CareLevelCell({ care }: { care: CareStudent["care"] }) {
  if (!care) return <span className="text-sm text-slate-600">ไม่มีเคส</span>;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <CareStatusBadge status={care.status} />
      <FollowUpDueText dueAt={care.dueAt} />
    </div>
  );
}

function CareReminderButton({ student, onOpen }: { student: CareStudent; onOpen: (student: CareRecipient) => void }) {
  const { advisor, reminder } = student;
  if (!advisor || (reminder && reminder.status !== "CLOSED")) return null;
  return (
    <button
      type="button"
      aria-label={`แจ้งอาจารย์ให้ติดตาม ${student.name}`}
      className={`${UI_ACTION_PRIMARY_COMPACT} min-h-11 w-full whitespace-nowrap sm:w-auto`}
      onClick={() => onOpen({ ...student, advisor })}
    >
      <Send className="size-3.5" aria-hidden />
      แจ้งอาจารย์
    </button>
  );
}

function CareReminderDialog({
  student, onClose, onSent, onConflict,
}: { student: CareRecipient; onClose: () => void; onSent: () => void; onConflict: () => void }) {
  const titleId = useId();
  const messageId = useId();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const submitting = useRef(false);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const parsed = reminderMessage.safeParse(message);
    if (!parsed.success) {
      setError("กรุณาเขียนข้อความถึงอาจารย์ที่ปรึกษา");
      return;
    }

    submitting.current = true;
    setSending(true);
    setError("");
    try {
      await api.post(`${CARE_PATH}/${encodeURIComponent(student.id)}/advisor-reminder`, {
        advisorId: student.advisor.id,
        message: parsed.data,
      });
      onSent();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "ส่งแจ้งเตือนไม่สำเร็จ กรุณาลองใหม่"));
      if (isAxiosError(requestError) && requestError.response?.status === 409) onConflict();
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }

  return (
    <AppDialogShell labelledBy={titleId} onEscape={sending ? undefined : onClose}>
      <AppDialogHeader titleId={titleId} title="แจ้งอาจารย์ที่ปรึกษา" busy={sending} onClose={onClose} />
      <form onSubmit={send} className="min-h-0 overflow-y-auto" noValidate>
        <div className="space-y-4 px-5 py-5 sm:px-6">
          <dl className="space-y-2 rounded-xl bg-slate-50 px-4 py-3 text-sm [overflow-wrap:anywhere]">
            <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2">
              <dt className="text-slate-600">นักศึกษา</dt>
              <dd className="font-semibold text-slate-900">{student.name}</dd>
            </div>
            <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2">
              <dt className="text-slate-600">ส่งถึง</dt>
              <dd className="font-semibold text-slate-900">{student.advisor.name}</dd>
            </div>
          </dl>
          <div>
            <label htmlFor={messageId} className="text-sm font-semibold text-slate-900">เรื่องที่อยากให้อาจารย์ช่วยติดตาม</label>
            <textarea
              id={messageId}
              rows={4}
              maxLength={MESSAGE_LIMIT}
              value={message}
              readOnly={sending}
              required
              aria-describedby={`${messageId}-hint`}
              onChange={(event) => setMessage(event.target.value)}
              className="mt-2 block w-full resize-y rounded-xl border border-slate-300 px-3 py-2 text-base outline-none focus-visible:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-200"
            />
            <p id={`${messageId}-hint`} className="mt-1.5 text-xs text-slate-600">
              ระบุเฉพาะข้อมูลที่จำเป็นต่อการติดตาม · ไม่เกิน {MESSAGE_LIMIT} ตัวอักษร
            </p>
          </div>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <div className="flex flex-wrap justify-center gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4" aria-busy={sending}>
          <button type="button" className={UI_DIALOG_CANCEL} disabled={sending} onClick={onClose}>ยกเลิก</button>
          <button type="submit" className={UI_DIALOG_PRIMARY} disabled={sending}>
            <Send className="size-4" aria-hidden />
            {sending ? "กำลังส่ง…" : "ส่งแจ้งเตือน"}
          </button>
        </div>
      </form>
    </AppDialogShell>
  );
}

/** เปิดเคสได้ทุกคน แม้ยังไม่มีผลคัดกรองหรืออาจารย์ที่ปรึกษา */
function OpenCaseButton({ student, onOpen }: { student: CareStudent; onOpen: (student: CareStudent) => void }) {
  return (
    <button
      type="button"
      aria-label={`เปิดเคสให้ ${student.name}`}
      className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11 w-full whitespace-nowrap sm:w-auto`}
      onClick={() => onOpen(student)}
    >
      เปิดเคส
    </button>
  );
}

/** กลุ่มความเสี่ยงอยู่ใน URL เพื่อให้กดมาจากหน้าสรุปและย้อนกลับได้ */
export function StudentCareView({ risk, initialSearch = "", onRiskChange }: {
  risk: RiskGroup | null;
  initialSearch?: string;
  onRiskChange: (risk: RiskGroup | null) => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [search, setSearch] = useState(initialSearch.slice(0, 100));
  const [careFilter, setCareFilter] = useState<StudentCareStatus | null>(null);
  const [page, setPage] = useState(1);
  const [roster, setRoster] = useState<CareRoster | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(true);
  const [revision, setRevision] = useState(0);
  const [recipient, setRecipient] = useState<CareRecipient | null>(null);
  const [intake, setIntake] = useState<CareStudent | null>(null);
  const { pushToast } = useDashboardToast();

  useEffect(() => {
    const request = new AbortController();
    setPending(true);
    setError("");
    const timer = window.setTimeout(async () => {
      try {
        const response = await api.get<CareRoster>(CARE_PATH, {
          params: { search: search.trim(), page, care: careFilter ?? undefined, risk: risk ?? undefined },
          signal: request.signal,
        });
        if (!request.signal.aborted) setRoster(response.data);
      } catch (requestError) {
        if (!request.signal.aborted) setError(getApiErrorMessage(requestError, "โหลดรายชื่อนักศึกษาไม่สำเร็จ"));
      } finally {
        if (!request.signal.aborted) setPending(false);
      }
    }, 200);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [careFilter, page, revision, risk, search]);

  const refresh = () => setRevision((current) => current + 1);
  const onSent = () => {
    setRecipient(null);
    headingRef.current?.focus({ preventScroll: true });
    pushToast({ title: "ส่งแจ้งเตือนถึงอาจารย์ที่ปรึกษาแล้ว", tone: "success", durationMs: SHORT_TOAST_DURATION_MS });
    refresh();
  };
  const emptyMessage = careFilter || risk ? "ไม่พบนักศึกษาที่ตรงกับตัวกรอง" : "ไม่พบนักศึกษาที่ตรงกับคำค้น";
  const noScreening = { text: "ยังไม่มีผล", style: UI_STATUS_NEUTRAL };
  const noReminder = { text: "ยังไม่เคยแจ้ง", style: UI_STATUS_NEUTRAL };

  return (
    <div className="space-y-5">
      <div>
        <h1 ref={headingRef} tabIndex={-1} className={UI_PAGE_TITLE}>รายชื่อนักศึกษา</h1>
        <p className={UI_PAGE_DESCRIPTION}>ดูผลคัดกรองล่าสุด ขอให้อาจารย์ที่ปรึกษาช่วยติดตาม และตรวจสถานะการรับเรื่อง</p>
      </div>
      <div className="space-y-2">
        <p className="text-sm text-slate-700">
          <span className="font-semibold text-slate-900">สีการติดตาม</span> คือรอบที่ผู้ดูแลเคสตั้งไว้ ไม่ใช่ผลคัดกรอง
        </p>
        <div role="group" aria-label="กรองตามสีการติดตาม" className="flex flex-wrap gap-2">
          {careFilters.map((status) => {
            const selected = careFilter === status;
            const hint = careStatusHint(status);
            return (
              <button
                key={status}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setCareFilter(selected ? null : status);
                  setPage(1);
                }}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40 ${
                  selected ? "border-[#0057A8] bg-blue-50 text-[#0057A8]" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                }`}
              >
                <span className={`size-3 rounded-full ${CARE_STATUS[status].dot}`} aria-hidden />
                {CARE_STATUS[status].label}
                {hint ? <span className="text-xs font-normal text-slate-600">{hint}</span> : null}
                <span className="tabular-nums">{roster?.careCounts[status] ?? 0}</span>
              </button>
            );
          })}
        </div>
      </div>
      <RosterTableCard toolbar={
        <>
          <RosterSearchInput
            value={search}
            onChange={(value) => {
              setSearch(value.slice(0, 100));
              setPage(1);
            }}
            aria-label="ค้นหาชื่อหรือรหัสนักศึกษา"
            placeholder="ค้นหาชื่อหรือรหัสนักศึกษา"
          />
          <RosterToolbarEnd>
            <RosterSelectFilter
              value={risk ?? "ALL"}
              aria-label="กรองตามผลคัดกรอง"
              onChange={(value) => {
                setPage(1);
                onRiskChange(RISK_GROUPS.find((group) => group === value) ?? null);
              }}
            >
              <option value="ALL">ผลคัดกรองทั้งหมด</option>
              {RISK_GROUPS.map((group) => <option key={group} value={group}>{riskFilterLabel[group]}</option>)}
            </RosterSelectFilter>
            <button type="button" className={UI_BUTTON_SECONDARY} disabled={pending} onClick={refresh}>
              รีเฟรชสถานะ
            </button>
          </RosterToolbarEnd>
        </>
      }>
        <div aria-busy={pending}>
          {pending && roster ? <LoadingStatus /> : null}
          {error ? <InlineAlert className="m-4">{error}</InlineAlert> : null}
          {!roster && pending ? <InlineLoader variant="table" label="กำลังโหลดรายชื่อนักศึกษา" /> : null}
          {roster ? (
            <>
              <RosterTable
                  columns={[
                  { key: "student", label: "นักศึกษา", width: "24%" },
                  { key: "advisor", label: "อาจารย์ที่ปรึกษา", width: "18%", wideOnly: true },
                  { key: "screening", label: "ผลคัดกรองล่าสุด", width: "16%" },
                  { key: "care", label: "สีการติดตาม", width: "14%" },
                  { key: "action", label: "จัดการ", align: "right", width: "28%" },
                ]}
                emptyMessage={pending ? "กำลังค้นหารายชื่อนักศึกษา" : emptyMessage}
              >
                {roster.students.map((student) => (
                  <RosterRow key={student.id}>
                    <RosterTd>
                      <RosterPersonCell name={student.name} meta={student.studentCode ?? "–"} />
                      <RosterWideFallback>
                        ที่ปรึกษา: {student.advisor?.name ?? "ยังไม่มี"}
                        {student.reminder ? <div className="mt-1.5"><AdvisorFollowUp reminder={student.reminder} /></div> : null}
                      </RosterWideFallback>
                    </RosterTd>
                    <RosterTd wideOnly className="[overflow-wrap:anywhere]">
                      {student.advisor?.name ?? "ยังไม่มีอาจารย์ที่ปรึกษา"}
                      {student.reminder ? <div className="mt-1.5"><AdvisorFollowUp reminder={student.reminder} /></div> : null}
                    </RosterTd>
                    <RosterTd>
                      <CareStatus status={student.screening ? screeningStatus[student.screening.level] : noScreening} date={student.screening?.date} />
                    </RosterTd>
                    <RosterTd><CareLevelCell care={student.care} /></RosterTd>
                    <RosterTd align="right">
                      <div className="flex flex-nowrap justify-end gap-2">
                        <OpenCaseButton student={student} onOpen={setIntake} />
                        <CareReminderButton student={student} onOpen={setRecipient} />
                      </div>
                    </RosterTd>
                  </RosterRow>
                ))}
              </RosterTable>
              <RosterMobileList emptyMessage={pending ? "กำลังค้นหารายชื่อนักศึกษา" : emptyMessage}>
                {roster.students.map((student) => (
                  <RosterMobileCard key={student.id}>
                    <RosterPersonCell name={student.name} meta={student.studentCode ?? "–"} />
                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-sm [overflow-wrap:anywhere]">
                      <dt className="text-slate-600">ที่ปรึกษา</dt>
                      <dd>{student.advisor?.name ?? "ยังไม่มีอาจารย์ที่ปรึกษา"}</dd>
                      <dt className="text-slate-600">คัดกรองล่าสุด</dt>
                      <dd><CareStatus status={student.screening ? screeningStatus[student.screening.level] : noScreening} date={student.screening?.date} /></dd>
                      <dt className="text-slate-600">สีการติดตาม</dt>
                      <dd><CareLevelCell care={student.care} /></dd>
                      <dt className="text-slate-600">แจ้งอาจารย์</dt>
                      <dd>{student.reminder ? <AdvisorFollowUp reminder={student.reminder} /> : <CareStatus status={noReminder} />}</dd>
                    </dl>
                    <CareReminderButton student={student} onOpen={setRecipient} />
                    <OpenCaseButton student={student} onOpen={setIntake} />
                  </RosterMobileCard>
                ))}
              </RosterMobileList>
              <ListPaginationFooter
                total={roster.total}
                rangeStart={(roster.page - 1) * roster.pageSize + 1}
                rangeEnd={(roster.page - 1) * roster.pageSize + roster.students.length}
                currentPage={roster.page}
                totalPages={Math.ceil(roster.total / roster.pageSize)}
                onPageChange={setPage}
                canGoPrev={roster.page > 1}
                canGoNext={roster.page * roster.pageSize < roster.total}
                pending={pending}
                onPrev={() => setPage(roster.page - 1)}
                onNext={() => setPage(roster.page + 1)}
              />
            </>
          ) : null}
        </div>
      </RosterTableCard>
      {intake ? (
        <CaseIntakeDialog
          source={{ kind: "staff", studentId: intake.id }}
          studentName={intake.name}
          onClose={() => setIntake(null)}
          onCreated={({ destination }) => {
            setIntake(null);
            headingRef.current?.focus({ preventScroll: true });
            pushToast({
              title: destination === "SELF" ? "เปิดเคสแล้ว ดูต่อได้ที่เมนูเคสส่งต่อ" : "ส่งเคสให้ทีมสุขภาพจิตแล้ว",
              tone: "success",
              durationMs: SHORT_TOAST_DURATION_MS,
            });
          }}
        />
      ) : null}
      {recipient ? (
        <CareReminderDialog
          student={recipient}
          onClose={() => setRecipient(null)}
          onSent={onSent}
          onConflict={refresh}
        />
      ) : null}
    </div>
  );
}
