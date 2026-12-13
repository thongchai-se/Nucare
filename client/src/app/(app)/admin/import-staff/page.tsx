"use client";

import { LoadingStatus, PageLoader, SkeletonBlock } from "@/components/ui/page-loader";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { useListPagination } from "@/hooks/use-list-pagination";
import { ChangeEvent, DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, FileSpreadsheet, ShieldAlert, Upload, X } from "lucide-react";
import { downloadCsv } from "@/lib/csv-export";
import api from "@/lib/axios";
import { UNAUTHENTICATED_PATH } from "@/lib/auth-routes";
import { AdminShell } from "@/components/admin-shell";
import { BodyPortal } from "@/components/ui/body-portal";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useAuth } from "@/context/auth.context";
import { normalizeImportedStaffName } from "@/lib/name-prefix";
import type { Role } from "@/types/auth";

type StaffRole = Exclude<Role, "STUDENT">;

type CsvStaffRow = {
  email: string;
  isIncomplete: boolean;
  name: string;
  nameOnly: string;
  roles: StaffRole[];
  title: string;
  rowError?: string;
};

type ImportOutcome = "success" | "partial" | "failed";

type ImportSummary = {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  outcome: ImportOutcome;
};

type ImportStaffResponse = {
  message: string;
  summary: ImportSummary;
  onboardingHint: string;
  failures: Array<{ email: string; reason: string }>;
  updatedUsers: Array<{ email: string; reason: string }>;
  skippedUsers: Array<{ email: string; reason: string }>;
  createdUsers: Array<{
    email: string;
    employeeId: string;
    role: StaffRole;
    roles: StaffRole[];
    temporaryPassword: string;
  }>;
};

const downloadStaffCredentialCsv = (
  rows: Array<{ email: string; employeeId: string; temporaryPassword: string }>
) => {
  downloadCsv(`nucare-staff-temp-passwords-${Date.now()}.csv`, [
    ["email", "employeeId", "temporaryPassword"],
    ...rows.map((row) => [row.email, row.employeeId, row.temporaryPassword]),
  ]);
};

type ExistingStaffCheckResponse = {
  summary: {
    total: number;
    existing: number;
    available: number;
  };
  existingUsers: Array<{
    name: string;
    email: string | null;
    employeeId: string | null;
    role: Role;
    roles: StaffRole[];
    reason: string;
  }>;
};

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const IMPORT_CHUNK_SIZE = 25;
const EXISTING_CHECK_BATCH_SIZE = 1_000;

const staffRolePriorityOrder: StaffRole[] = [
  "ADMIN",
  "EXECUTIVE",
  "STUDENT_DEVELOPMENT",
  "MENTAL_HEALTH",
  "ADVISOR",
];

const staffRoleOptions: Array<{ label: string; value: StaffRole }> = [
  { value: "STUDENT_DEVELOPMENT", label: "ฝ่ายพัฒนานักศึกษา" },
  { value: "ADVISOR", label: "อาจารย์ที่ปรึกษา" },
  { value: "MENTAL_HEALTH", label: "ทีมสุขภาพจิต / ผู้เชี่ยวชาญ" },
  { value: "EXECUTIVE", label: "ผู้บริหาร" },
  { value: "ADMIN", label: "ผู้ดูแลระบบ" },
];

const roleLabelMap: Record<StaffRole, string> = {
  STUDENT_DEVELOPMENT: "ฝ่ายพัฒนานักศึกษา",
  ADMIN: "ผู้ดูแลระบบ",
  ADVISOR: "อาจารย์ที่ปรึกษา",
  EXECUTIVE: "ผู้บริหาร",
  INSTRUCTOR: "อาจารย์ที่ปรึกษา",
  MENTAL_HEALTH: "ทีมสุขภาพจิต / ผู้เชี่ยวชาญ",
};

const normalizeHeader = (value: string): string =>
  value
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");

const normalizeRoleAlias = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");

const roleAliasMap: Record<StaffRole, string[]> = {
  STUDENT_DEVELOPMENT: [
    "studentdevelopment",
    "student_development",
    "student-development",
    "ฝ่ายพัฒนานักศึกษา",
  ],
  ADMIN: ["admin", "administrator", "ผู้ดูแลระบบ"],
  ADVISOR: [
    "advisor",
    "adviser",
    "อาจารย์ที่ปรึกษา",
    "instructor",
    "lecturer",
    "อาจารย์ผู้สอน",
  ],
  EXECUTIVE: ["executive", "ผู้บริหาร"],
  INSTRUCTOR: [],
  MENTAL_HEALTH: [
    "mentalhealth",
    "mental-health",
    "mental_health",
    "ทีมสุขภาพจิต",
    "ผู้เชี่ยวชาญ",
    "ทีมสุขภาพจิต/ผู้เชี่ยวชาญ",
    "ทีมสุขภาพจิต / ผู้เชี่ยวชาญ",
  ],
};

const normalizeComparableEmail = (value: string | null | undefined): string =>
  (value || "").trim().toLowerCase();

const normalizeComparableName = (value: string): string => value.trim().toLowerCase();

const findHeaderIndex = (headers: string[], aliases: string[]): number => {
  const aliasSet = new Set(aliases.map((item) => normalizeHeader(item)));
  return headers.findIndex((header) => aliasSet.has(normalizeHeader(header)));
};

