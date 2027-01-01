"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { FILTER_CHIP_GROUP, FilterSummaryChip } from "@/components/ui/filter-summary-chip";
import { RecordTable, type RecordColumn } from "@/components/ui/record-table";
import { RosterPersonCell, RosterTableCard } from "@/components/ui/roster-table";
import { WorkspaceHeading } from "@/components/ui/workspace-heading";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { SHORT_TOAST_DURATION_MS } from "@/lib/expandable-toast";
import {
  CONSULTATION_SIDES, consultationState, TEACHER_KIND_LABEL, type ConsultationSide, type StaffConsultation,
} from "@/lib/staff-consultation";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { formatThaiDateTime } from "@/lib/student-dashboard";
import {
  UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_BUTTON_PRIMARY,
  UI_STATUS_DONE, UI_STATUS_NEUTRAL, UI_STATUS_PENDING,
} from "@/lib/ui-classes";
import { ConsultationThreadDialog } from "./consultation-thread-dialog";
import { NewConsultationDialog, type SearchStudents } from "./new-consultation-dialog";

type ConsultationList = { total: number; counts: Record<StatusFilter, number>; waiting: number; page: number; pageSize: number; consultations: StaffConsultation[] };
type StatusFilter = "open" | "closed";

const STATUS_TABS: readonly { id: StatusFilter; label: string }[] = [{ id: "open", label: "ยังไม่จบ" }, { id: "closed", label: "จบแล้ว" }];
const stateStyle = { waiting: UI_STATUS_PENDING, sent: UI_STATUS_NEUTRAL, done: UI_STATUS_DONE };
const description: Record<ConsultationSide, string> = {
  TEACHER: "ปรึกษาเรื่องนักศึกษาคนใดก็ได้ แม้ไม่ใช่นักศึกษาในที่ปรึกษา",
  STUDENT_DEVELOPMENT: "ส่งเรื่องนักศึกษาถึงอาจารย์ที่ปรึกษาหรืออาจารย์ผู้สอนได้โดยตรง",
};

function State({ item, side }: { item: StaffConsultation; side: ConsultationSide }) {
  const { label, tone } = consultationState(item, side);
  return (
    <span className="flex flex-wrap gap-1.5">
      <span className={`${STATUS_BADGE_COMPACT} ${stateStyle[tone]}`}>{label}</span>
      {item.isUrgent && item.status !== "CLOSED" ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span> : null}
    </span>
  );
}

