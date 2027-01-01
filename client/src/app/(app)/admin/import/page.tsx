"use client";

import {
  ChangeEvent,
  DragEvent,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Download,
  FileSpreadsheet,
  ShieldAlert,
  Upload,
  X,
} from "lucide-react";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/api-error";
import { downloadCsv } from "@/lib/csv-export";
import { UNAUTHENTICATED_PATH } from "@/lib/auth-routes";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_PAGE_DESCRIPTION, UI_PAGE_TITLE, UI_STATUS_ACTIVE, UI_STATUS_DONE, UI_STATUS_PENDING } from "@/lib/ui-classes";
import { useAuth } from "@/context/auth.context";
import { AdminShell } from "@/components/admin-shell";
import { ExcelSheetPreview } from "@/components/admin/excel-sheet-preview";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RoleToast } from "@/components/role-toast";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader, PageLoader } from "@/components/ui/page-loader";
import {
  downloadImportWorkbook,
  STEP_SHEETS,
  type ImportStepKey,
} from "@/lib/data-import/examples";
import {
  fillStudentPlacement,
  reviewComputedYears,
  type PlacedStudents,
  type StoredPlacement,
  type StudyYearSource,
} from "@/lib/data-import/fill-placement";
import {
  extractPairStep,
  extractStaffStep,
  extractStudentStep,
  type ParsedPair,
  type RawSheet,
  type RosterSource,
} from "@/lib/data-import/parse-roster";
import { findAdvisorsWithoutEmail, splitWaitingPairs } from "@/lib/data-import/pending-advisors";
import {
  IMPORT_ACCEPT,
  IMPORT_MAX_FILE_BYTES,
  ImportFileError,
  readSpreadsheetFile,
} from "@/lib/data-import/read-file";
import {
  STAFF_ROLE_LABEL,
  type ImportStaffRole,
} from "@/lib/data-import/staff-roles";
import {
  validateStaffRows,
  validateStudentRows,
  type RowIssue,
  type StaffImportRow,
} from "@/lib/data-import/validate";
import { hasRole } from "@/lib/roles";

/* ---------- ชนิดข้อมูลจาก API ---------- */

type Credential = {
  kind: "staff" | "student";
  login: string;
  name: string;
  temporaryPassword: string;
};

type BatchSummary = {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
};

type StaffExistingResponse = {
  existingUsers: Array<{ email: string | null; role: string; roles: string[] }>;
};

type StudentExistingResponse = {
  summary: { existing: number };
  existingStudents: StoredPlacement[];
};

type PairStatus = "create" | "change" | "unchanged";

type PairResponse = {
  summary: Record<PairStatus, number>;
  advisors: Array<{ email: string; name: string; studentCount: number }>;
  pairs: Array<{
    studentId: string;
    studentName: string;
    advisorName: string;
    previousAdvisorName: string | null;
    status: PairStatus;
  }>;
  totalPairs: number;
  errors: Array<{ index: number; field: string; message: string }>;
};

type ImportedResult = {
  ok: boolean;
  summary: string;
  credentials: Credential[];
  failures: string[];
};

/* ---------- ค่าคงที่ ---------- */

const STAFF_CHUNK = 25;
const STUDENT_CHUNK = 100;
const CHECK_CHUNK = 1000;
const MAX_VISIBLE_ROWS = 50;
const IMPORT_ROLE_SET = new Set<string>(Object.keys(STAFF_ROLE_LABEL));
const ROLE_ORDER = Object.keys(STAFF_ROLE_LABEL) as ImportStaffRole[];

const STEPS: Array<{ key: ImportStepKey; title: string; hint: string }> = [
  { key: "staff", title: "อาจารย์ที่ปรึกษา", hint: "สร้างบัญชีอาจารย์" },
  { key: "students", title: "นักศึกษา", hint: "สร้างบัญชีนักศึกษา" },
  { key: "pairs", title: "จับคู่ที่ปรึกษา", hint: "เชื่อมนักศึกษากับอาจารย์" },
];

const PAIR_STATUS_META: Record<
  PairStatus,
  { label: string; className: string }
> = {
  create: { label: "จับคู่ใหม่", className: UI_STATUS_PENDING },
  change: { label: "เปลี่ยนที่ปรึกษา", className: UI_STATUS_ACTIVE },
  unchanged: { label: "คู่เดิม", className: UI_STATUS_DONE },
};

/* ---------- ตัวช่วย ---------- */

const chunk = <T,>(items: readonly T[], size: number): T[][] => {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size)
    result.push(items.slice(index, index + size));
  return result;
};

const formatFileSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

const describeSource = (source?: RosterSource) =>
  source ? `ชีต “${source.sheet}” แถว ${source.row}` : "";

const issueLines = (issues: readonly RowIssue[]) =>
  issues.map((issue) => `${describeSource(issue.source)}: ${issue.message}`);

const isAbort = (error: unknown) =>
  error instanceof Error &&
  (error.name === "CanceledError" || error.name === "AbortError");

