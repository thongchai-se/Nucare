"use client";

import { useEffect, useId, useState } from "react";
import { CareStatusBadge, FollowUpDueText } from "@/components/care-status-badge";
import { FollowUpEntry, type FollowUpRecord } from "@/components/follow-up-entry";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import {
  RosterMobileCard, RosterMobileList, RosterPersonCell, RosterRow, RosterSearchInput, RosterTable, RosterTableCard, RosterTd,
  RosterToolbarEnd, RosterWideFallback,
} from "@/components/ui/roster-table";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import type { CareLevel, StudentCareStatus } from "@/lib/care-level";
import { REFERRAL_TARGET_LABEL } from "@/lib/referral-labels";
import { formatThaiDate } from "@/lib/student-dashboard";
import { ACTIVE_CARE_STATUSES, firstColorWithCases } from "@/lib/case-stages";
import { UI_ACTION_SECONDARY_COMPACT, UI_BUTTON_SECONDARY } from "@/lib/ui-classes";
import { CareStatusFilter } from "./care-status-filter";

export const MONITOR_PATH = "/api/student-development/care-monitor";
export type MonitorScope = "all" | "mine";

type MonitoredCase = {
  id: string;
  target: "COUNSELING_CENTER" | "STUDENT_DEVELOPMENT";
  care: StudentCareStatus;
  careLevel: CareLevel | null;
  followUpDays: number | null;
  followUpDueAt: string | null;
  acceptedByUserId: string | null;
  carerName: string | null;
  closedAt: string | null;
  /** ส่งโรงพยาบาลแล้ว ผู้เชี่ยวชาญยังติดตามรายสัปดาห์ */
  hospitalCare: boolean;
  student: { id: string; name: string; studentCode: string | null };
};
type MonitorRow = MonitoredCase & { latest: FollowUpRecord | null };
type MonitorList = { counts: Record<StudentCareStatus, number>; total: number; page: number; pageSize: number; cases: MonitorRow[] };
type MonitorDetail = {
  case: MonitoredCase;
  followUps: FollowUpRecord[];
  sessions: { id: string; date: string; carerName: string }[];
};

/** วันนัดติดตามของเคสที่เปิดอยู่ หรือวันที่ปิดเคส */
function CaseDate({ item }: { item: MonitoredCase }) {
  if (item.closedAt) return <span className="text-xs text-slate-600">ปิดเมื่อ {formatThaiDate(item.closedAt)}</span>;
  return (
    <>
      {item.hospitalCare ? <span className="block text-xs font-semibold text-slate-900">ติดตามหลังส่งโรงพยาบาล</span> : null}
      <FollowUpDueText dueAt={item.followUpDueAt} />
    </>
  );
}

function Carer({ item }: { item: MonitoredCase }) {
  const nameOrYou = useNameOrYou();
  return (
    <>
      <span className="block text-slate-900 [overflow-wrap:anywhere]">{nameOrYou(item.carerName) ?? "ยังไม่มีผู้รับเคส"}</span>
      <span className="block text-xs text-slate-600">{REFERRAL_TARGET_LABEL[item.target]}</span>
    </>
  );
}

/** ข้อความสั้นในตาราง อ่านเต็มได้ในประวัติ */
function LatestText({ children }: { children: string | null | undefined }) {
  return children
    ? <p className="line-clamp-3 text-slate-900 [overflow-wrap:anywhere]">{children}</p>
    : <span className="text-slate-600">ยังไม่มีบันทึก</span>;
}

/** ครั้งที่ติดต่อไม่ได้และครั้งที่พบผู้เชี่ยวชาญไม่มีอาการแยกไว้ จึงบอกประเภทของครั้งนั้นแทน */
const symptomsOf = (latest: FollowUpRecord | null) => latest?.symptoms ?? latest?.contactType;

const issueOf = (latest: FollowUpRecord | null) => latest?.issue ?? (latest ? "–" : null);