/** เรื่องระหว่างอาจารย์กับงานพัฒนานักศึกษา ใช้หน้าเดียวกันทั้งสองฝั่ง เรื่องที่รอเราตอบอยู่บนสุด */
export function StaffConsultationView({ side, searchStudents, onWaitingChange, startComposing = false }: {
  side: ConsultationSide; searchStudents: SearchStudents; onWaitingChange: (waiting: number) => void;
  /** เปิดฟอร์มเริ่มเรื่องใหม่ทันทีที่เข้าหน้า */
  startComposing?: boolean;
}) {
  const nameOrYou = useNameOrYou();
  const { path, title } = CONSULTATION_SIDES[side];
  const [status, setStatus] = useState<StatusFilter>("open");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<ConsultationList | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [opened, setOpened] = useState<StaffConsultation | null>(null);
  const [composing, setComposing] = useState(startComposing);
  const { pushToast } = useDashboardToast();
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    const request = new AbortController();
    setPending(true);
    setError("");
    api.get<ConsultationList>(path, { params: { status, page }, signal: request.signal })
      .then(({ data }) => {
        if (request.signal.aborted) return;
        setList(data);
        onWaitingChange(data.waiting);
      })
      .catch((cause) => { if (!request.signal.aborted) setError(getApiErrorMessage(cause, "โหลดรายการไม่สำเร็จ")); })
      .finally(() => { if (!request.signal.aborted) setPending(false); });
    return () => request.abort();
  }, [onWaitingChange, page, path, revision, status]);

  const notify = (message: string) => {
    pushToast({ title: message, tone: "success", durationMs: SHORT_TOAST_DURATION_MS });
    refresh();
  };
  const withTeacher = side === "STUDENT_DEVELOPMENT";
  const columns: RecordColumn<StaffConsultation>[] = [
    { key: "student", label: "นักศึกษา", width: "24%", render: ({ student }) => <RosterPersonCell name={student.name} meta={student.studentCode ?? "–"} /> },
    ...(withTeacher ? [{ key: "teacher", label: "อาจารย์", width: "20%", render: ({ teacher, teacherKind }: StaffConsultation) => (
      <RosterPersonCell name={nameOrYou(teacher.name) ?? teacher.name} meta={TEACHER_KIND_LABEL[teacherKind]} />
    ) }] : []),
    { key: "message", label: "ข้อความล่าสุด", width: withTeacher ? "26%" : "42%", render: ({ lastMessage, updatedAt }) => (
      <>
        {lastMessage ? <p className="line-clamp-2 text-slate-900">{lastMessage.side === side ? (withTeacher ? "ทีมของคุณ: " : "คุณ: ") : ""}{lastMessage.body}</p> : null}
        <p className="mt-1 text-xs text-slate-600">{formatThaiDateTime(updatedAt)}</p>
      </>
    ) },
    { key: "state", label: "สถานะ", width: withTeacher ? "16%" : "18%", render: (item) => <State item={item} side={side} /> },
  ];
  const emptyMessage = pending ? "กำลังโหลด" : status === "open" ? withTeacher ? "ไม่มีเรื่องที่คุยค้างอยู่" : "ไม่มีเรื่องที่คุยค้างอยู่ ถ้าไม่แน่ใจว่าควรช่วยนักศึกษาอย่างไร กดเริ่มเรื่องใหม่" : "ยังไม่มีเรื่องที่จบแล้ว";
  const openButton = (item: StaffConsultation) => (
    <button
      type="button" onClick={() => setOpened(item)} aria-label={`${item.needsReply ? "อ่านและตอบ" : "อ่าน"}เรื่องของ ${item.student.name}`}
      className={`${item.needsReply ? UI_ACTION_PRIMARY_COMPACT : UI_ACTION_SECONDARY_COMPACT}`}
    >
      {item.needsReply ? "อ่านและตอบ" : "อ่าน"}
    </button>
  );

  return (
    <div className="space-y-6">
      <WorkspaceHeading title={title} description={description[side]} actions={
        <button type="button" onClick={() => setComposing(true)} className={`${UI_BUTTON_PRIMARY} min-h-11 w-full sm:w-auto`}>
          <Plus className="size-4" aria-hidden />
          เริ่มเรื่องใหม่
        </button>
      } />
      <div className={FILTER_CHIP_GROUP} role="tablist" aria-label="สถานะเรื่องที่คุย">
        {STATUS_TABS.map(({ id, label }) => (
          <FilterSummaryChip key={id} label={label} value={list?.counts[id]} selected={status === id} onClick={() => { setStatus(id); setPage(1); }} />
        ))}
      </div>
      <RosterTableCard>
        <div aria-busy={pending}>
          {pending && list ? <LoadingStatus /> : null}
          {error ? (
            <div className="p-4">
              <InlineAlert>{error}</InlineAlert>
              <button type="button" onClick={refresh} className={`${UI_ACTION_SECONDARY_COMPACT} mt-2`}>ลองใหม่</button>
            </div>
          ) : null}
          {!list && pending ? <InlineLoader variant="table" flush label="กำลังโหลดรายการ" /> : null}
          {list ? (
            <>
              <RecordTable label={title} items={list.consultations} rowKey={({ id }) => id} columns={columns} actions={openButton} actionsWidth={withTeacher ? "14%" : "16%"} emptyMessage={emptyMessage} />
              <ListPaginationFooter
                total={list.total}
                rangeStart={(list.page - 1) * list.pageSize + 1}
                rangeEnd={(list.page - 1) * list.pageSize + list.consultations.length}
                currentPage={list.page}
                totalPages={Math.ceil(list.total / list.pageSize)}
                onPageChange={setPage}
                canGoPrev={list.page > 1}
                canGoNext={list.page * list.pageSize < list.total}
                pending={pending}
                onPrev={() => setPage(list.page - 1)}
                onNext={() => setPage(list.page + 1)}
              />
            </>
          ) : null}
        </div>
      </RosterTableCard>
      {composing ? (
        <NewConsultationDialog
          side={side} searchStudents={searchStudents} onClose={() => setComposing(false)}
          onSent={() => {
            setComposing(false);
            setStatus("open");
            setPage(1);
            notify(`ส่งเรื่องถึง${CONSULTATION_SIDES[side].peer}แล้ว`);
          }}
        />
      ) : null}
      {opened ? (
        <ConsultationThreadDialog
          key={opened.id} side={side} item={opened} onClose={() => setOpened(null)}
          onChanged={() => notify("ส่งข้อความแล้ว")}
          onEnded={() => {
            setOpened(null);
            notify("จบเรื่องแล้ว");
          }}
        />
      ) : null}
    </div>
  );
}
