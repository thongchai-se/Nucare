"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, CircleCheck, ClipboardCheck, GitBranch } from "lucide-react";
import { CareCoverageFigure } from "@/components/care-coverage-figure";
import { ExecutiveSectionShell } from "@/components/executive/executive-section-shell";
import { ExecutiveStatCard } from "@/components/executive/executive-stat-card";
import { ReportTable } from "@/components/reports/report-table";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { ReportExportActions } from "@/components/ui/report-export-actions";
import { RosterSelectFilter } from "@/components/ui/roster-table";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import {
  PERIOD_KIND_LABELS, periodDates, periodReportDocument, studyYearLabel,
  type PeriodKind, type PeriodOptions, type PeriodReport,
} from "@/lib/period-report";
import { REFERRAL_TARGET_LABEL } from "@/lib/referral-labels";

type PeriodReportPanelProps = {
  endpoint: "/api/executive/period-report" | "/api/admin/reports/period";
  /** null = ทุกชั้นปี */
  studyYear: number | null;
};

const KINDS = Object.keys(PERIOD_KIND_LABELS) as PeriodKind[];
const count = (value: number) => value.toLocaleString("th-TH");

/** รายงานรายเดือน ภาคเรียน หรือปีการศึกษา ใช้ร่วมกันระหว่างผู้บริหารกับผู้ดูแลระบบ */
export function PeriodReportPanel({ endpoint, studyYear }: PeriodReportPanelProps) {
  const [kind, setKind] = useState<PeriodKind>("term");
  const [selected, setSelected] = useState("");
  const [program, setProgram] = useState("");
  const [periods, setPeriods] = useState<PeriodOptions>();
  const [revision, setRevision] = useState(0);
  const [report, setReport] = useState<{ key: string; studyYear: number | null; program: string; data: PeriodReport }>();
  const [failure, setFailure] = useState<{ key: string; message: string }>();
  const options = periods?.[kind] ?? [];
  const value = options.some((option) => option.value === selected) ? selected : options[0]?.value ?? "";
  const key = `${kind}:${value}:${studyYear ?? "ALL"}:${program}:${revision}`;

  // วันเริ่มภาคตั้งได้รายปี ตัวเลือกจึงมาจากเซิร์ฟเวอร์
  useEffect(() => {
    if (periods) return;
    const controller = new AbortController();
    api.get<PeriodOptions>(`${endpoint}/options`, { signal: controller.signal })
      .then(({ data }) => setPeriods(data))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setFailure({ key, message: getApiErrorMessage(error, "โหลดช่วงเวลาของรายงานไม่สำเร็จ กรุณาลองอีกครั้ง") });
      });
    return () => controller.abort();
  }, [endpoint, key, periods]);

  useEffect(() => {
    if (!value) return;
    const controller = new AbortController();
    api.get<PeriodReport>(endpoint, { params: { kind, value, studyYear: studyYear ?? undefined, program: program || undefined }, signal: controller.signal })
      .then(({ data }) => setReport({ key, studyYear, program, data }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setFailure({ key, message: getApiErrorMessage(error, "โหลดรายงานไม่สำเร็จ กรุณาลองอีกครั้ง") });
      });
    return () => controller.abort();
  }, [endpoint, key, kind, program, studyYear, value]);

  const error = failure?.key === key ? failure.message : "";
  // ระหว่างเปลี่ยนช่วงยังแสดงชุดเดิม แต่ปิดการดาวน์โหลดไว้ ไฟล์จึงตรงกับช่วงที่เลือกเสมอ
  const current = report?.key === key;
  const shown = error ? undefined : report;
  const file = useMemo(
    () => shown && periodReportDocument(shown.data, [shown.studyYear === null ? "ทุกชั้นปี" : studyYearLabel(shown.studyYear), shown.program].filter(Boolean).join(" · ")),
    [shown],
  );
  const overall = shown?.data.overall;

  return (
    <ExecutiveSectionShell
      title="รายงานตามช่วงเวลา"
      subtitle={shown ? `${shown.data.label} · ${periodDates(shown.data)}` : undefined}
      action={file && current ? <ReportExportActions report={file} /> : undefined}
    >
      <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <RosterSelectFilter value={kind} onChange={(next) => setKind(next as PeriodKind)} aria-label="แบ่งรายงานตาม">
          {KINDS.map((option) => <option key={option} value={option}>{PERIOD_KIND_LABELS[option]}</option>)}
        </RosterSelectFilter>
        {periods ? (
          <RosterSelectFilter value={value} onChange={setSelected} aria-label="ช่วงเวลา" selectClassName="sm:!max-w-none">
            {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </RosterSelectFilter>
        ) : null}
        {program || report?.data.programs?.length ? (
          <RosterSelectFilter value={program} onChange={setProgram} aria-label="หลักสูตร" selectClassName="sm:!max-w-none">
            <option value="">ทุกหลักสูตร</option>
            {(report?.data.programs ?? [program]).map((option) => <option key={option} value={option}>{option}</option>)}
          </RosterSelectFilter>
        ) : null}
      </div>

      {error ? (
        <InlineAlert>
          {error} <button type="button" className="font-semibold underline" onClick={() => setRevision((previous) => previous + 1)}>ลองใหม่</button>
        </InlineAlert>
      ) : null}
      {!error && !current && shown ? <LoadingStatus /> : null}
      {!error && !shown ? <InlineLoader variant="table" label="กำลังโหลดรายงานตามช่วงเวลา" /> : null}

      {shown && overall && file ? (
        <div className="space-y-6" aria-busy={!current || undefined}>
          <CareCoverageFigure coverage={shown.data.careCoverage} />
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <ExecutiveStatCard
              label="ประเมินแล้ว (คน)" value={count(overall.screened)} icon={<ClipboardCheck size={18} />}
              description={`ปกติ ${count(overall.normal)} · ปานกลาง ${count(overall.medium)}`}
            />
            <ExecutiveStatCard
              label="เสี่ยงสูง (คน)" value={count(overall.high)} icon={<Activity size={18} />} iconClassName="bg-red-50 text-red-800"
              valueClassName={overall.high > 0 ? "text-red-700" : undefined}
              description={overall.screened > 0 ? `${Math.round((overall.high / overall.screened) * 100)}% ของคนที่ประเมิน` : "ยังไม่มีผลประเมินในช่วงนี้"}
            />
            <ExecutiveStatCard
              label="เคสที่เปิด" value={count(overall.opened)} icon={<GitBranch size={18} />}
              description={`${REFERRAL_TARGET_LABEL.COUNSELING_CENTER} ${count(shown.data.targets.counselingCenter)} · ${REFERRAL_TARGET_LABEL.STUDENT_DEVELOPMENT} ${count(shown.data.targets.studentDevelopment)}`}
            />
            <ExecutiveStatCard
              label="ปิดแล้ว" value={count(overall.closed)} icon={<CircleCheck size={18} />} iconClassName="bg-emerald-50 text-emerald-800"
              description={`รอรับเรื่อง ${count(overall.waiting)} · กำลังดูแล ${count(overall.inCare)}`}
            />
          </div>
          {file.tables.slice(1).filter(({ rows }) => rows.length > 0).map((table) => <ReportTable key={table.title} table={table} />)}
          <p className="text-xs text-slate-600">สถานะเคส ชั้นปี หลักสูตร และกลุ่มเป็นข้อมูลปัจจุบัน ไม่ใช่ ณ เวลานั้น</p>
        </div>
      ) : null}
    </ExecutiveSectionShell>
  );
}
