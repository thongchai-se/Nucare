"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import { RoleToast } from "@/components/role-toast";
import { AnimatedDownloadButton } from "@/components/ui/animated-download-button";
import { usePrintDocument } from "@/hooks/use-print-document";
import { downloadReportCsv, downloadReportExcel, type ReportDocument } from "@/lib/report-export";
import { UI_BUTTON_SECONDARY } from "@/lib/ui-classes";

/** ปุ่มดาวน์โหลด Excel, CSV และพิมพ์ของรายงานหนึ่งฉบับ หน้าพิมพ์เลือกบันทึกเป็น PDF ได้ */
export function ReportExportActions({ report }: { report: ReportDocument }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { printing, print } = usePrintDocument(report.filename);

  const run = async (download: () => void | Promise<void>) => {
    setBusy(true);
    setFailed(false);
    try {
      await download();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      <AnimatedDownloadButton label="Excel" busyLabel="รอสักครู่" busy={busy} onClick={() => void run(() => downloadReportExcel(report))} />
      <AnimatedDownloadButton label="CSV" busyLabel="รอสักครู่" busy={busy} onClick={() => void run(() => downloadReportCsv(report))} />
      <button type="button" onClick={print} className={`${UI_BUTTON_SECONDARY} min-h-11 whitespace-nowrap !px-4`}>
        <Printer className="size-4 shrink-0" aria-hidden />
        พิมพ์ / PDF
      </button>
      <RoleToast open={failed} tone="error" title="ดาวน์โหลดไฟล์ไม่สำเร็จ" description="ลองใหม่อีกครั้ง" onClose={() => setFailed(false)} />
      {printing ? createPortal(<PrintableReport report={report} />, document.body) : null}
    </div>
  );
}

function PrintableReport({ report }: { report: ReportDocument }) {
  return (
    <div className="print-report text-black">
      <h1 className="font-display text-xl font-semibold">{report.title}</h1>
      {report.notes.map((note) => <p key={note} className="mt-1 text-xs">{note}</p>)}
      {report.tables.map((table) => (
        <section key={table.title} className="mt-5">
          <h2 className="mb-1.5 text-sm font-semibold">{table.title}</h2>
          <table className={`border-collapse text-[10px] leading-snug ${table.columns.length > 3 ? "w-full" : "w-1/2"}`}>
            <thead>
              <tr>
                {table.columns.map((column, index) => (
                  <th key={column} className={`border border-slate-400 px-1.5 py-1 font-semibold ${index === 0 ? "text-left" : "text-right"}`}>{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <tr key={String(row[0])}>
                  {row.map((cell, index) => (
                    <td key={table.columns[index]} className={`border border-slate-400 px-1.5 py-1 tabular-nums ${index === 0 ? "text-left" : "text-right"}`}>
                      {typeof cell === "number" ? cell.toLocaleString("th-TH") : cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
