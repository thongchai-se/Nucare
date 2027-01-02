"use client";

import { formatThaiDate } from "@/lib/student-dashboard";
import { useEffect, useState } from "react";
import { AdminPage, AdminViewChips } from "@/components/admin/admin-page";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader } from "@/components/ui/page-loader";
import { RosterMobileCard, RosterMobileList, RosterRow, RosterSearchInput, RosterTable, RosterTableCard, RosterTd } from "@/components/ui/roster-table";
import { getApiErrorMessage } from "@/lib/api-error";
import { formatAuditIpAddress } from "@/lib/audit-display";
import api from "@/lib/axios";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { UI_BUTTON_SECONDARY, UI_STATUS_ACTIVE, UI_STATUS_DONE, UI_STATUS_NEUTRAL } from "@/lib/ui-classes";

type ConsentKind = "health" | "cookie";
type ConsentLog = {
  id: string;
  version: string;
  createdAt: string;
  owner: { name: string; code: string | null } | null;
  granted?: boolean;
  analytics?: boolean;
  ipAddress?: string | null;
};
type ConsentPage = { logs: ConsentLog[]; total: number; page: number; pageSize: number };

const when = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short" });
/** ฉบับของข้อความยินยอมตั้งชื่อด้วยวันที่ประกาศ */
const versionLabel = (version: string) => /^\d{4}-\d{2}-\d{2}$/.test(version) ? formatThaiDate(version) : version;

/** ผลความยินยอมหนึ่งครั้ง คุกกี้แบ่งตามว่ายอมให้เก็บสถิติหรือไม่ */
function consentResult(log: ConsentLog, kind: ConsentKind) {
  if (kind === "health") return log.granted ? { label: "ให้ความยินยอม", tone: UI_STATUS_DONE } : { label: "ถอนความยินยอม", tone: UI_STATUS_NEUTRAL };
  return log.analytics ? { label: "ยอมรับทั้งหมด", tone: UI_STATUS_DONE } : { label: "เฉพาะที่จำเป็น", tone: UI_STATUS_ACTIVE };
}

export default function ConsentLogsPage() {
  const [kind, setKind] = useState<ConsentKind>("health");
  return (
    <AdminPage nav="consent-logs" title="ประวัติความยินยอม (Consent Log)" description="บันทึกทุกครั้งที่ผู้ใช้ให้หรือถอนความยินยอม แก้ไขและลบไม่ได้จากหน้านี้">
      <AdminViewChips<ConsentKind> label="ประเภทความยินยอม" value={kind} onChange={setKind}
        options={[{ value: "health", label: "ข้อมูลสุขภาพ" }, { value: "cookie", label: "คุกกี้" }]} />
      <ConsentLogList key={kind} kind={kind} />
    </AdminPage>
  );
}