const parseCsvLine = (line: string): string[] => {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (char === '"') {
      if (inQuotes && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  result.push(current.trim());
  return result;
};

const isValidEmail = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const normalizeStaffRole = (raw: string): StaffRole => {
  const normalized = normalizeRoleAlias(raw);

  for (const option of staffRoleOptions) {
    const aliases = [option.value, roleLabelMap[option.value], ...roleAliasMap[option.value]];
    if (aliases.some((alias) => normalizeRoleAlias(alias) === normalized)) {
      return option.value;
    }
  }

  throw new Error("Unknown role in CSV");
};

const normalizeStaffRoles = (roles: StaffRole[]): StaffRole[] =>
  Array.from(new Set(roles)).sort(
    (left, right) => staffRolePriorityOrder.indexOf(left) - staffRolePriorityOrder.indexOf(right)
  );

const parseStaffRolesCell = (raw: string): StaffRole[] => {
  const tokens = raw
    .split(/[|;,/]+/)
    .map((value) => value.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    throw new Error("Missing roles value");
  }

  return normalizeStaffRoles(tokens.map((token) => normalizeStaffRole(token)));
};

const parseCsvStaffRows = (csvText: string): { rows: CsvStaffRow[]; errors: string[] } => {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    return { rows: [], errors: ["ไฟล์ CSV ต้องมีหัวตารางและข้อมูลอย่างน้อย 1 แถว"] };
  }

  const headers = parseCsvLine(lines[0]);
  const titleIndex = findHeaderIndex(headers, [
    "title",
    "prefix",
    "namePrefix",
    "prefixName",
    "คำนำหน้า",
    "คำนำหน้าชื่อ",
  ]);
  const nameIndex = findHeaderIndex(headers, ["name", "fullname", "ชื่อ", "ชื่อ-นามสกุล"]);
  const emailIndex = findHeaderIndex(headers, ["email", "mail", "อีเมล"]);
  const roleIndex = findHeaderIndex(headers, ["role", "roles", "userRole", "บทบาท"]);

  if (titleIndex === -1 || nameIndex === -1 || emailIndex === -1 || roleIndex === -1) {
    return {
      rows: [],
      errors: ["หัวตารางต้องมี title, name, email และ role"],
    };
  }

  const parsedRows: CsvStaffRow[] = [];
  const errors: string[] = [];
  const mergedRowIndexByEmail = new Map<string, number>();

  for (let index = 1; index < lines.length; index += 1) {
    const cols = parseCsvLine(lines[index]);
    const title = (cols[titleIndex] || "").trim();
    const nameOnly = (cols[nameIndex] || "").trim();
    const name = normalizeImportedStaffName([title, nameOnly].filter(Boolean).join(" "));
    const email = (cols[emailIndex] || "").trim().toLowerCase();
    const rolesRaw = cols.slice(roleIndex).join(",").trim();

    let roles: StaffRole[] = [];
    let rowError = "";

    if (!nameOnly || !email || !rolesRaw) {
      rowError = "ขาดชื่อ อีเมล หรือบทบาท";
    } else if (!isValidEmail(email)) {
      rowError = "รูปแบบอีเมลไม่ถูกต้อง";
    }

    if (!rowError) {
      try {
        roles = parseStaffRolesCell(rolesRaw);
      } catch (error) {
        rowError =
          error instanceof Error && /invalid|role/i.test(error.message)
            ? "บทบาทไม่ถูกต้อง"
            : error instanceof Error
              ? error.message
              : "บทบาทไม่ถูกต้อง";
      }
    }

    if (!rowError) {
      const comparableEmail = normalizeComparableEmail(email);
      const existingRowIndex = mergedRowIndexByEmail.get(comparableEmail);

      if (existingRowIndex !== undefined) {
        const existingRow = parsedRows[existingRowIndex];
        const isSamePerson =
          normalizeComparableName(existingRow.name) === normalizeComparableName(name) ||
          normalizeComparableName(existingRow.nameOnly) === normalizeComparableName(nameOnly);

        if (!isSamePerson) {
          rowError = "อีเมลซ้ำในไฟล์แต่ชื่อคนละคน";
        } else {
          existingRow.roles = normalizeStaffRoles([...existingRow.roles, ...roles]);
          existingRow.title = existingRow.title || title;
          existingRow.nameOnly = existingRow.nameOnly || nameOnly;
          existingRow.name = normalizeImportedStaffName(
            [existingRow.title, existingRow.nameOnly].filter(Boolean).join(" ")
          );
          continue;
        }
      } else {
        mergedRowIndexByEmail.set(comparableEmail, parsedRows.length);
      }
    }

    parsedRows.push({
      email,
      isIncomplete: rowError.length > 0,
      name,
      nameOnly,
      roles,
      title,
      rowError: rowError || undefined,
    });
  }

  return { rows: parsedRows, errors };
};

const formatFileSize = (sizeInBytes: number): string => `${(sizeInBytes / 1024).toFixed(1)} KB`;

const isSameStaffProfile = (
  existing: ExistingStaffCheckResponse["existingUsers"][number],
  row: CsvStaffRow
): boolean => {
  const existingRoles = normalizeStaffRoles(existing.roles);
  const incomingRoles = normalizeStaffRoles(row.roles);

  return (
    existing.role !== "STUDENT" &&
    existing.name.trim() === row.name &&
    normalizeComparableEmail(existing.email) === normalizeComparableEmail(row.email) &&
    existingRoles.length === incomingRoles.length &&
    existingRoles.every((role, index) => incomingRoles[index] === role)
  );
};

const getApiErrorMessage = (error: unknown, fallback = "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง"): string => {
  if (
    typeof error === "object" &&
    error !== null &&
    "response" in error &&
    typeof (error as { response?: { data?: { message?: unknown } } }).response?.data?.message === "string"
  ) {
    return (error as { response?: { data?: { message?: string } } }).response?.data?.message || fallback;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return fallback;
};

const getInvalidStatusLabel = (rowError?: string): string => {
  if (!rowError) {
    return "มีปัญหา";
  }

  const normalized = rowError.toLowerCase();

  if (normalized.includes("duplicate email")) {
    return "อีเมลซ้ำ";
  }

  if (normalized.includes("role")) {
    return "role ผิด";
  }

  if (normalized.includes("email")) {
    return "email ผิด";
  }

  if (normalized.includes("missing")) {
    return "ข้อมูลไม่ครบ";
  }

  return "มีปัญหา";
};

const getStatusNote = (
  row: CsvStaffRow,
  status: "conflict" | "invalid" | "new" | "unchanged" | "update",
  existingReason?: string
): string => {
  if (row.rowError) {
    return row.rowError;
  }

  if (existingReason) {
    return existingReason;
  }

  if (status === "new") {
    return "จะสร้างบัญชีบุคลากรใหม่";
  }

  if (status === "update") {
    return "จะอัปเดตข้อมูลบุคลากรเดิม";
  }

  if (status === "unchanged") {
    return "ข้อมูลตรงกับในระบบแล้ว";
  }

  if (status === "conflict") {
    return "อีเมลนี้เป็นของบัญชีนักศึกษาอยู่แล้ว";
  }

  return "-";
};

export default function ImportStaffPage() {
  const router = useRouter();
  const { user, loading, logout } = useAuth();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [csvFileName, setCsvFileName] = useState("");
  const [csvFileSize, setCsvFileSize] = useState("");

  const [rows, setRows] = useState<CsvStaffRow[]>([]);
  const preview = useListPagination(rows, selectedFile?.name ?? "", { fixedRowsPerPage: 10 });
  const previewRequest = useRef<AbortController | null>(null);
  useEffect(() => () => previewRequest.current?.abort(), []);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [serverError, setServerError] = useState("");
  const [serverNotice, setServerNotice] = useState("");

  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [showPreviewSection, setShowPreviewSection] = useState(false);

  const [showImportSuccessModal, setShowImportSuccessModal] = useState(false);
  const [successAnimationKey, setSuccessAnimationKey] = useState(0);
  const [successImportedCount, setSuccessImportedCount] = useState(0);
  const [successUpdatedCount, setSuccessUpdatedCount] = useState(0);
  const [showImportProgressOverlay, setShowImportProgressOverlay] = useState(false);
  const [importProgressPercent, setImportProgressPercent] = useState(0);
  const [importProgressCurrent, setImportProgressCurrent] = useState(0);
  const [importProgressTotal, setImportProgressTotal] = useState(0);
  const [previewExistingUsers, setPreviewExistingUsers] = useState<ExistingStaffCheckResponse["existingUsers"]>([]);
  const [existingCheckLoading, setExistingCheckLoading] = useState(false);
  const [existingCheckError, setExistingCheckError] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace(UNAUTHENTICATED_PATH);
    }
  }, [loading, router, user]);

  useEffect(() => {
    router.prefetch("/admin");
    router.prefetch("/admin/manage-staff");
    router.prefetch("/admin/import-students");
  }, [router]);

  useEffect(() => {
    if (!showImportSuccessModal) {
      return;
    }

    const timer = setTimeout(() => {
      setShowImportSuccessModal(false);
    }, 3000);

    return () => clearTimeout(timer);
  }, [showImportSuccessModal]);

  useEffect(() => {
    if (!serverError.startsWith("นำเข้าได้บางส่วน")) {
      return;
    }

    setServerNotice(serverError);
    setServerError("");
  }, [serverError]);

  const isAdmin = useMemo(() => user?.role === "ADMIN", [user]);

  const previewExistingByEmail = useMemo(
    () =>
      new Map(
        previewExistingUsers
          .filter((row) => Boolean(row.email))
          .map((row) => [normalizeComparableEmail(row.email), row] as const)
      ),
    [previewExistingUsers]
  );

  const getRowStatus = useCallback(
    (row: CsvStaffRow): "conflict" | "invalid" | "new" | "unchanged" | "update" => {
      if (row.isIncomplete || row.roles.length === 0) {
        return "invalid";
      }

      const existing = previewExistingByEmail.get(normalizeComparableEmail(row.email));
      if (!existing) {
        return "new";
      }

      if (existing.role === "STUDENT") {
        return "conflict";
      }

      return isSameStaffProfile(existing, row) ? "unchanged" : "update";
    },
    [previewExistingByEmail]
  );

  const availableRowsCount = useMemo(
    () => rows.filter((row) => getRowStatus(row) === "new").length,
    [getRowStatus, rows]
  );

  const unchangedRowsCount = useMemo(
    () => rows.filter((row) => getRowStatus(row) === "unchanged").length,
    [getRowStatus, rows]
  );

  const updateRowsCount = useMemo(
    () => rows.filter((row) => getRowStatus(row) === "update").length,
    [getRowStatus, rows]
  );

  const conflictRowsCount = useMemo(
    () => rows.filter((row) => getRowStatus(row) === "conflict").length,
    [getRowStatus, rows]
  );

  const existingRowsCount = useMemo(
    () =>
      rows.filter((row) => {
        const status = getRowStatus(row);
        return status === "update" || status === "unchanged";
      }).length,
    [getRowStatus, rows]
  );

  const incompleteRowsCount = useMemo(
    () => rows.filter((row) => row.isIncomplete).length,
    [rows]
  );

  const importableRows = useMemo(
    () =>
      rows.filter((row) => {
        const status = getRowStatus(row);
        return status === "new" || status === "update";
      }),
    [getRowStatus, rows]
  );

  const importableRowsCount = useMemo(() => importableRows.length, [importableRows]);

  const canImport = useMemo(
    () =>
      rows.length > 0 &&
      incompleteRowsCount === 0 &&
      conflictRowsCount === 0 &&
      importableRowsCount > 0 &&
      !existingCheckLoading && !existingCheckError &&
      !importing,
    [rows.length, incompleteRowsCount, conflictRowsCount, importableRowsCount, existingCheckLoading, existingCheckError, importing]
  );

  const handleLogout = async () => {
    await logout();
    router.replace(UNAUTHENTICATED_PATH);
  };

  const resetParsedState = () => {
    previewRequest.current?.abort();
    setPreviewing(false);
    setExistingCheckLoading(false);
    preview.setCurrentPage(1);
    setRows([]);
    setParseErrors([]);
    setPreviewExistingUsers([]);
    setExistingCheckError("");
    setShowPreviewSection(false);
  };

  const removeFile = () => {
    setSelectedFile(null);
    setCsvFileName("");
    setCsvFileSize("");
    setServerError("");
    setServerNotice("");
    setShowImportProgressOverlay(false);
    setImportProgressPercent(0);
    setImportProgressCurrent(0);
    setImportProgressTotal(0);
    resetParsedState();
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSelectedFile = (file: File) => {
    setServerNotice("");

    if (!file.name.toLowerCase().endsWith(".csv")) {
      setServerError("กรุณาอัปโหลดไฟล์ .csv เท่านั้น");
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setServerError("ไฟล์มีขนาดใหญ่เกิน 5MB");
      return;
    }

    setServerError("");
    setSelectedFile(file);
    setCsvFileName(file.name);
    setCsvFileSize(formatFileSize(file.size));
    resetParsedState();
  };

  const checkExistingBeforeImport = async (csvRows: CsvStaffRow[], request = new AbortController()) => {
    previewRequest.current = request;
    setExistingCheckLoading(true);
    setExistingCheckError("");
    setServerNotice("");
    setPreviewExistingUsers([]);

    const validEmails = Array.from(
      new Set(
        csvRows
          .filter((row) => !row.isIncomplete && row.email.length > 0)
          .map((row) => normalizeComparableEmail(row.email))
      )
    );

    if (validEmails.length === 0) {
      setExistingCheckLoading(false);
      return;
    }

    try {
      const existing: ExistingStaffCheckResponse["existingUsers"] = [];
      for (let index = 0; index < validEmails.length; index += EXISTING_CHECK_BATCH_SIZE) {
        const { data } = await api.post<ExistingStaffCheckResponse>("/api/admin/staff/check-existing", {
          emails: validEmails.slice(index, index + EXISTING_CHECK_BATCH_SIZE),
        }, { signal: request.signal });
        if (request.signal.aborted) return;
        for (const user of data.existingUsers) existing.push(user);
      }
      setPreviewExistingUsers(existing);
    } catch {
      if (!request.signal.aborted) setExistingCheckError("ไม่สามารถตรวจสอบข้อมูลซ้ำกับฐานข้อมูลได้");
    } finally {
      if (!request.signal.aborted) setExistingCheckLoading(false);
    }
  };

  const processPreview = async () => {
    if (!selectedFile) {
      return;
    }

    resetParsedState();
    const request = new AbortController();
    previewRequest.current = request;
    setPreviewing(true);
    setServerError("");
    setServerNotice("");
    try {
      const csvText = await selectedFile.text();
      if (request.signal.aborted) return;
      const parsed = parseCsvStaffRows(csvText);

      setRows(parsed.rows);
      setParseErrors(parsed.errors);

      if (parsed.rows.length > 0) {
        await checkExistingBeforeImport(parsed.rows, request);
      }

      if (!request.signal.aborted) setShowPreviewSection(true);
    } catch {
      if (!request.signal.aborted) setServerError("ไม่สามารถอ่านไฟล์ CSV ได้");
    } finally {
      if (!request.signal.aborted) setPreviewing(false);
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    handleSelectedFile(file);
    event.target.value = "";
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);

    const file = event.dataTransfer.files?.[0];
    if (!file) {
      return;
    }

    handleSelectedFile(file);
  };

  const handleImport = async () => {
    setServerNotice("");

    if (!canImport) {
      if (incompleteRowsCount > 0) {
        setServerError("กรุณาแก้ข้อมูลที่มีปัญหาก่อน จึงจะนำเข้าระบบได้");
      } else if (conflictRowsCount > 0) {
        setServerError("พบอีเมลชนกับบัญชีนักศึกษาในระบบ กรุณาแก้ไขก่อนนำเข้า");
      } else {
        setServerError("ไม่พบข้อมูลที่มีการเปลี่ยนแปลง จึงไม่ต้องอัปเดต");
      }
      return;
    }

    const rowsToImport = importableRows;
    const totalRows = rowsToImport.length;

    if (totalRows === 0) {
      setServerError("ไม่พบข้อมูลที่ต้องนำเข้าจริง");
      return;
    }

    setImporting(true);
    setServerError("");
    setServerNotice("");
    setImportProgressTotal(totalRows);
    setImportProgressCurrent(0);
    setImportProgressPercent(1);
    setShowImportProgressOverlay(true);

    try {
      let totalCreated = 0;
      let totalUpdated = 0;
      let totalSkipped = 0;
      let totalFailed = 0;
      const mergedFailures: ImportStaffResponse["failures"] = [];
      const mergedCreated: ImportStaffResponse["createdUsers"] = [];
      let processedRows = 0;

      for (let index = 0; index < rowsToImport.length; index += IMPORT_CHUNK_SIZE) {
        const chunk = rowsToImport.slice(index, index + IMPORT_CHUNK_SIZE);
        const response = await api.post<ImportStaffResponse>("/api/admin/staff/import", {
          rows: chunk.map((row) => ({
            name: row.name,
            email: row.email,
            roles: row.roles,
          })),
        });

        totalCreated += response.data.summary.created;
        totalUpdated += response.data.summary.updated;
        totalSkipped += response.data.summary.skipped;
        totalFailed += response.data.summary.failed;
        mergedFailures.push(...response.data.failures);
        if (response.data.createdUsers?.length) {
          mergedCreated.push(...response.data.createdUsers);
        }

        processedRows = Math.min(totalRows, processedRows + chunk.length);
        setImportProgressCurrent(processedRows);
        setImportProgressPercent(Math.max(1, Math.min(99, Math.floor((processedRows / totalRows) * 100))));
      }

      setImportProgressCurrent(totalRows);
      setImportProgressPercent(100);

      if (mergedCreated.length > 0) {
        downloadStaffCredentialCsv(
          mergedCreated.map((row) => ({
            email: row.email,
            employeeId: row.employeeId,
            temporaryPassword: row.temporaryPassword,
          }))
        );
      }

      if (totalFailed > 0) {
        const failurePreview = mergedFailures
          .slice(0, 3)
          .map((item) => `${item.email}: ${item.reason}`)
          .join(" | ");

        setServerError(
          `นำเข้าได้บางส่วน (เพิ่มใหม่ ${totalCreated} รายการ, อัปเดต ${totalUpdated} รายการ, ข้าม ${totalSkipped} รายการ, ไม่สำเร็จ ${totalFailed} รายการ)${
            failurePreview ? ` | ตัวอย่างปัญหา: ${failurePreview}` : ""
          }${mergedCreated.length > 0 ? " | ดาวน์โหลดไฟล์รหัสผ่านชั่วคราวแล้ว" : ""}`
        );
        return;
      }

      if (mergedCreated.length > 0) {
        setServerNotice(
          "ดาวน์โหลดไฟล์รหัสผ่านชั่วคราวแล้ว — ส่งให้ผู้ใช้ครั้งเดียวและเก็บรักษาเป็นความลับ"
        );
      }
      setSuccessImportedCount(totalCreated);
      setSuccessUpdatedCount(totalUpdated);
      setSuccessAnimationKey((current) => current + 1);
      setShowImportSuccessModal(true);
      removeFile();
    } catch (error) {
      setServerError(getApiErrorMessage(error, "นำเข้าข้อมูลไม่สำเร็จ"));
    } finally {
      setImporting(false);
      setTimeout(() => {
        setShowImportProgressOverlay(false);
      }, 350);
    }
  };

  if (loading) {
    return <PageLoader />;
  }

  if (!user) {
    return null;
  }

  if (!isAdmin) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
        <div className="w-full max-w-lg rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
          <div className="mb-3 inline-flex items-center gap-2 rounded-lg bg-white/70 px-3 py-2">
            <ShieldAlert className="h-4 w-4" />
            <span className="text-xs font-semibold">เฉพาะผู้ดูแลระบบ</span>
          </div>
          <h1 className="text-xl font-semibold">ไม่มีสิทธิ์เข้าถึงหน้านี้</h1>
          <p className="mt-2 text-sm">หน้านำเข้าข้อมูลบุคลากรสำหรับผู้ดูแลระบบเท่านั้น</p>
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

  return (
    <AdminShell
      activeNav="import"
      onLogout={handleLogout}
      title="นำเข้าข้อมูล"
    >
      <BodyPortal>
      <div
        className={`fixed inset-0 z-[220] flex items-center justify-center overflow-hidden bg-slate-900/45 p-4 transition-all duration-300 ease-out sm:p-6 ${
          showImportSuccessModal ? "scale-100 opacity-100" : "pointer-events-none scale-95 opacity-0"
        }`}
      >
        <div className="flex flex-col items-center gap-5 rounded-2xl bg-white px-10 py-8 text-center shadow-[0_24px_48px_-20px_rgba(15,23,42,0.35),0_8px_16px_-8px_rgba(15,23,42,0.12)]">
          <svg
            key={successAnimationKey}
            className="checkmark"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 52 52"
            aria-hidden="true"
          >
            <circle className="checkmark-circle" cx="26" cy="26" r="25" fill="none" />
            <path className="checkmark-check" fill="none" d="M14.1 27.2l7.1 7.2 16.7-16.8" />
          </svg>
          <p className="text-lg font-medium tracking-wide text-gray-800">
            นำเข้าข้อมูลบุคลากรสำเร็จ!
            <span className="mt-1 block text-sm font-normal text-gray-500">
              เพิ่มใหม่ {successImportedCount} รายการ และอัปเดต {successUpdatedCount} รายการ
            </span>
          </p>
        </div>
      </div>
      </BodyPortal>

      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-2xl font-bold text-slate-800">นำเข้าข้อมูลบุคลากร (Import Staff Data)</h2>
            <p className="mt-1 text-sm text-slate-500">อัปเดตฐานข้อมูลบุคลากรผ่านไฟล์ CSV ด้วย flow เดียวกับการนำเข้านักศึกษา</p>
          </div>
          <Link
            href="/admin/import-students"
            className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            ไปหน้านำเข้านักศึกษา
          </Link>
        </div>

        <div className="relative">
          {!showPreviewSection && (
            <>
              <section className="mb-6 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
                <div className="flex items-start gap-4">
                  <div className="rounded-xl bg-blue-50 p-3 text-blue-600">
                    <AlertCircle className="h-6 w-6" />
                  </div>
                  <div className="w-full">
                    <h3 className="mb-2 text-lg font-medium text-gray-800">รูปแบบไฟล์ CSV ที่รองรับ</h3>
                    <p className="mb-4 text-sm leading-relaxed text-gray-600">
                      กรุณาอัปโหลดไฟล์ .csv โดยต้องมีหัวตาราง title, name, email และ role ครบทุกช่อง
                    </p>
                    <InlineAlert tone="info" className="mb-4 rounded-lg px-3 py-2">
                      ถ้าคนเดิมมีหลาย role สามารถใส่ในคอลัมน์ role โดยคั่นด้วย comma เช่น{" "}
                      <span className="font-semibold">ADVISOR, MENTAL_HEALTH</span> หรือใช้หลายแถวอีเมลเดียวกันได้
                      ระบบจะรวม role ให้อัตโนมัติถ้าชื่อเป็นคนเดียวกัน
                    </InlineAlert>
                    <InlineAlert tone="success" className="mb-4 rounded-lg px-3 py-2">
                      บัญชีบุคลากรใหม่จะได้ <span className="font-semibold">รหัสผ่านชั่วคราวแบบสุ่ม</span> ในผลลัพธ์หลังนำเข้า
                      (ใช้เข้าสู่ระบบจนกว่าจะเชื่อม SSO)
                    </InlineAlert>

                    <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs sm:hidden">
                      <div className="grid grid-cols-1 gap-2">
                        <div className="rounded-md border border-gray-200 bg-white p-2.5">
                          <p className="font-semibold text-gray-500">title *</p>
                          <p className="mt-1 text-gray-800">ผศ.ดร.</p>
                        </div>
                        <div className="rounded-md border border-gray-200 bg-white p-2.5">
                          <p className="font-semibold text-gray-500">name *</p>
                          <p className="mt-1 text-gray-800">สมจิตร เมืองพิล</p>
                        </div>
                        <div className="rounded-md border border-gray-200 bg-white p-2.5">
                          <p className="font-semibold text-gray-500">email *</p>
                          <p className="mt-1 break-all text-gray-800">somjit@example.ac.th</p>
                        </div>
                        <div className="rounded-md border border-gray-200 bg-white p-2.5">
                          <p className="font-semibold text-gray-500">role *</p>
                          <p className="mt-1 text-gray-800">ADVISOR, MENTAL_HEALTH</p>
                        </div>
                      </div>
                    </div>

                    <div className="hidden overflow-hidden rounded-lg border border-gray-200 bg-gray-50 text-sm sm:block">
                      <table className="w-full table-fixed text-left">
                        <thead className="bg-gray-100 text-gray-600">
                          <tr>
                            <th className="w-[16%] border-b border-gray-200 px-4 py-2 font-medium">title *</th>
                            <th className="w-[24%] border-b border-gray-200 px-4 py-2 font-medium">name *</th>
                            <th className="w-[28%] border-b border-gray-200 px-4 py-2 font-medium">email *</th>
                            <th className="w-[32%] border-b border-gray-200 px-4 py-2 font-medium">role *</th>
                          </tr>
                        </thead>
                        <tbody className="font-mono text-xs text-gray-600">
                          <tr>
                            <td className="border-b border-gray-100 px-4 py-2">ผศ.ดร.</td>
                            <td className="border-b border-gray-100 px-4 py-2">สมจิตร เมืองพิล</td>
                            <td className="border-b border-gray-100 px-4 py-2 text-gray-400">somjit@example.ac.th</td>
                            <td className="border-b border-gray-100 px-4 py-2">ADVISOR, MENTAL_HEALTH</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </section>

              <section className="rounded-2xl border border-gray-100 bg-white p-4 text-center shadow-sm sm:p-8">
                <div
                  className={`relative flex min-h-[280px] cursor-pointer items-center justify-center rounded-xl border-2 border-dashed p-6 transition-all duration-200 sm:min-h-[340px] sm:p-12 lg:min-h-[400px] ${
                    isDragging ? "border-blue-500 bg-blue-50" : "border-gray-300 hover:bg-gray-50"
                  }`}
                  onClick={() => {
                    fileInputRef.current?.click();
                  }}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                >
                  <input
                    id="file-upload"
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    accept=".csv,text/csv"
                    onChange={handleFileChange}
                  />

                  {!selectedFile ? (
                    <div className="pointer-events-none flex flex-col items-center">
                      <Upload className="mb-4 h-12 w-12 text-gray-400" />
                      <p className="text-lg font-medium text-gray-700">คลิกเพื่อเลือกไฟล์ หรือ ลากไฟล์มาวางที่นี่</p>
                      <p className="mt-1 text-sm text-gray-500">รองรับไฟล์ .csv ขนาดไม่เกิน 5MB</p>
                    </div>
                  ) : (
                    <div className="mx-auto flex w-full max-w-md items-center gap-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
                      <div className="rounded-lg bg-green-50 p-2 text-green-600">
                        <FileSpreadsheet className="h-8 w-8" />
                      </div>
                      <div className="min-w-0 flex-1 text-left">
                        <p className="truncate text-sm font-medium text-gray-800">{csvFileName}</p>
                        <p className="text-xs text-gray-500">{csvFileSize}</p>
                      </div>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          removeFile();
                        }}
                        className="rounded-lg p-2 text-gray-400 transition-colors hover:text-red-500"
                        title="ลบไฟล์"
                      >
                        <X className="h-5 w-5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-8 flex flex-col-reverse items-stretch justify-center gap-3 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={removeFile}
                    className="rounded-xl border border-gray-300 bg-white px-5 py-2.5 font-medium text-gray-600 transition-colors hover:bg-gray-50"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    onClick={processPreview}
                    disabled={!selectedFile || previewing}
                    className="inline-flex min-h-11 min-w-[150px] items-center justify-center rounded-xl bg-gray-900 px-6 py-2.5 font-medium text-white shadow-sm transition-all duration-200 hover:bg-gray-800 hover:shadow disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {previewing ? <span className="loader h-5 w-5"></span> : "ตรวจสอบข้อมูล"}
                  </button>
                </div>
              </section>
            </>
          )}

          {showPreviewSection && (
            <section className="relative flex max-h-[max(520px,calc(100dvh_-_9.5rem))] flex-col rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:max-h-[max(520px,calc(100dvh_-_11rem))] sm:p-8">
              <div
                className={`absolute inset-0 z-20 flex flex-col items-center justify-center bg-white/95 px-6 backdrop-blur-sm transition-all duration-300 ${
                  showImportProgressOverlay ? "opacity-100" : "pointer-events-none opacity-0"
                }`}
              >
                <div className="w-full max-w-md text-center">
                  <h3 className="text-xl font-semibold text-gray-800">กำลังบันทึกข้อมูลเข้าระบบ...</h3>
                  <p className="mt-2 text-sm text-gray-500">กรุณารอสักครู่ ห้ามปิดหน้าต่างนี้</p>

                  <div className="relative mt-8 h-3 w-full overflow-hidden rounded-full bg-gray-100 shadow-inner">
                    <div
                      className="progress-bar-animated absolute inset-y-0 left-0 rounded-full bg-blue-500 transition-all duration-300"
                      style={{ width: `${importProgressPercent}%` }}
                    />
                  </div>

                  <div className="mt-3 flex items-center justify-between px-1 text-sm">
                    <span className="text-gray-500">
                      <span className="font-medium text-gray-700">{importProgressCurrent}</span> / {importProgressTotal} รายการ
                    </span>
                    <span className="text-lg font-bold text-blue-600">{importProgressPercent}%</span>
                  </div>
                </div>
              </div>

              <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold text-gray-800">พรีวิวข้อมูลก่อนนำเข้า</h2>
                  <p className="mt-1 text-sm text-gray-500">กรุณาตรวจสอบความถูกต้องและข้อมูลซ้ำก่อนนำเข้าจริง</p>
                </div>
                <div className="flex flex-wrap gap-3 text-sm">
                  <div className="flex items-center gap-2 rounded-lg border border-green-100 bg-green-50 px-3 py-1.5 text-green-800">
                    <span className="h-2.5 w-2.5 rounded-full bg-green-500" />
                    เพิ่มใหม่: <span className="font-bold">{availableRowsCount}</span> รายการ
                  </div>
                  <div className="flex items-center gap-2 rounded-lg border border-orange-100 bg-orange-50 px-3 py-1.5 text-orange-800">
                    <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
                    อัปเดต: <span className="font-bold">{updateRowsCount}</span> รายการ
                  </div>
                  <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-100 px-3 py-1.5 text-gray-700">
                    <span className="h-2.5 w-2.5 rounded-full bg-gray-500" />
                    ไม่เปลี่ยนแปลง: <span className="font-bold">{unchangedRowsCount}</span> รายการ
                  </div>
                  {conflictRowsCount > 0 && (
                    <div className="flex items-center gap-2 rounded-lg border border-red-100 bg-red-50 px-3 py-1.5 text-red-700">
                      <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                      ชนกับบัญชีนักศึกษา: <span className="font-bold">{conflictRowsCount}</span> รายการ
                    </div>
                  )}
                </div>
              </div>

              {incompleteRowsCount > 0 ? (
                <InlineAlert tone="warning" className="mb-4 p-4">
                  กรุณาแก้ข้อมูลที่มีปัญหาก่อนนำเข้า: พบ {incompleteRowsCount} รายการ
                </InlineAlert>
              ) : null}

              {incompleteRowsCount === 0 && existingRowsCount > 0 ? (
                <InlineAlert tone="warning" className="mb-4 p-4">
                  พบข้อมูลเดิมในระบบ {existingRowsCount} รายการ: อัปเดต {updateRowsCount} รายการ และข้าม{" "}
                  {unchangedRowsCount} รายการที่ไม่เปลี่ยนแปลง
                </InlineAlert>
              ) : null}

              {conflictRowsCount > 0 ? (
                <InlineAlert className="mb-4 p-4">
                  พบอีเมลชนกับบัญชีนักศึกษาในระบบ {conflictRowsCount} รายการ กรุณาแก้ไขอีเมลในไฟล์ CSV ก่อนนำเข้า
                </InlineAlert>
              ) : null}

              {parseErrors.length > 0 ? (
                <InlineAlert className="mb-4 p-4">
                  <p>พบปัญหาในการอ่านไฟล์บางส่วน</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 font-normal">
                    {parseErrors.slice(0, 10).map((errorMessage) => (
                      <li key={errorMessage}>{errorMessage}</li>
                    ))}
                  </ul>
                </InlineAlert>
              ) : null}

              {existingCheckLoading && <LoadingStatus label="กำลังตรวจสอบบุคลากรที่มีอยู่" />}
              {existingCheckError ? (
                <InlineAlert className="mb-4 p-4">
                  {existingCheckError}{" "}
                  <button type="button" className="font-semibold underline" onClick={() => void checkExistingBeforeImport(rows)}>ลองใหม่</button>
                </InlineAlert>
              ) : null}

              <div role="region" aria-label="พรีวิวรายชื่อบุคลากร" tabIndex={0} className="mb-3 min-h-0 overflow-auto rounded-xl border border-gray-200 focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-blue-700">
                <table role="table" className="block w-full md:table md:min-w-[1260px] table-fixed text-left text-sm">
                  <colgroup className="hidden md:table-column-group">
                    <col className="w-16" />
                    <col className="w-[13%]" />
                    <col className="w-[18%]" />
                    <col className="w-[22%]" />
                    <col className="w-[18%]" />
                    <col className="w-[13%]" />
                    <col className="w-[16%]" />
                  </colgroup>
                  <thead role="rowgroup" className="sr-only md:not-sr-only md:sticky top-0 border-b border-gray-200 bg-gray-50 text-gray-600">
                    <tr role="row">
                      <th role="columnheader" scope="col" className="w-16 px-4 py-3 text-center font-medium">ลำดับ</th>
                      <th role="columnheader" scope="col" className="px-4 py-3 font-medium">title</th>
                      <th role="columnheader" scope="col" className="px-4 py-3 font-medium">name</th>
                      <th role="columnheader" scope="col" className="px-4 py-3 font-medium">email</th>
                      <th role="columnheader" scope="col" className="px-4 py-3 font-medium">role</th>
                      <th role="columnheader" scope="col" className="px-4 py-3 font-medium">สถานะ</th>
                      <th role="columnheader" scope="col" className="px-4 py-3 font-medium">หมายเหตุ</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup" className="block divide-y md:table-row-group divide-gray-100 text-gray-700">
                    {preview.pageItems.map((row, index) => {
                      const rowNumber = preview.rangeStart + index;
                      const status = getRowStatus(row);
                      const existing = previewExistingByEmail.get(normalizeComparableEmail(row.email));
                      const statusLabel =
                        status === "invalid"
                          ? getInvalidStatusLabel(row.rowError)
                          : status === "conflict"
                            ? "ชนบัญชีนศ."
                            : status === "unchanged"
                              ? "ไม่เปลี่ยนแปลง"
                              : status === "update"
                                ? "อัปเดต"
                                : "พร้อมนำเข้า";
                      const statusClass =
                        status === "invalid" || status === "conflict"
                          ? "border-red-200 bg-red-50 text-red-700"
                          : status === "unchanged"
                            ? "border-gray-200 bg-gray-100 text-gray-700"
                            : status === "update"
                              ? "border-orange-200 bg-orange-50 text-orange-700"
                              : "border-green-200 bg-green-50 text-green-700";

                      return (
                        <tr key={`${row.email}-${rowNumber}`} role="row" className="grid grid-cols-2 gap-x-3 gap-y-2 px-4 py-3 transition-colors hover:bg-gray-50 md:table-row md:p-0">
                          <td role="cell" className="min-w-0 break-words md:px-4 md:py-3 md:text-center text-gray-500">
                            <span aria-hidden="true" className="block text-xs font-medium text-slate-500 md:hidden">ลำดับ</span>{rowNumber}</td>
                          <td role="cell" className="min-w-0 break-words md:px-4 md:py-3 text-gray-800">
                            <span aria-hidden="true" className="block text-xs font-medium text-slate-500 md:hidden">คำนำหน้า</span>
                            <p className="break-words md:truncate">{row.title || "-"}</p>
                          </td>
                          <td role="cell" className="col-span-2 min-w-0 break-words md:px-4 md:py-3 text-gray-800">
                            <span aria-hidden="true" className="block text-xs font-medium text-slate-500 md:hidden">ชื่อ-นามสกุล</span>
                            <p className="break-words md:truncate">{row.nameOnly || "-"}</p>
                          </td>
                          <td role="cell" className="col-span-2 min-w-0 break-words md:px-4 md:py-3 text-xs text-gray-500">
                            <span aria-hidden="true" className="block text-xs font-medium text-slate-500 md:hidden">อีเมล</span>
                            <p className="break-words md:truncate">{row.email || "-"}</p>
                          </td>
                          <td role="cell" className="min-w-0 break-words md:px-4 md:py-3 text-gray-700">
                            <span aria-hidden="true" className="block text-xs font-medium text-slate-500 md:hidden">บทบาท</span>
                            <div className="flex flex-wrap gap-1">
                              {row.roles.length > 0 ? (
                                row.roles.map((role) => (
                                  <span
                                    key={role}
                                    className="inline-flex rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                                  >
                                    {roleLabelMap[role]}
                                  </span>
                                ))
                              ) : (
                                <span>-</span>
                              )}
                            </div>
                          </td>
                          <td role="cell" className="min-w-0 break-words md:px-4 md:py-3">
                            <span aria-hidden="true" className="block text-xs font-medium text-slate-500 md:hidden">สถานะ</span>
                            {status !== "invalid" && existingCheckLoading ? (
                              <SkeletonBlock className="h-3 w-24 max-w-full" />
                            ) : status !== "invalid" && existingCheckError ? (
                              <span className="text-xs text-slate-600">ตรวจสอบข้อมูลซ้ำไม่สำเร็จ</span>
                            ) : (
                              <span className={`inline-flex rounded-md border px-2.5 py-0.5 text-xs font-medium ${statusClass}`}>
                                {statusLabel}
                              </span>
                            )}
                          </td>
                          <td role="cell" className="col-span-2 min-w-0 break-words md:px-4 md:py-3 text-xs text-gray-500">
                            <span aria-hidden="true" className="block text-xs font-medium text-slate-500 md:hidden">หมายเหตุ</span>
                            <p className="line-clamp-2">{getStatusNote(row, status, existing?.reason)}</p>
                          </td>
                        </tr>
                      );
                    })}

                    {rows.length === 0 && (
                      <tr role="row">
                        <td role="cell" colSpan={7} className="px-4 py-8 text-center text-sm text-gray-500">
                          ไม่พบข้อมูลที่พร้อมสำหรับพรีวิว
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <ListPaginationFooter
                className="mb-6"
                total={preview.total}
                rangeStart={preview.rangeStart}
                rangeEnd={preview.rangeEnd}
                currentPage={preview.currentPage}
                canGoPrev={preview.canGoPrev}
                canGoNext={preview.canGoNext}
                onPrev={() => preview.setCurrentPage(preview.currentPage - 1)}
                onNext={() => preview.setCurrentPage(preview.currentPage + 1)}
              />

              <div className="flex flex-col-reverse items-stretch justify-center gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={removeFile}
                  disabled={importing}
                  className="rounded-xl border border-gray-300 bg-white px-5 py-2.5 font-medium text-gray-600 transition-colors hover:bg-gray-50"
                >
                  อัปโหลดไฟล์ใหม่
                </button>
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={!canImport || importing}
                  className="inline-flex min-h-11 min-w-[170px] items-center justify-center rounded-xl bg-green-600 px-6 py-2.5 font-medium text-white shadow-sm transition-all duration-200 hover:bg-green-700 hover:shadow disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {importing || existingCheckLoading ? <span className="loader h-5 w-5"></span> : "ยืนยันนำเข้าข้อมูล"}
                </button>
              </div>
            </section>
          )}

          {serverNotice ? (
            <InlineAlert tone="warning" className="mt-4 rounded-2xl p-5">
              {serverNotice}
            </InlineAlert>
          ) : null}

          {serverError ? (
            <InlineAlert className="mt-4 rounded-2xl p-5">{serverError}</InlineAlert>
          ) : null}
        </div>
      </div>

      <style jsx>{`
        .checkmark {
          width: 56px;
          height: 56px;
          margin-left: auto;
          margin-right: auto;
          border-radius: 9999px;
          display: block;
          stroke-width: 2.5;
          stroke: #10b981;
          stroke-miterlimit: 10;
        }

        .checkmark-circle {
          stroke-dasharray: 166;
          stroke-dashoffset: 166;
          stroke-width: 2.5;
          stroke: #10b981;
          fill: none;
          animation: stroke 0.6s cubic-bezier(0.65, 0, 0.45, 1) forwards;
        }

        .checkmark-check {
          transform-origin: 50% 50%;
          stroke-dasharray: 48;
          stroke-dashoffset: 48;
          animation: stroke 0.3s cubic-bezier(0.65, 0, 0.45, 1) 0.6s forwards;
        }

        .progress-bar-animated {
          background-image: linear-gradient(
            45deg,
            rgba(255, 255, 255, 0.15) 25%,
            transparent 25%,
            transparent 50%,
            rgba(255, 255, 255, 0.15) 50%,
            rgba(255, 255, 255, 0.15) 75%,
            transparent 75%,
            transparent
          );
          background-size: 1rem 1rem;
          animation: progress-stripes 1s linear infinite;
        }

        @keyframes progress-stripes {
          from {
            background-position: 1rem 0;
          }

          to {
            background-position: 0 0;
          }
        }

        @keyframes stroke {
          100% {
            stroke-dashoffset: 0;
          }
        }
      `}</style>
    </AdminShell>
  );
}