/** อ่านไฟล์ของแต่ละขั้น แล้วเตรียมผลตรวจ (ยกเลิกคำขอเดิมเมื่อเลือกไฟล์ใหม่) */
function useStepFile<T>(
  prepare: (sheets: RawSheet[], signal: AbortSignal) => Promise<T>,
) {
  const prepareRef = useRef(prepare);
  prepareRef.current = prepare;
  const controllerRef = useRef<AbortController | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setFile(null);
    setResult(null);
    setError("");
    setChecking(false);
  }, []);

  const select = useCallback(
    async (next: File) => {
      reset();
      setFile(next);
      if (next.size > IMPORT_MAX_FILE_BYTES) {
        setError("ไฟล์ใหญ่เกิน 5MB");
        return;
      }
      const controller = new AbortController();
      controllerRef.current = controller;
      setChecking(true);
      try {
        const sheets = await readSpreadsheetFile(next);
        const prepared = await prepareRef.current(sheets, controller.signal);
        if (!controller.signal.aborted) setResult(prepared);
      } catch (caught) {
        if (controller.signal.aborted || isAbort(caught)) return;
        setError(
          caught instanceof ImportFileError
            ? caught.message
            : caught instanceof Error && "response" in caught
              ? getApiErrorMessage(caught, "ตรวจสอบข้อมูลไม่สำเร็จ")
              : "อ่านไฟล์ไม่ได้ ตรวจว่าเป็นไฟล์ตาราง (Excel, CSV หรือ ODS) ที่ไม่ได้ตั้งรหัสผ่าน",
        );
      } finally {
        if (controllerRef.current === controller) {
          controllerRef.current = null;
          setChecking(false);
        }
      }
    },
    [reset],
  );

  return { file, result, error, checking, select, reset };
}

/* ---------- ส่วนประกอบหน้าจอ ---------- */

