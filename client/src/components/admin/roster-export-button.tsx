"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RoleToast } from "@/components/role-toast";
import { AnimatedDownloadButton } from "@/components/ui/animated-download-button";
import { InlineAlert } from "@/components/ui/inline-alert";
import { rosterFilterParams, type RosterFilters } from "@/hooks/use-admin-roster";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { memberListDocument, type ExportedMember } from "@/lib/member-export";
import { downloadReportCsv, downloadReportExcel } from "@/lib/report-export";

const FORMATS = { excel: { label: "Excel (.xlsx)", download: downloadReportExcel }, csv: { label: "CSV", download: downloadReportCsv } } as const;
type Format = keyof typeof FORMATS;

/** ดาวน์โหลดรายชื่อทุกหน้าตามคำค้นและตัวกรองที่เลือกอยู่ */
export function RosterExportButton({ filters, total, disabled }: { filters: RosterFilters; total: number; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<Format>("excel");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const subject = filters.directory === "students" ? "รายชื่อนักศึกษา" : "รายชื่อบุคลากร";
  const filtered = [...rosterFilterParams(filters).keys()].length > 1;

  const download = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.get<{ users: ExportedMember[] }>(`/api/admin/roster/export?${rosterFilterParams(filters)}`);
      await FORMATS[format].download(memberListDocument(filters.directory, data.users));
      setOpen(false);
      setDone(true);
    } catch (reason) {
      setError(getApiErrorMessage(reason, "ดาวน์โหลดไม่สำเร็จ กรุณาลองอีกครั้ง"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <AnimatedDownloadButton
        label="ดาวน์โหลดรายชื่อ" aria-haspopup="dialog" disabled={disabled || total === 0} className="!min-h-10 !rounded-xl !py-0 h-10 !font-medium"
        onClick={() => { setError(""); setDone(false); setOpen(true); }}
      />
      <ConfirmDialog
        open={open} tone="primary" confirmAction="download" confirmLabel="ดาวน์โหลด" loading={busy}
        title={`ดาวน์โหลด${subject}`}
        description={`${total.toLocaleString("th-TH")} คน${filtered ? " ตามตัวกรองที่เลือก" : ""} ระบบบันทึกผู้ดาวน์โหลดทุกครั้ง`}
        onCancel={() => setOpen(false)} onConfirm={() => void download()}
      >
        <fieldset disabled={busy} className="grid gap-2 sm:grid-cols-2">
          <legend className="sr-only">ชนิดไฟล์</legend>
          {(Object.keys(FORMATS) as Format[]).map((value) => (
            <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50">
              <input type="radio" name="roster-export-format" value={value} checked={format === value} onChange={() => setFormat(value)} className="size-4 shrink-0 accent-[#0057A8]" />
              {FORMATS[value].label}
            </label>
          ))}
        </fieldset>
        {error ? <InlineAlert className="mt-3">{error}</InlineAlert> : null}
      </ConfirmDialog>
      <RoleToast open={done} title="ดาวน์โหลดรายชื่อแล้ว" onClose={() => setDone(false)} />
    </>
  );
}