/** ประวัติการติดตามของเคสเดียว เฉพาะช่องที่แบ่งให้งานพัฒนานักศึกษา */
export function MonitorHistory({ referralId }: { referralId: string }) {
  const nameOrYou = useNameOrYou();
  const [detail, setDetail] = useState<MonitorDetail | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    setError("");
    api.get<MonitorDetail>(`${MONITOR_PATH}/${encodeURIComponent(referralId)}`, { signal: request.signal })
      .then(({ data }) => { if (!request.signal.aborted) setDetail(data); })
      .catch((cause) => { if (!request.signal.aborted) setError(getApiErrorMessage(cause, "โหลดประวัติการติดตามไม่สำเร็จ")); });
    return () => request.abort();
  }, [attempt, referralId]);

  if (error) {
    return (
      <div>
        <InlineAlert>{error}</InlineAlert>
        <button type="button" onClick={() => setAttempt((value) => value + 1)} className={`${UI_ACTION_SECONDARY_COMPACT} mt-2`}>ลองใหม่</button>
      </div>
    );
  }
  if (!detail) return <InlineLoader rows={3} label="กำลังโหลดประวัติการติดตาม" />;
  return (
    <>
      <section>
        <h3 className="text-sm font-bold text-slate-900">การติดตาม</h3>
        {detail.followUps.length ? (
          <ul className="mt-1 divide-y divide-slate-100">
            {detail.followUps.map((entry) => <FollowUpEntry key={entry.id} entry={entry} />)}
          </ul>
        ) : <p className="mt-1 text-sm text-slate-600">ยังไม่มีบันทึก</p>}
      </section>
      {detail.sessions.length ? (
        <section>
          <h3 className="text-sm font-bold text-slate-900">บันทึกการดูแลของผู้เชี่ยวชาญ</h3>
          <p className="mt-1 text-xs text-slate-600">เนื้อหาเห็นเฉพาะผู้เชี่ยวชาญเจ้าของเคส</p>
          <ul className="mt-2 space-y-1 text-sm text-slate-900">
            {detail.sessions.map(({ id, date, carerName }) => <li key={id}>{formatThaiDate(date)} โดย {nameOrYou(carerName)}</li>)}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/** เคสของทีมอื่น เปิดอ่านได้อย่างเดียว */
function MonitorDetailDialog({ item, onClose }: { item: MonitoredCase; onClose: () => void }) {
  const id = useId();
  return (
    <AppDialogShell labelledBy={`${id}-title`} onEscape={onClose} panelClassName="max-w-2xl">
      <AppDialogHeader titleId={`${id}-title`} title={item.student.name} subtitle={item.student.studentCode ?? undefined} onClose={onClose} />
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2 text-sm">
          <dt className="text-slate-600">สีการติดตาม</dt>
          <dd className="flex flex-wrap items-center gap-2"><CareStatusBadge status={item.care} /><CaseDate item={item} /></dd>
          <dt className="self-start text-slate-600">ผู้ติดตามดูแล</dt>
          <dd><Carer item={item} /></dd>
        </dl>
        <MonitorHistory referralId={item.id} />
      </div>
    </AppDialogShell>
  );
}

/** รายการเคสของทุกทีม ขั้นกำลังติดตามเริ่มที่สีแดงหรือสีแรกที่มีเคส แสดงอาการ ประเด็น ผู้ดูแล และผลลัพธ์ล่าสุดในแถวเดียว */
export function CareMonitorView({ closed, scope, onScopeChange, revision, onOpenCase }: {
  closed: boolean;
  scope: MonitorScope;
  onScopeChange: (scope: MonitorScope) => void;
  revision: number;
  /** คืน true เมื่อหน้าหลักเปิดหน้าต่างเคสให้แล้ว */
  onOpenCase: (caseId: string) => boolean;
}) {
  const nameOrYou = useNameOrYou();
  const [care, setCare] = useState<StudentCareStatus>(closed ? "BLUE" : "RED");
  const [picked, setPicked] = useState(closed);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<MonitorList | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(true);
  const [reloads, setReloads] = useState(0);
  const [opened, setOpened] = useState<MonitorRow | null>(null);

  useEffect(() => {
    const request = new AbortController();
    setPending(true);
    setError("");
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await api.get<MonitorList>(MONITOR_PATH, { params: { care, scope, search: search.trim(), page }, signal: request.signal });
        if (request.signal.aborted) return;
        setList(data);
        if (!picked) setCare(firstColorWithCases(data.counts));
      } catch (cause) {
        if (!request.signal.aborted) setError(getApiErrorMessage(cause, "โหลดรายการติดตามไม่สำเร็จ"));
      } finally {
        if (!request.signal.aborted) setPending(false);
      }
    }, 200);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [care, page, picked, reloads, revision, scope, search]);

  const emptyMessage = pending ? "กำลังค้นหา" : search.trim() ? "ไม่พบเคสที่ตรงกับคำค้น" : closed ? "ยังไม่มีเคสที่ปิด" : "ไม่มีเคสในสีนี้";
  const actions = (item: MonitorRow) => (
    <button
      type="button" aria-label={`เปิดเคส ${item.student.name}`} onClick={() => { if (!onOpenCase(item.id)) setOpened(item); }}
      className={`${UI_ACTION_SECONDARY_COMPACT} w-full justify-center sm:w-auto`}
    >
      เปิดเคส
    </button>
  );

  return (
    <div className="space-y-4">
      {closed ? null : (
        <CareStatusFilter
          statuses={ACTIVE_CARE_STATUSES}
          selected={care}
          counts={list?.counts}
          onSelect={(status) => {
            setCare(status);
            setPicked(true);
            setPage(1);
          }}
        />
      )}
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
            <div role="group" aria-label="ขอบเขตเคส" className="inline-flex rounded-full bg-slate-100 p-1">
              {([["all", "ทุกทีม"], ["mine", "ของฉัน"]] as const).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={scope === value} onClick={() => { onScopeChange(value); setPage(1); }}
                  className={`min-h-9 rounded-full px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40 ${
                    scope === value ? "bg-[#0057A8] text-white" : "text-slate-700"
                  }`}>
                  {label}
                </button>
              ))}
            </div>
            <button type="button" className={UI_BUTTON_SECONDARY} disabled={pending} onClick={() => setReloads((value) => value + 1)}>รีเฟรช</button>
          </RosterToolbarEnd>
        </>
      }>
        <div aria-busy={pending}>
          {pending && list ? <LoadingStatus /> : null}
          {error ? <InlineAlert className="m-4">{error}</InlineAlert> : null}
          {!list && pending ? <InlineLoader variant="table" flush label="กำลังโหลดรายการติดตาม" /> : null}
          {list ? (
            <>
              <RosterTable
                columns={[
                  { key: "student", label: "นักศึกษา", width: "23%" },
                  { key: "symptoms", label: "อาการ", width: "16%" },
                  { key: "issue", label: "ประเด็นติดตาม", width: "16%" },
                  { key: "carer", label: "ผู้ดูแล", width: "12%", wideOnly: true },
                  { key: "outcome", label: "ผลลัพธ์", width: "15%" },
                  { key: "action", label: "จัดการ", align: "right", width: "18%" },
                ]}
                emptyMessage={emptyMessage}
              >
                {list.cases.map((item) => (
                  <RosterRow key={item.id}>
                    <RosterTd>
                      <RosterPersonCell name={item.student.name} meta={item.student.studentCode ?? "–"} />
                      <div className="mt-1"><CaseDate item={item} /></div>
                      <RosterWideFallback>ผู้ดูแล: {nameOrYou(item.carerName) ?? "ยังไม่มีผู้รับเคส"}</RosterWideFallback>
                    </RosterTd>
                    <RosterTd><LatestText>{symptomsOf(item.latest)}</LatestText></RosterTd>
                    <RosterTd><LatestText>{issueOf(item.latest)}</LatestText></RosterTd>
                    <RosterTd wideOnly><Carer item={item} /></RosterTd>
                    <RosterTd><LatestText>{item.latest?.outcome}</LatestText></RosterTd>
                    <RosterTd align="right">
                      <div className="flex flex-wrap justify-end gap-2 xl:flex-nowrap">{actions(item)}</div>
                    </RosterTd>
                  </RosterRow>
                ))}
              </RosterTable>
              <RosterMobileList emptyMessage={emptyMessage}>
                {list.cases.map((item) => (
                  <RosterMobileCard key={item.id}>
                    <RosterPersonCell name={item.student.name} meta={item.student.studentCode ?? "–"} />
                    <CaseDate item={item} />
                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
                      <dt className="text-slate-600">อาการ</dt>
                      <dd><LatestText>{symptomsOf(item.latest)}</LatestText></dd>
                      <dt className="text-slate-600">ประเด็น</dt>
                      <dd><LatestText>{issueOf(item.latest)}</LatestText></dd>
                      <dt className="text-slate-600">ผู้ดูแล</dt>
                      <dd><Carer item={item} /></dd>
                      <dt className="text-slate-600">ผลลัพธ์</dt>
                      <dd><LatestText>{item.latest?.outcome}</LatestText></dd>
                    </dl>
                    <div className="flex flex-col gap-2 sm:flex-row">{actions(item)}</div>
                  </RosterMobileCard>
                ))}
              </RosterMobileList>
              <ListPaginationFooter
                total={list.total}
                rangeStart={(list.page - 1) * list.pageSize + 1}
                rangeEnd={(list.page - 1) * list.pageSize + list.cases.length}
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
      {opened ? <MonitorDetailDialog item={opened} onClose={() => setOpened(null)} /> : null}
    </div>
  );
}