function DropZone({
  file,
  label,
  onFile,
  onClear,
}: {
  file: File | null;
  label: string;
  onFile: (file: File) => void;
  onClear: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const open = () => inputRef.current?.click();
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0];
    event.target.value = "";
    if (next) onFile(next);
  };
  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const next = event.dataTransfer.files?.[0];
    if (next) onFile(next);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          open();
        }
      }}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        event.preventDefault();
        setDragging(false);
      }}
      onDrop={handleDrop}
      className={`flex min-h-[160px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8] ${
        dragging
          ? "border-blue-500 bg-blue-50"
          : "border-gray-300 hover:bg-gray-50"
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept={IMPORT_ACCEPT}
        onChange={handleChange}
      />
      {!file ? (
        <>
          <Upload className="mb-3 h-9 w-9 text-gray-600" aria-hidden="true" />
          <p className="font-medium text-gray-700">
            คลิกเพื่อเลือกไฟล์ หรือลากไฟล์มาวาง
          </p>
          <p className="mt-1 text-sm text-gray-600">
            Excel · CSV · TSV · ODS ไม่เกิน 5MB
          </p>
        </>
      ) : (
        <div className="flex w-full max-w-md items-center gap-4 rounded-lg border border-gray-200 bg-white p-4 text-left shadow-sm">
          <FileSpreadsheet
            className="h-8 w-8 shrink-0 text-green-700"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-gray-800">
              {file.name}
            </p>
            <p className="text-xs text-gray-600">{formatFileSize(file.size)}</p>
          </div>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onClear();
            }}
            className="rounded-lg p-2 text-gray-600 transition-colors hover:text-red-500"
            aria-label="เลือกไฟล์ใหม่"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}
    </div>
  );
}

function MetricGrid({ items }: { items: Array<[string, number]> }) {
  return (
    <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
      {items.map(([label, value]) => (
        <div
          key={label}
          className="rounded-xl border border-slate-200 bg-slate-50 p-3"
        >
          <dt className="text-xs text-slate-600">{label}</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums text-slate-800">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function IssueList({
  lines,
  title = "แก้ไฟล์ตามรายการนี้ แล้วอัปโหลดใหม่",
  tone,
}: {
  lines: string[];
  title?: string;
  tone?: "info";
}) {
  if (lines.length === 0) return null;
  return (
    <InlineAlert tone={tone} className="p-4">
      <p className="mb-2 font-medium">{title}</p>
      <ul className="max-h-64 list-disc space-y-1 overflow-y-auto pl-5">
        {lines.slice(0, MAX_VISIBLE_ROWS).map((line, index) => (
          <li key={`${index}-${line}`}>{line}</li>
        ))}
      </ul>
      {lines.length > MAX_VISIBLE_ROWS && (
        <p className="mt-2">และอีก {lines.length - MAX_VISIBLE_ROWS} รายการ</p>
      )}
    </InlineAlert>
  );
}

function SimpleTable({
  headers,
  rows,
  total,
}: {
  headers: string[];
  rows: ReactNode[][];
  total?: number;
}) {
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {headers.map((header) => (
                <th
                  key={header}
                  className="whitespace-nowrap px-4 py-2 font-medium"
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, MAX_VISIBLE_ROWS).map((row, rowIndex) => (
              <tr key={rowIndex} className="border-t border-slate-100">
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} className="px-4 py-2 text-slate-700">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(total ?? rows.length) > MAX_VISIBLE_ROWS && (
        <p className="text-sm text-slate-600">
          แสดง {MAX_VISIBLE_ROWS} จาก {total ?? rows.length} รายการ
        </p>
      )}
    </div>
  );
}

type StepPanelProps = {
  onImported: (result: ImportedResult) => void;
  footer: ReactNode;
};

function StepShell({
  description,
  file,
  onFile,
  onClear,
  checking,
  error,
  fileIssues,
  sheets,
  children,
  footer,
  dropLabel,
}: {
  description: ReactNode;
  file: File | null;
  onFile: (file: File) => void;
  onClear: () => void;
  checking: boolean;
  error: string;
  fileIssues: string[];
  sheets: string[];
  children: ReactNode;
  footer: ReactNode;
  dropLabel: string;
}) {
  return (
    <div className="space-y-5">
      <div className="text-sm leading-6 text-slate-600">{description}</div>
      <DropZone
        file={file}
        label={dropLabel}
        onFile={onFile}
        onClear={onClear}
      />
      {checking && (
        <div className="flex justify-center">
          <InlineLoader label="กำลังตรวจสอบข้อมูล" />
        </div>
      )}
      {error && <InlineAlert className="p-4">{error}</InlineAlert>}
      {fileIssues.length > 0 && (
        <IssueList lines={fileIssues} title="ใช้ไฟล์นี้ในขั้นนี้ไม่ได้" />
      )}
      {sheets.length > 0 && (
        <p className="text-sm text-slate-600">
          อ่านจากชีต:{" "}
          <span className="font-medium text-slate-800">
            {sheets.join(", ")}
          </span>
        </p>
      )}
      {children}
      <div className="flex flex-col-reverse items-stretch justify-center gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center">
        {footer}
      </div>
    </div>
  );
}

/* ---------- ขั้นที่ 1: อาจารย์ ---------- */

type StaffPlan = {
  sheets: string[];
  fileIssues: string[];
  defaultedAdvisor: boolean;
  rows: Array<
    StaffImportRow & { existing: boolean; addedRoles: ImportStaffRole[] }
  >;
  issues: string[];
  /** คนที่ยังไม่มีอีเมล ข้ามไปก่อน */
  skipped: string[];
};

/**
 * ขั้นที่ 1 — นำเข้าอาจารย์ที่ปรึกษา/บุคลากร
 * บัญชีที่มีอยู่แล้วจะได้บทบาทเพิ่มเท่านั้น (รวมบทบาทเดิมกับในไฟล์) ไม่ถูกถอดบทบาทเดิม
 */
function StaffStepPanel({ onImported, footer }: StepPanelProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState("");

  const step = useStepFile<StaffPlan>(async (sheets, signal) => {
    const extracted = extractStaffStep(sheets);
    const base = {
      sheets: extracted.sheets,
      defaultedAdvisor: extracted.defaultedAdvisor,
    };
    if (extracted.issues.length > 0)
      return { ...base, fileIssues: extracted.issues, rows: [], issues: [], skipped: [] };

    const { rows, issues, skipped } = validateStaffRows(extracted.staff);
    const existingByEmail = new Map<
      string,
      { role: string; roles: string[] }
    >();
    for (const batch of chunk(rows, CHECK_CHUNK)) {
      const { data } = await api.post<StaffExistingResponse>(
        "/api/admin/staff/check-existing",
        { emails: batch.map((row) => row.email) },
        { signal },
      );
      for (const user of data.existingUsers) {
        if (user.email) existingByEmail.set(user.email.toLowerCase(), user);
      }
    }

    const extraIssues: string[] = [];
    const planned: StaffPlan["rows"] = [];
    rows.forEach((row) => {
      const existing = existingByEmail.get(row.email);
      if (existing?.role === "STUDENT") {
        extraIssues.push(`${row.email}: อีเมลนี้เป็นบัญชีนักศึกษา`);
        return;
      }
      const currentRoles = new Set(
        (existing?.roles ?? [])
          .map((role) => (role === "INSTRUCTOR" ? "ADVISOR" : role))
          .filter((role) => IMPORT_ROLE_SET.has(role)),
      );
      const merged = ROLE_ORDER.filter(
        (role) => currentRoles.has(role) || row.roles.includes(role),
      );
      planned.push({
        ...row,
        roles: merged,
        existing: Boolean(existing),
        addedRoles: row.roles.filter((role) => !currentRoles.has(role)),
      });
    });

    return {
      ...base,
      fileIssues: [],
      rows: planned,
      issues: [...issueLines(issues), ...extraIssues],
      skipped: issueLines(skipped),
    };
  });

  const plan = step.result;
  const canImport = Boolean(
    plan && plan.issues.length === 0 && plan.rows.length > 0 && !step.checking,
  );

  const handleImport = async () => {
    if (!plan) return;
    setImporting(true);
    const credentials: Credential[] = [];
    const failures: string[] = [];
    const totals: BatchSummary = {
      created: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
    };
    try {
      let done = 0;
      for (const batch of chunk(plan.rows, STAFF_CHUNK)) {
        const { data } = await api.post<{
          summary: BatchSummary;
          failures: Array<{ email: string; reason: string }>;
          createdUsers: Array<{ email: string; temporaryPassword?: string }>;
        }>("/api/admin/staff/import", {
          rows: batch.map(({ name, email, roles, officeRoom }) => ({ name, email, roles, officeRoom })),
        });
        totals.created += data.summary.created;
        totals.updated += data.summary.updated;
        totals.failed += data.summary.failed;
        const names = new Map(batch.map((row) => [row.email, row.name]));
        for (const item of data.createdUsers) {
          // โหมด SSO อย่างเดียวไม่มีรหัสผ่านให้ส่งต่อ
          if (!item.temporaryPassword) continue;
          credentials.push({
            kind: "staff",
            login: item.email,
            name: names.get(item.email) ?? "",
            temporaryPassword: item.temporaryPassword,
          });
        }
        failures.push(
          ...data.failures.map((item) => `${item.email}: ${item.reason}`),
        );
        done += batch.length;
        setProgress(`กำลังนำเข้า ${done}/${plan.rows.length}`);
      }
      onImported({
        ok: true,
        summary: `อาจารย์ใหม่ ${totals.created} คน อัปเดต ${totals.updated} คน${totals.failed ? ` ไม่สำเร็จ ${totals.failed} คน` : ""}`,
        credentials,
        failures,
      });
      step.reset();
    } catch (error) {
      onImported({
        ok: false,
        summary: getApiErrorMessage(error, "นำเข้าอาจารย์ไม่สำเร็จ"),
        credentials,
        failures: [
          ...failures,
          "นำเข้าหยุดกลางคัน ตรวจรายการแล้วอัปโหลดไฟล์เดิมอีกครั้งได้",
        ],
      });
    } finally {
      setImporting(false);
      setConfirmOpen(false);
      setProgress("");
    }
  };

  const newCount = plan ? plan.rows.filter((row) => !row.existing).length : 0;

  return (
    <StepShell
      dropLabel="เลือกไฟล์รายชื่ออาจารย์"
      description={
        <p>
          อัปโหลดรายชื่ออาจารย์ที่ปรึกษา ต้องมีคอลัมน์ <b>ชื่อ-นามสกุล</b> และ <b>อีเมล</b>{" "}
          คอลัมน์บทบาทเว้นได้ ถ้าไม่ใส่จะถือเป็นอาจารย์ที่ปรึกษา บัญชีที่มีอยู่แล้วจะได้บทบาทเพิ่มเท่านั้น
          ไม่ถูกถอดบทบาทเดิม
        </p>
      }
      file={step.file}
      onFile={(file) => void step.select(file)}
      onClear={step.reset}
      checking={step.checking}
      error={step.error}
      fileIssues={plan?.fileIssues ?? []}
      sheets={plan?.sheets ?? []}
      footer={
        <>
          {footer}
          {plan && plan.rows.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={!canImport}
              className={`${UI_BUTTON_PRIMARY} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              นำเข้าอาจารย์ {plan.rows.length} คน
            </button>
          )}
        </>
      }
    >
      <ConfirmDialog
        open={confirmOpen}
        loading={importing}
        placement="admin-content"
        tone="primary"
        title="ยืนยันการนำเข้าอาจารย์?"
        description={
          progress ||
          `สร้างบัญชีใหม่ ${newCount} คน อัปเดต ${(plan?.rows.length ?? 0) - newCount} คน`
        }
        confirmLabel="นำเข้า"
        onCancel={() => {
          if (!importing) setConfirmOpen(false);
        }}
        onConfirm={() => void handleImport()}
      />
      {plan && plan.fileIssues.length === 0 && (
        <>
          <MetricGrid
            items={[
              ["นำเข้าได้", plan.rows.length],
              ["สร้างบัญชีใหม่", newCount],
              ["มีบัญชีแล้ว", plan.rows.length - newCount],
              ["ข้อผิดพลาด", plan.issues.length],
            ]}
          />
          <IssueList lines={plan.issues} />
          <IssueList
            lines={plan.skipped}
            tone="info"
            title={`ข้าม ${plan.skipped.length} คนที่ยังไม่มีอีเมล เติมอีเมลแล้วนำเข้าไฟล์นี้ซ้ำได้`}
          />
          {plan.defaultedAdvisor && (
            <InlineAlert tone="info" className="p-4">
              ไฟล์ไม่มีคอลัมน์บทบาท ระบบจะนำเข้าทุกคนเป็นอาจารย์ที่ปรึกษา
            </InlineAlert>
          )}
          {plan.rows.length > 0 && (
            <SimpleTable
              headers={["ชื่อ-นามสกุล", "อีเมล", "บทบาทหลังนำเข้า", "ห้องพัก", "สถานะ"]}
              rows={plan.rows.map((row) => [
                row.name,
                row.email,
                row.roles.map((role) => STAFF_ROLE_LABEL[role]).join(", "),
                row.officeRoom ?? "—",
                <span
                  key="status"
                  className={`${STATUS_BADGE_COMPACT} whitespace-nowrap ${!row.existing ? UI_STATUS_PENDING : row.addedRoles.length ? UI_STATUS_ACTIVE : UI_STATUS_DONE}`}
                >
                  {!row.existing
                    ? "สร้างใหม่"
                    : row.addedRoles.length
                      ? "เพิ่มบทบาท"
                      : "มีบัญชีแล้ว"}
                </span>,
              ])}
            />
          )}
        </>
      )}
    </StepShell>
  );
}

