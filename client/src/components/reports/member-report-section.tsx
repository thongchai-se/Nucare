"use client";

import { useMemo } from "react";
import { ExecutiveSectionShell } from "@/components/executive/executive-section-shell";
import { ReportTable } from "@/components/reports/report-table";
import { ReportExportActions } from "@/components/ui/report-export-actions";
import { memberReportDocument, type MemberReport } from "@/lib/member-export";

/** จำนวนสมาชิกทั้งหมด สมาชิกใหม่ และนักศึกษาแยกชั้นปีกับหลักสูตร */
export function MemberReportSection({ report }: { report: MemberReport }) {
  const file = useMemo(() => memberReportDocument(report), [report]);
  const figures = [
    { label: "สมาชิกทั้งหมด", value: report.total },
    { label: "บัญชีที่ใช้งาน", value: report.active },
    { label: "สมาชิกใหม่เดือนนี้", value: report.newThisMonth },
    { label: `สมาชิกใหม่ปีการศึกษา ${report.academicYear}`, value: report.newThisYear },
  ];
  return (
    <ExecutiveSectionShell
      title="รายงานสมาชิก"
      subtitle={`นักศึกษา ${report.students.toLocaleString("th-TH")} คน · บุคลากร ${report.staff.toLocaleString("th-TH")} คน`}
      action={<ReportExportActions report={file} />}
    >
      <dl className="mb-6 grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-4">
        {figures.map(({ label, value }) => (
          <div key={label}>
            <dt className="text-xs font-medium text-slate-600">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">{value.toLocaleString("th-TH")}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-6 lg:grid-cols-2">
        {file.tables.slice(1).filter(({ rows }) => rows.length > 0).map((table) => <ReportTable key={table.title} table={table} />)}
      </div>
    </ExecutiveSectionShell>
  );
}