function ConsentLogList({ kind }: { kind: ConsentKind }) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState({ search: "", page: 1 });
  const [data, setData] = useState<ConsentPage | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const search = input.trim();
      setQuery((current) => current.search === search ? current : { search, page: 1 });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [input]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void api.get<ConsentPage>("/api/admin/consent-logs", { params: { kind, ...query }, signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        setData(response.data);
        setLoading(false);
      })
      .catch((loadError) => {
        if (controller.signal.aborted) return;
        setData(null);
        setError(getApiErrorMessage(loadError, "โหลดประวัติความยินยอมไม่สำเร็จ"));
        setLoading(false);
      });
    return () => controller.abort();
  }, [attempt, kind, query]);

  const empty = query.search ? "ไม่พบรายการที่ตรงกับคำค้น" : "ยังไม่มีบันทึกความยินยอม";
  const ownerName = (log: ConsentLog) => log.owner?.name ?? (kind === "cookie" ? "ผู้เยี่ยมชมที่ไม่ได้เข้าสู่ระบบ" : "ลบบัญชีแล้ว");

  return (
    <RosterTableCard toolbar={
      <RosterSearchInput value={input} onChange={(value) => setInput(value.slice(0, 100))} placeholder="ค้นหาชื่อหรือรหัส" aria-label="ค้นหาประวัติความยินยอม" />
    }>
      {error ? (
        <div className="space-y-3 p-4">
          <InlineAlert>{error}</InlineAlert>
          <button type="button" className={UI_BUTTON_SECONDARY} onClick={() => setAttempt((value) => value + 1)}>ลองใหม่</button>
        </div>
      ) : !data ? <InlineLoader variant="table" flush label="กำลังโหลดประวัติความยินยอม" /> : (
        <div aria-busy={loading} className={`transition-opacity ${loading ? "opacity-60" : ""}`}>
          <RosterMobileList emptyMessage={empty}>
            {data.logs.map((log) => {
              const result = consentResult(log, kind);
              return (
                <RosterMobileCard key={log.id}>
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 font-semibold text-slate-900 [overflow-wrap:anywhere]">{ownerName(log)}</p>
                    <span className={`${STATUS_BADGE_COMPACT} ${result.tone}`}>{result.label}</span>
                  </div>
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm text-slate-700">
                    {log.owner?.code ? <><dt>รหัส</dt><dd className="tabular-nums">{log.owner.code}</dd></> : null}
                    <dt>วันเวลา</dt><dd>{when.format(new Date(log.createdAt))}</dd>
                    <dt>ฉบับ</dt><dd>{versionLabel(log.version)}</dd>
                    {kind === "cookie" ? <><dt>IP</dt><dd>{formatAuditIpAddress(log.ipAddress)}</dd></> : null}
                  </dl>
                </RosterMobileCard>
              );
            })}
          </RosterMobileList>
          <RosterTable scrollLabel="ตารางประวัติความยินยอม" emptyMessage={empty} columns={[
            { key: "when", label: "วันเวลา", width: "21%" },
            { key: "owner", label: "ผู้ใช้" },
            { key: "result", label: "ผล", width: "18%" },
            { key: "version", label: "ฉบับ", width: "18%" },
            ...(kind === "cookie" ? [{ key: "ip", label: "IP", width: "17%" }] : []),
          ]}>
            {data.logs.map((log) => {
              const result = consentResult(log, kind);
              return (
                <RosterRow key={log.id}>
                  <RosterTd className="tabular-nums">{when.format(new Date(log.createdAt))}</RosterTd>
                  <RosterTd>
                    <p className="font-medium text-slate-900 [overflow-wrap:anywhere]">{ownerName(log)}</p>
                    {log.owner?.code ? <p className="mt-0.5 text-xs tabular-nums text-slate-600">{log.owner.code}</p> : null}
                  </RosterTd>
                  <RosterTd><span className={`${STATUS_BADGE_COMPACT} ${result.tone}`}>{result.label}</span></RosterTd>
                  <RosterTd className="whitespace-nowrap tabular-nums">{versionLabel(log.version)}</RosterTd>
                  {kind === "cookie" ? <RosterTd className="[overflow-wrap:anywhere]">{formatAuditIpAddress(log.ipAddress)}</RosterTd> : null}
                </RosterRow>
              );
            })}
          </RosterTable>
          <ListPaginationFooter total={data.total} currentPage={data.page} pending={loading}
            totalPages={Math.ceil(data.total / data.pageSize)} onPageChange={(page) => setQuery({ ...query, page })}
            rangeStart={(data.page - 1) * data.pageSize + 1} rangeEnd={(data.page - 1) * data.pageSize + data.logs.length}
            canGoPrev={data.page > 1} canGoNext={data.page * data.pageSize < data.total}
            onPrev={() => setQuery({ ...query, page: query.page - 1 })} onNext={() => setQuery({ ...query, page: query.page + 1 })} />
        </div>
      )}
    </RosterTableCard>
  );
}