/* ---------- ขั้นที่ 2: นักศึกษา ---------- */

type StudentPlan = PlacedStudents & {
  sheets: string[];
  fileIssues: string[];
  issues: string[];
  existing: number;
};

const STUDY_YEAR_NOTE: Record<StudyYearSource, ReactNode> = {
  file: null,
  stored: <span className="ml-1.5 text-xs text-slate-600">ค่าเดิม</span>,
  id: <span className="ml-1.5 text-xs text-slate-600">เติมให้</span>,
  check: <span className={`ml-1.5 ${STATUS_BADGE_COMPACT} ${UI_STATUS_PENDING}`}>ตรวจชั้นปี</span>,
};

/** ขั้นที่ 2 — นำเข้านักศึกษา (สร้างใหม่หรืออัปเดตข้อมูล ไม่แตะคู่ที่ปรึกษา) */
function StudentStepPanel({ onImported, footer }: StepPanelProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState("");

  const step = useStepFile<StudentPlan>(async (sheets, signal) => {
    const extracted = extractStudentStep(sheets);
    if (extracted.issues.length > 0) {
      return {
        sheets: extracted.sheets,
        fileIssues: extracted.issues,
        rows: [],
        yearFrom: new Map(),
        issues: [],
        existing: 0,
      };
    }
    const { rows, issues } = validateStudentRows(extracted.students);
    const stored: StoredPlacement[] = [];
    let existing = 0;
    for (const batch of chunk(rows, CHECK_CHUNK)) {
      const { data } = await api.post<StudentExistingResponse>(
        "/api/admin/students/check-existing",
        {
          studentIds: batch.map((row) => row.studentId),
          emails: batch.map((row) => row.email).filter(Boolean),
        },
        { signal },
      );
      existing += data.summary.existing;
      stored.push(...data.existingStudents);
    }
    return {
      ...fillStudentPlacement(rows, stored),
      sheets: extracted.sheets,
      fileIssues: [],
      issues: issueLines(issues),
      existing,
    };
  });

  const plan = step.result;
  const review = useMemo(() => (plan ? reviewComputedYears(plan) : null), [plan]);
  const canImport = Boolean(
    plan && plan.issues.length === 0 && plan.rows.length > 0 && !step.checking,
  );

  const handleImport = async () => {
    if (!plan) return;
    setImporting(true);
    const credentials: Credential[] = [];
    const failures: string[] = [];
    const totals: BatchSummary = {
      created: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
    };
    try {
      let done = 0;
      for (const batch of chunk(plan.rows, STUDENT_CHUNK)) {
        const { data } = await api.post<{
          summary: BatchSummary;
          failures: Array<{ studentId: string; reason: string }>;
          createdCredentials?: Array<{
            studentId: string;
            temporaryPassword?: string;
          }>;
        }>("/api/admin/students/import", { rows: batch });
        totals.created += data.summary.created;
        totals.updated += data.summary.updated;
        totals.failed += data.summary.failed;
        const names = new Map(batch.map((row) => [row.studentId, row.name]));
        for (const item of data.createdCredentials ?? []) {
          if (!item.temporaryPassword) continue;
          credentials.push({
            kind: "student",
            login: item.studentId,
            name: names.get(item.studentId) ?? "",
            temporaryPassword: item.temporaryPassword,
          });
        }
        failures.push(
          ...data.failures.map((item) => `${item.studentId}: ${item.reason}`),
        );
        done += batch.length;
        setProgress(`กำลังนำเข้า ${done}/${plan.rows.length}`);
      }
      onImported({
        ok: true,
        summary: `นักศึกษาใหม่ ${totals.created} คน อัปเดต ${totals.updated} คน${totals.failed ? ` ไม่สำเร็จ ${totals.failed} คน` : ""}`,
        credentials,
        failures,
      });
      step.reset();
    } catch (error) {
      onImported({
        ok: false,
        summary: getApiErrorMessage(error, "นำเข้านักศึกษาไม่สำเร็จ"),
        credentials,
        failures: [
          ...failures,
          "นำเข้าหยุดกลางคัน ตรวจรายการแล้วอัปโหลดไฟล์เดิมอีกครั้งได้",
        ],
      });
    } finally {
      setImporting(false);
      setConfirmOpen(false);
      setProgress("");
    }
  };

  return (
    <StepShell
      dropLabel="เลือกไฟล์รายชื่อนักศึกษา"
      description={
        <p>
          อัปโหลดรายชื่อนักศึกษา ต้องมีคอลัมน์ <b>รหัสนักศึกษา</b> และ <b>ชื่อ-นามสกุล</b>{" "}
          ถ้าไม่มีชั้นปีหรือกลุ่ม ระบบเติมให้ตรวจก่อนนำเข้า ใช้ไฟล์เดียวกับขั้นที่ 1 ได้ ระบบอ่านเฉพาะชีตนักศึกษา
        </p>
      }
      file={step.file}
      onFile={(file) => void step.select(file)}
      onClear={step.reset}
      checking={step.checking}
      error={step.error}
      fileIssues={plan?.fileIssues ?? []}
      sheets={plan?.sheets ?? []}
      footer={
        <>
          {footer}
          {plan && plan.rows.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={!canImport}
              className={`${UI_BUTTON_PRIMARY} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              นำเข้านักศึกษา {plan.rows.length} คน
            </button>
          )}
        </>
      }
    >
      <ConfirmDialog
        open={confirmOpen}
        loading={importing}
        placement="admin-content"
        tone="primary"
        title="ยืนยันการนำเข้านักศึกษา?"
        description={
          progress ||
          `สร้างบัญชีใหม่ ${(plan?.rows.length ?? 0) - (plan?.existing ?? 0)} คน อัปเดต ${plan?.existing ?? 0} คน`
        }
        confirmLabel="นำเข้า"
        onCancel={() => {
          if (!importing) setConfirmOpen(false);
        }}
        onConfirm={() => void handleImport()}
      />
      {plan && plan.fileIssues.length === 0 && (
        <>
          <MetricGrid
            items={[
              ["นำเข้าได้", plan.rows.length],
              ["สร้างบัญชีใหม่", plan.rows.length - plan.existing],
              ["มีบัญชีแล้ว (อัปเดต)", plan.existing],
              ["ข้อผิดพลาด", plan.issues.length],
            ]}
          />
          <IssueList lines={plan.issues} />
          {review && review.byYear.length > 0 && (
            <InlineAlert tone="warning">
              ระบบคิดชั้นปีจากรหัสให้นักศึกษาใหม่:{" "}
              {review.byYear.map(([year, count]) => `ปี ${year} (${count.toLocaleString()} คน)`).join(", ")}{" "}
              ถ้ามีคนซ้ำชั้นหรือย้ายมา ให้กรอกชั้นปีของคนนั้นในไฟล์แล้วเลือกไฟล์อีกครั้ง
            </InlineAlert>
          )}
          {review && review.rows.length > 0 && (
            <SimpleTable
              headers={[
                "รหัสนักศึกษา",
                "ชื่อ-นามสกุล",
                "ชั้นปี",
                "กลุ่ม/เซค",
                "หลักสูตร",
                "อีเมล",
                "เบอร์โทร",
              ]}
              rows={review.rows.map((row) => [
                row.studentId,
                row.name,
                <span key="year" className="whitespace-nowrap">
                  {row.studyYear}
                  {STUDY_YEAR_NOTE[plan.yearFrom.get(row.studentId) ?? "file"]}
                </span>,
                row.section,
                row.program || "—",
                row.email || "—",
                row.phone || "—",
              ])}
            />
          )}
        </>
      )}
    </StepShell>
  );
}

/* ---------- ขั้นที่ 3: จับคู่ ---------- */

type PairPlan = {
  sheets: string[];
  fileIssues: string[];
  pairs: ParsedPair[];
  advisorsWithoutEmail: Set<string>;
  preview: PairResponse | null;
};

const toPairPayload = (pairs: readonly ParsedPair[], dryRun: boolean) => ({
  dryRun,
  rows: pairs.map((pair) => ({
    studentId: pair.studentId,
    ...(pair.advisorEmail
      ? { advisorEmail: pair.advisorEmail }
      : { advisorName: pair.advisorName }),
    sourceRow: pair.source.row,
  })),
});

/** ขั้นที่ 3 — จับคู่นักศึกษากับอาจารย์ที่มีบัญชีแล้ว (ตรวจกับฐานข้อมูลก่อนเสมอ) */
function PairStepPanel({ onImported, footer }: StepPanelProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [importing, setImporting] = useState(false);

  const step = useStepFile<PairPlan>(async (sheets, signal) => {
    const extracted = extractPairStep(sheets);
    if (extracted.issues.length > 0) {
      return {
        sheets: extracted.sheets,
        fileIssues: extracted.issues,
        pairs: [],
        advisorsWithoutEmail: new Set(),
        preview: null,
      };
    }
    const { data } = await api.post<PairResponse>(
      "/api/admin/advisor-assignments/import",
      toPairPayload(extracted.pairs, true),
      { signal },
    );
    return {
      sheets: extracted.sheets,
      fileIssues: [],
      pairs: extracted.pairs,
      advisorsWithoutEmail: findAdvisorsWithoutEmail(sheets),
      preview: data,
    };
  });

  const plan = step.result;
  const preview = plan?.preview ?? null;
  const checked =
    plan && preview
      ? splitWaitingPairs(plan.pairs, preview.errors, plan.advisorsWithoutEmail)
      : null;
  const errors = (checked?.blocking ?? []).map((error) => {
    const where = describeSource(plan?.pairs[error.index]?.source);
    return where ? `${where}: ${error.message}` : error.message;
  });
  const waiting = checked?.waiting ?? [];
  const waitingStudents = waiting.reduce((sum, item) => sum + item.studentCount, 0);
  const toWrite = preview ? preview.summary.create + preview.summary.change : 0;
  const canImport = Boolean(
    preview && errors.length === 0 && toWrite > 0 && !step.checking,
  );

  const handleImport = async () => {
    if (!checked) return;
    setImporting(true);
    try {
      const { data } = await api.post<PairResponse>(
        "/api/admin/advisor-assignments/import",
        toPairPayload(checked.ready, false),
      );
      onImported({
        ok: true,
        summary: `จับคู่ใหม่ ${data.summary.create} คน เปลี่ยนที่ปรึกษา ${data.summary.change} คน`,
        credentials: [],
        failures: [],
      });
      step.reset();
    } catch (error) {
      onImported({
        ok: false,
        summary: getApiErrorMessage(error, "จับคู่ไม่สำเร็จ"),
        credentials: [],
        failures: [],
      });
    } finally {
      setImporting(false);
      setConfirmOpen(false);
    }
  };

  return (
    <StepShell
      dropLabel="เลือกไฟล์จับคู่ที่ปรึกษา"
      description={
        <p>
          อัปโหลดไฟล์ที่มีคอลัมน์ <b>รหัสนักศึกษา</b> และ <b>ชื่อหรืออีเมลอาจารย์ที่ปรึกษา</b>{" "}
          นักศึกษาและอาจารย์ต้องนำเข้าในขั้นที่ 1–2 แล้ว ถ้านักศึกษามีที่ปรึกษาอยู่แล้ว
          ระบบจะเปลี่ยนเป็นอาจารย์ตามไฟล์
        </p>
      }
      file={step.file}
      onFile={(file) => void step.select(file)}
      onClear={step.reset}
      checking={step.checking}
      error={step.error}
      fileIssues={plan?.fileIssues ?? []}
      sheets={plan?.sheets ?? []}
      footer={
        <>
          {footer}
          {preview && (
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={!canImport}
              className={`${UI_BUTTON_PRIMARY} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              บันทึกการจับคู่ {toWrite} คน
            </button>
          )}
        </>
      }
    >
      <ConfirmDialog
        open={confirmOpen}
        loading={importing}
        placement="admin-content"
        tone="primary"
        title="ยืนยันการจับคู่ที่ปรึกษา?"
        description={
          preview
            ? `จับคู่ใหม่ ${preview.summary.create} คน และเปลี่ยนที่ปรึกษา ${preview.summary.change} คน`
            : ""
        }
        confirmLabel="บันทึกการจับคู่"
        onCancel={() => {
          if (!importing) setConfirmOpen(false);
        }}
        onConfirm={() => void handleImport()}
      />
      {preview && (
        <>
          <MetricGrid
            items={[
              ["จับคู่ใหม่", preview.summary.create],
              ["เปลี่ยนที่ปรึกษา", preview.summary.change],
              ["คู่เดิม (ไม่เปลี่ยน)", preview.summary.unchanged],
              ["ข้อผิดพลาด", errors.length],
            ]}
          />
          <IssueList lines={errors} />
          <IssueList
            lines={waiting.map((item) => `${item.advisorName}: นักศึกษา ${item.studentCount} คน`)}
            tone="info"
            title={`ข้ามนักศึกษา ${waitingStudents} คนที่อาจารย์ยังไม่มีอีเมล เติมอีเมลแล้วนำเข้าไฟล์นี้ซ้ำได้`}
          />
          {preview.advisors.length > 0 && (
            <SimpleTable
              headers={["อาจารย์ที่ปรึกษา", "อีเมล", "นักศึกษาในความดูแล"]}
              rows={preview.advisors.map((advisor) => [
                advisor.name,
                advisor.email,
                `${advisor.studentCount} คน`,
              ])}
            />
          )}
          {preview.pairs.length > 0 && (
            <SimpleTable
              headers={["รหัสนักศึกษา", "ชื่อ-นามสกุล", "อาจารย์ที่ปรึกษา", "สถานะ"]}
              total={preview.totalPairs}
              rows={preview.pairs.map((pair) => [
                pair.studentId,
                pair.studentName,
                pair.previousAdvisorName
                  ? `${pair.previousAdvisorName} → ${pair.advisorName}`
                  : pair.advisorName,
                <span
                  key="status"
                  className={`${STATUS_BADGE_COMPACT} ${PAIR_STATUS_META[pair.status].className}`}
                >
                  {PAIR_STATUS_META[pair.status].label}
                </span>,
              ])}
            />
          )}
        </>
      )}
    </StepShell>
  );
}

/* ---------- หน้าหลัก ---------- */

export default function DataImportPage() {
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const [current, setCurrent] = useState(0);
  const [completed, setCompleted] = useState<Record<ImportStepKey, string>>({
    staff: "",
    students: "",
    pairs: "",
  });
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [failures, setFailures] = useState<string[]>([]);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [toast, setToast] = useState<{
    title: string;
    description?: string;
    tone: "success" | "warning" | "error";
  } | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace(UNAUTHENTICATED_PATH);
  }, [loading, router, user]);

  const handleImported = (key: ImportStepKey) => (result: ImportedResult) => {
    const failed = !result.ok || result.failures.length > 0;
    setCredentials((previous) => [...previous, ...result.credentials]);
    setFailures(result.failures);
    if (result.ok)
      setCompleted((previous) => ({ ...previous, [key]: result.summary }));
    setToast({
      title: !result.ok
        ? "นำเข้าข้อมูลไม่สำเร็จ"
        : failed
          ? "นำเข้าได้บางส่วน"
          : "นำเข้าข้อมูลแล้ว",
      description: result.summary,
      tone: !result.ok ? "error" : failed ? "warning" : "success",
    });
  };

  const handleDownloadTemplate = async () => {
    setDownloadingTemplate(true);
    try {
      await downloadImportWorkbook(false);
    } catch {
      setToast({ title: "ดาวน์โหลดแบบฟอร์มไม่สำเร็จ กรุณาลองใหม่", tone: "error" });
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const downloadCredentials = () => {
    downloadCsv("รหัสผ่านชั่วคราว.csv", [
      ["ประเภท", "ชื่อเข้าสู่ระบบ", "ชื่อ", "รหัสผ่านชั่วคราว"],
      ...credentials.map((item) => [
        item.kind === "staff" ? "อาจารย์/บุคลากร" : "นักศึกษา",
        item.login,
        item.name,
        item.temporaryPassword,
      ]),
    ]);
  };

  if (loading) return <PageLoader />;
  if (!user) return null;

  if (!hasRole(user, "ADMIN")) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
        <div className="w-full max-w-lg rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
          <div className="mb-3 inline-flex items-center gap-2 rounded-lg bg-white/70 px-3 py-2">
            <ShieldAlert className="h-4 w-4" />
            <span className="text-xs font-semibold">เฉพาะผู้ดูแลระบบ</span>
          </div>
          <h1 className="text-xl font-semibold">ไม่มีสิทธิ์เข้าถึงหน้านี้</h1>
          <Link
            href="/admin"
            className="mt-4 inline-flex rounded-lg border border-amber-300 bg-white px-4 py-2 text-sm font-medium"
          >
            กลับไป Dashboard
          </Link>
        </div>
      </main>
    );
  }

  const stepFooter = (index: number) => (
    <>
      {index > 0 && (
        <button
          type="button"
          onClick={() => setCurrent(index - 1)}
          className={UI_BUTTON_SECONDARY}
        >
          ย้อนกลับ
        </button>
      )}
      {index < STEPS.length - 1 && (
        <button
          type="button"
          onClick={() => setCurrent(index + 1)}
          className={UI_BUTTON_SECONDARY}
        >
          {completed[STEPS[index].key] ? "ไปขั้นถัดไป" : "ข้ามขั้นนี้"}
        </button>
      )}
    </>
  );

  return (
    <AdminShell
      activeNav="import"
      onLogout={async () => {
        await logout();
        router.replace(UNAUTHENTICATED_PATH);
      }}
      title="นำเข้าข้อมูล"
    >
      <RoleToast
        open={Boolean(toast)}
        title={toast?.title ?? ""}
        description={toast?.description}
        tone={toast?.tone ?? "success"}
        onClose={() => setToast(null)}
      />

      <div className="space-y-6">
        <div className="ui-split-row flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className={UI_PAGE_TITLE}>นำเข้าข้อมูล</h1>
            <p className={UI_PAGE_DESCRIPTION}>
              นำเข้าทีละขั้น: อาจารย์ → นักศึกษา → จับคู่ที่ปรึกษา ข้ามขั้นที่มีข้อมูลในระบบแล้วได้
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleDownloadTemplate()}
            disabled={downloadingTemplate}
            className={`${UI_BUTTON_PRIMARY} inline-flex items-center justify-center gap-2`}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {downloadingTemplate ? "กำลังสร้างไฟล์…" : "ดาวน์โหลดแบบฟอร์ม"}
          </button>
        </div>

        <nav aria-label="ขั้นตอนการนำเข้า">
          <ol className="grid gap-2 sm:grid-cols-3">
            {STEPS.map((item, index) => {
              const active = index === current;
              const done = Boolean(completed[item.key]);
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => setCurrent(index)}
                    aria-current={active ? "step" : undefined}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8] ${
                      active
                        ? "border-[#0057A8] bg-blue-50"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                        done
                          ? "bg-emerald-700 text-white"
                          : active
                            ? "bg-[#0057A8] text-white"
                            : "bg-slate-200 text-slate-600"
                      }`}
                      aria-hidden="true"
                    >
                      {done ? <Check className="h-4 w-4" /> : index + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-800">
                        ขั้นที่ {index + 1} {item.title}
                      </span>
                      <span className="block truncate text-xs text-slate-600">
                        {completed[item.key] || item.hint}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {credentials.length > 0 && (
          <InlineAlert tone="success" className="p-4">
            <div className="ui-split-row flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p>
                สร้างบัญชีใหม่ {credentials.length} บัญชี ดาวน์โหลดรหัสผ่านชั่วคราวเก็บไว้
                ระบบจะไม่แสดงซ้ำหลังออกจากหน้านี้
              </p>
              <button
                type="button"
                onClick={downloadCredentials}
                className={UI_BUTTON_SECONDARY}
              >
                ดาวน์โหลดรหัสผ่าน (CSV)
              </button>
            </div>
          </InlineAlert>
        )}

        {failures.length > 0 && (
          <IssueList lines={failures} title="รายการที่นำเข้าไม่สำเร็จ" />
        )}

        {STEPS.map((item, index) => (
          <section
            key={item.key}
            hidden={index !== current}
            aria-labelledby={`import-step-${item.key}`}
            className="space-y-6 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6"
          >
            <h3
              id={`import-step-${item.key}`}
              className="text-lg font-semibold text-slate-800"
            >
              ขั้นที่ {index + 1} {item.title}
            </h3>
            {item.key === "staff" && (
              <StaffStepPanel
                onImported={handleImported("staff")}
                footer={stepFooter(index)}
              />
            )}
            {item.key === "students" && (
              <StudentStepPanel
                onImported={handleImported("students")}
                footer={stepFooter(index)}
              />
            )}
            {item.key === "pairs" && (
              <PairStepPanel
                onImported={handleImported("pairs")}
                footer={stepFooter(index)}
              />
            )}

            <div className="space-y-3 border-t border-slate-100 pt-5">
              <h4 className="text-sm font-semibold text-slate-700">
                ตัวอย่างการจัดตารางสำหรับขั้นนี้
              </h4>
              <ExcelSheetPreview
                key={item.key}
                initialSheet={STEP_SHEETS[item.key].name}
              />
            </div>
          </section>
        ))}
      </div>
    </AdminShell>
  );
}
