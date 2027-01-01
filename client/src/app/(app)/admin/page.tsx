"use client";

import { InlineLoader, LoadingStatus, PageLoader } from "@/components/ui/page-loader";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Activity, Server, ShieldAlert, Users } from "lucide-react";
import { useAdminRoster } from "@/hooks/use-admin-roster";
import { useListPagination } from "@/hooks/use-list-pagination";
import { useAuth } from "@/context/auth.context";
import api from "@/lib/axios";
import type { BackupStatus } from "@/lib/backup-status";
import { UNAUTHENTICATED_PATH } from "@/lib/auth-routes";
import {
  formatAuditIpAddress,
  formatAuditLogRef,
  formatAuditTargetRef,
  normalizeAuditAction,
  resolveAuditActionDetail,
  resolveAuditActionLabel,
  resolveAuditTargetLabel,
} from "@/lib/audit-display";
import {
  type AuditDisplayStatus,
  getAuditDisplayStatusClassName,
  getAuditDisplayStatusLabel,
  resolveAuditDisplayStatus,
} from "@/lib/audit-status";
import { downloadCsv, pushCsvSection, pushKeyValueRows } from "@/lib/csv-export";
import { canManageStaffProfile, getRoleHomePath, hasRole } from "@/lib/roles";
import {
  SECURITY_CRITICAL_ACK_STORAGE_KEY,
  shouldShowCriticalSecurityPopup,
} from "@/lib/security-critical-ack";
import {
  SECURITY_CRITICAL_WINDOW_MS,
  isCriticalSecurityRedFlag,
  isSecurityRedFlagAction,
} from "@/lib/security-red-flag";
import { AccountProfileSettings } from "@/components/account-profile-settings";
import { AdminShell } from "@/components/admin-shell";
import { AuditLogView } from "@/components/admin/audit-log-view";
import { DashboardView } from "@/components/admin/dashboard-view";
import { ReportsView, type AdminReportsSummary } from "@/components/admin/reports-view";
import { SettingsView } from "@/components/admin/settings-view";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import type { Role } from "@/types/auth";
import { localDateInputValue } from "@/lib/schedule-datetime";

type AdminRootView = "dashboard" | "audit" | "reports" | "settings" | "profile";

type StaffUser = {
  id: string;
  name: string;
  email: string | null;
  employeeId: string | null;
  role: Role;
};

type AuditLogItem = {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  description: string | null;
  ipAddress: string | null;
  createdAt: string;
  targetStudentId?: string | null;
  targetEmployeeId?: string | null;
  actor: {
    id: string;
    name: string;
    role: Role;
  } | null;
};

type RosterSummary = { students: number; staff: number; activeAccounts: number; activeStudents: number };

type AuditLogsResponse = {
  logs: AuditLogItem[];
};

type AdminSystemHealthResponse = {
  ok: boolean;
  api: { ok: boolean };
  database: { ok: boolean; latencyMs: number | null };
  backup?: BackupStatus | null;
  email?: { enabled: boolean };
  timestamp: string;
};

const adminOnlyViewSet = new Set<AdminRootView>(["dashboard", "audit", "reports", "settings"]);

const roleBadgeMap: Record<Role, string> = {
  STUDENT_DEVELOPMENT: "border border-slate-300 bg-white text-slate-700",
  ADMIN: "border border-slate-300 bg-white text-slate-700",
  ADVISOR: "border border-slate-300 bg-white text-slate-700",
  EXECUTIVE: "border border-slate-300 bg-white text-slate-700",
  INSTRUCTOR: "border border-slate-300 bg-white text-slate-700",
  MENTAL_HEALTH: "border border-slate-300 bg-white text-slate-700",
  STUDENT: "border border-slate-300 bg-white text-slate-700",
};

const roleLabelMap: Record<Role, string> = {
  STUDENT_DEVELOPMENT: "งานพัฒนานักศึกษา",
  ADMIN: "ผู้ดูแลระบบ",
  ADVISOR: "อาจารย์ที่ปรึกษา",
  EXECUTIVE: "ผู้บริหาร",
  INSTRUCTOR: "อาจารย์ผู้สอน",
  MENTAL_HEALTH: "ผู้เชี่ยวชาญ",
  STUDENT: "นักศึกษา",
};

const formatThaiDateTime = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

const formatThaiDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
};

const formatThaiTime = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("th-TH", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

const getErrorMessage = (error: unknown): string => {
  if (
    typeof error === "object" &&
    error !== null &&
    "response" in error &&
    typeof (error as { response?: { data?: { message?: unknown } } }).response?.data?.message === "string"
  ) {
    return (error as { response?: { data?: { message?: string } } }).response?.data?.message || "เกิดข้อผิดพลาด";
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง";
};

type ParsedImportAuditSummary = {
  outcome: "success" | "partial" | "failed" | null;
  total: number | null;
  created: number | null;
  updated: number | null;
  skipped: number | null;
  failed: number | null;
  issues: string | null;
  note: string | null;
};

const parseAuditNumericMetric = (description: string, key: string): number | null => {
  const match = new RegExp(`${key}=(\\d+)`, "i").exec(description);
  if (!match) {
    return null;
  }

  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : null;
};

const parseAuditTextMetric = (description: string, key: string): string | null => {
  const match = new RegExp(`${key}=([^|]+)`, "i").exec(description);
  return match?.[1]?.trim() || null;
};

const parseAuditImportSummary = (log: AuditLogItem): ParsedImportAuditSummary | null => {
  if (!log.action.endsWith(".import")) {
    return null;
  }

  const description = log.description || "";
  const created = parseAuditNumericMetric(description, "created");
  const updated = parseAuditNumericMetric(description, "updated");
  const skipped = parseAuditNumericMetric(description, "skipped");
  const failed = parseAuditNumericMetric(description, "failed");
  const total = parseAuditNumericMetric(description, "total");
  const outcome = parseAuditTextMetric(description, "outcome");
  const issues = parseAuditTextMetric(description, "issues");
  const note = parseAuditTextMetric(description, "note");

  if (
    created === null &&
    updated === null &&
    skipped === null &&
    failed === null &&
    total === null &&
    !outcome
  ) {
    return null;
  }

  return {
    outcome:
      outcome === "success" || outcome === "partial" || outcome === "failed" ? outcome : null,
    total,
    created,
    updated,
    skipped,
    failed,
    issues,
    note,
  };
};

const formatAuditImportDetail = (summary: ParsedImportAuditSummary): string => {
  const detailParts = [
    summary.total !== null ? `ทั้งหมด ${summary.total}` : null,
    `เพิ่มใหม่ ${summary.created ?? 0}`,
    `อัปเดต ${summary.updated ?? 0}`,
    `ข้าม ${summary.skipped ?? 0}`,
    `ไม่สำเร็จ ${summary.failed ?? 0}`,
  ].filter((item): item is string => Boolean(item));

  const extras = [summary.issues ? `ปัญหาหลัก: ${summary.issues}` : null, summary.note].filter(
    (item): item is string => Boolean(item)
  );

  return [`ผลการนำเข้า: ${detailParts.join(", ")}`, ...extras].join(" | ");
};

const getAuditStatus = (log: AuditLogItem): AuditDisplayStatus =>
  resolveAuditDisplayStatus({ action: log.action, description: log.description });

const getAuditStatusLabel = (status: AuditDisplayStatus): string => getAuditDisplayStatusLabel(status);

const getSecurityAlertBadge = (
  log: AuditLogItem
): { label: string; className: string } => {
  const status = getAuditStatus(log);
  return {
    label: getAuditDisplayStatusLabel(status),
    className: getAuditDisplayStatusClassName(status),
  };
};

const getNormalizedAuditAction = (log: AuditLogItem): string =>
  normalizeAuditAction(log.action, log.description);

const getAuditActionLabel = (log: AuditLogItem): string =>
  resolveAuditActionLabel(log.action, log.description);

const getResolvedAuditActionDetail = (log: AuditLogItem): string => {
  const importSummary = parseAuditImportSummary(log);
  if (importSummary) {
    return formatAuditImportDetail(importSummary);
  }

  return resolveAuditActionDetail(log.action, log.description);
};

const getAuditTargetLabel = (log: AuditLogItem): string =>
  resolveAuditTargetLabel(log.action, log.entityType, log.description);

const getAuditLogRef = (log: AuditLogItem): string =>
  formatAuditLogRef(log.id, log.createdAt);

const getAuditTargetReference = (log: AuditLogItem): string =>
  formatAuditTargetRef({
    entityId: log.entityId,
    entityType: log.entityType,
    studentId: log.targetStudentId,
    employeeId: log.targetEmployeeId,
  });

const getAuditIpLabel = (log: AuditLogItem): string => formatAuditIpAddress(log.ipAddress);

const getAuditActorName = (log: AuditLogItem): string => log.actor?.name || "ระบบ";

const getAuditSearchText = (log: AuditLogItem): string =>
  [
    log.id,
    getAuditLogRef(log),
    getAuditActorName(log),
    log.actor?.role ? roleLabelMap[log.actor.role] : "",
    log.action,
    getNormalizedAuditAction(log),
    getAuditActionLabel(log),
    getResolvedAuditActionDetail(log),
    log.description || "",
    log.ipAddress || "",
    getAuditIpLabel(log),
    log.entityType || "",
    getAuditTargetLabel(log),
    log.entityId || "",
    getAuditTargetReference(log),
  ]
    .join(" ")
    .toLowerCase();

const exportAuditLogsCsv = (logs: AuditLogItem[]): void => {
  const rows: unknown[][] = [];

  rows.push(["Metadata"]);
  rows.push(["รายการ", "ค่า"]);
  pushKeyValueRows(rows, [
    ["วันที่ส่งออก", localDateInputValue()],
    ["จำนวนรายการ", logs.length],
  ]);

  pushCsvSection(
    rows,
    "AuditLogs",
    [
      "เลขอ้างอิง",
      "วันเวลา",
      "ผู้ใช้งาน",
      "บทบาท",
      "กิจกรรม",
      "รายละเอียด",
      "เป้าหมาย",
      "รหัสเป้าหมาย",
      "IP Address",
      "สถานะ",
      "รหัสกิจกรรม",
    ],
    logs.map((log) => [
      getAuditLogRef(log),
      formatThaiDateTime(log.createdAt),
      getAuditActorName(log),
      log.actor?.role ? roleLabelMap[log.actor.role] : "ระบบ",
      getAuditActionLabel(log),
      getResolvedAuditActionDetail(log),
      getAuditTargetLabel(log),
      getAuditTargetReference(log),
      getAuditIpLabel(log),
      getAuditStatusLabel(getAuditStatus(log)),
      getNormalizedAuditAction(log),
    ])
  );

  downloadCsv(`audit-logs-${localDateInputValue()}.csv`, rows);
};

function AdminDashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAuthenticated, loading, logout } = useAuth();

  const [searchQuery, setSearchQuery] = useState("");
  const [auditStatusFilter, setAuditStatusFilter] = useState<"ALL" | AuditDisplayStatus>("ALL");
  const [rosterSummary, setRosterSummary] = useState<RosterSummary>({ students: 0, staff: 0, activeAccounts: 0, activeStudents: 0 });
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [dashboardAuditLogs, setDashboardAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditFromDate, setAuditFromDate] = useState("");
  const [auditToDate, setAuditToDate] = useState("");
  const [auditLoading, setAuditLoading] = useState(true);
  const [requestedAuditQuery, setRequestedAuditQuery] = useState("");
  const [loadedAuditQuery, setLoadedAuditQuery] = useState<string>();
  const [auditError, setAuditError] = useState("");
  const auditRequest = useRef<AbortController | null>(null);
  const [systemHealth, setSystemHealth] = useState({
    apiOk: true,
    databaseOk: true,
    databaseLatencyMs: null as number | null,
    backup: null as BackupStatus | null,
    emailEnabled: null as boolean | null,
  });
  const systemOnline = systemHealth.apiOk && systemHealth.databaseOk;
  const [initialDashboardReady, setInitialDashboardReady] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [serverError, setServerError] = useState("");
  const [reportsSummary, setReportsSummary] = useState<AdminReportsSummary | null>(null);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsError, setReportsError] = useState<string | null>(null);

  const activeView = useMemo<AdminRootView>(() => {
    const value = searchParams.get("view");
    if (value === "profile" && canManageStaffProfile(user)) return "profile";
    return value && adminOnlyViewSet.has(value as AdminRootView) ? (value as AdminRootView) : "dashboard";
  }, [searchParams, user]);

  const isAdmin = hasRole(user, "ADMIN");

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.replace(UNAUTHENTICATED_PATH);
    }
  }, [isAuthenticated, loading, router]);

  useEffect(() => {
    if (loading || !user) {
      return;
    }

    if (!hasRole(user, "ADMIN")) {
      router.replace(getRoleHomePath(user.role));
    }
  }, [loading, router, user]);

  useEffect(() => {
    router.prefetch("/admin/manage-students");
    router.prefetch("/admin/manage-staff");
    router.prefetch("/admin/import");
  }, [router]);

  useEffect(() => {
    if (loading || !isAdmin) {
      return;
    }

    const loadDashboard = async () => {
      setLoadingData(true);
      setServerError("");

      try {
        const [rosterResponse, auditResponse, healthResponse] = await Promise.all([
          api.get<RosterSummary>("/api/admin/roster/summary"),
          api.get<AuditLogsResponse>("/api/admin/audit-logs?limit=60"),
          api.get<AdminSystemHealthResponse>("/api/admin/system/health"),
        ]);

        setRosterSummary(rosterResponse.data);
        setDashboardAuditLogs(auditResponse.data.logs);
        setSystemHealth({
          apiOk: Boolean(healthResponse.data.api?.ok),
          databaseOk: Boolean(healthResponse.data.database?.ok),
          databaseLatencyMs: healthResponse.data.database?.latencyMs ?? null,
          backup: healthResponse.data.backup ?? null,
          emailEnabled: healthResponse.data.email?.enabled ?? null,
        });
      } catch (error) {
        setServerError(getErrorMessage(error));
      } finally {
        setLoadingData(false);
        setInitialDashboardReady(true);
      }
    };

    void loadDashboard();
  }, [isAdmin, loading]);

  const loadReportsSummary = async () => {
    setReportsLoading(true);
    setReportsError(null);
    try {
      const response = await api.get<AdminReportsSummary>("/api/admin/reports/summary");
      setReportsSummary(response.data);
    } catch (error) {
      setReportsError(getErrorMessage(error));
    } finally {
      setReportsLoading(false);
    }
  };

  useEffect(() => {
    if (loading || !isAdmin || activeView !== "reports") {
      return;
    }
    void loadReportsSummary();
  }, [activeView, isAdmin, loading]);

  /** โหลดบันทึกตามช่วงวันที่ที่ยืนยันและยกเลิกคำขอเดิมเมื่อออกจากหน้า */
  const loadAuditLogs = async () => {
    auditRequest.current?.abort();
    const controller = new AbortController();
    auditRequest.current = controller;
    setAuditLoading(true);
    setAuditError("");
    try {
      const params = new URLSearchParams({ limit: "500" });
      if (auditFromDate) params.set("from", new Date(`${auditFromDate}T00:00:00.000`).toISOString());
      if (auditToDate) params.set("to", new Date(`${auditToDate}T23:59:59.999`).toISOString());
      const query = params.toString();
      setRequestedAuditQuery(query);
      const response = await api.get<AuditLogsResponse>(`/api/admin/audit-logs?${query}`, { signal: controller.signal });
      if (!controller.signal.aborted) {
        setAuditLogs(response.data.logs);
        setLoadedAuditQuery(query);
        auditPagination.setCurrentPage(1);
      }
    } catch {
      if (!controller.signal.aborted) {
        setAuditLogs([]);
        setLoadedAuditQuery(undefined);
        setAuditError("โหลดบันทึกระบบไม่สำเร็จ กรุณาตรวจช่วงวันที่แล้วลองใหม่");
      }
    } finally {
      if (!controller.signal.aborted) setAuditLoading(false);
    }
  };

  useEffect(() => {
    if (loading || !isAdmin || activeView !== "audit") {
      return;
    }
    void loadAuditLogs();
    return () => auditRequest.current?.abort();
    // โหลดเมื่อเข้าหน้า audit ครั้งแรกของชุดตัวกรองวัน — กดปุ่มเพื่อรีโหลดหลังเปลี่ยนวัน
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView, isAdmin, loading]);

  const handleLogout = async () => {
    await logout();
    router.replace(UNAUTHENTICATED_PATH);
  };

  const filteredAuditLogs = useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (auditStatusFilter !== "ALL" && getAuditStatus(log) !== auditStatusFilter) {
        return false;
      }
      if (!normalized) {
        return true;
      }
      return getAuditSearchText(log).includes(normalized);
    });
  }, [auditLogs, auditStatusFilter, searchQuery]);

  const auditPagination = useListPagination(filteredAuditLogs, `${activeView}:${auditStatusFilter}:${searchQuery}`, {
    reservedHeightMobile: 540, reservedHeightDesktop: 420,
    estimatedRowHeightMobile: 136, estimatedRowHeightDesktop: 88,
    minRowsMobile: 4, minRowsDesktop: 5, maxRowsDesktop: 10,
  });

  const { users: staffPreview, error: staffPreviewError, refresh: refreshStaffPreview } =
    useAdminRoster<StaffUser>(!loading && isAdmin && activeView === "dashboard", {
      directory: "staff", search: "", status: "ALL",
    }, 1, 4);

  const securityRedFlagLogs = useMemo(
    () => dashboardAuditLogs.filter((log) => isSecurityRedFlagAction(log.action)),
    [dashboardAuditLogs]
  );

  const abnormalEventsCount = securityRedFlagLogs.length;

  const latestCriticalSecurityLog = useMemo(() => {
    const cutoff = Date.now() - SECURITY_CRITICAL_WINDOW_MS;
    return (
      securityRedFlagLogs.find(
        (log) =>
          isCriticalSecurityRedFlag(log.action) &&
          new Date(log.createdAt).getTime() >= cutoff
      ) ?? null
    );
  }, [securityRedFlagLogs]);

  const quickStats = useMemo(
    () => [
      {
        title: "นักศึกษาทั้งหมด",
        value: rosterSummary.students.toLocaleString(),
        icon: Users,
        tone: "blue" as const,
      },
      {
        title: "บัญชีผู้ใช้งานที่เปิดใช้",
        value: rosterSummary.activeAccounts.toLocaleString(),
        icon: Activity,
        tone: "emerald" as const,
      },
      {
        title: "เหตุการณ์ความปลอดภัย",
        value: abnormalEventsCount.toLocaleString(),
        icon: ShieldAlert,
        tone: "rose" as const,
      },
      {
        title: "สถานะระบบ",
        value: systemOnline ? "ปกติ" : "มีปัญหา",
        icon: Server,
        tone: "slate" as const,
      },
    ],
    [abnormalEventsCount, rosterSummary, systemOnline]
  );

  const latestAuditLogs = securityRedFlagLogs.slice(0, 4);

  const [criticalPopupOpen, setCriticalPopupOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const ackRaw = window.localStorage.getItem(SECURITY_CRITICAL_ACK_STORAGE_KEY);
    const ackTimestampMs = ackRaw ? Number.parseInt(ackRaw, 10) : null;
    const decision = shouldShowCriticalSecurityPopup({
      logs: securityRedFlagLogs,
      ackTimestampMs: Number.isFinite(ackTimestampMs) ? ackTimestampMs : null,
    });
    setCriticalPopupOpen(decision.show);
  }, [securityRedFlagLogs]);

  const acknowledgeCriticalSecurity = () => {
    if (latestCriticalSecurityLog && typeof window !== "undefined") {
      window.localStorage.setItem(
        SECURITY_CRITICAL_ACK_STORAGE_KEY,
        String(new Date(latestCriticalSecurityLog.createdAt).getTime())
      );
    }
    setCriticalPopupOpen(false);
  };

  if (loading) {
    return <PageLoader />;
  }

  if (!user || !hasRole(user, "ADMIN")) {
    return null;
  }

  return (
    <AdminShell
      activeNav={activeView}
      headerSearch={{
        value: searchQuery,
        onChange: setSearchQuery,
        placeholder:
          activeView === "audit"
            ? "ค้นหา Log, ผู้ใช้งาน, หรือ IP..."
            : "ค้นหา Log, ผู้ใช้งาน, หรือรหัสประจำตัว...",
      }}
      onLogout={handleLogout}
      title="แดชบอร์ดผู้ดูแลระบบ"
    >
      <ConfirmDialog
        open={criticalPopupOpen}
        tone="danger"
        title="พบเหตุการณ์ความปลอดภัยวิกฤต"
        description={
          latestCriticalSecurityLog
            ? `${getAuditActionLabel(latestCriticalSecurityLog)} — ตรวจบันทึกระบบและเซสชันที่เกี่ยวข้องทันที`
            : "พบเหตุการณ์ความปลอดภัยที่ต้องตรวจสอบ"
        }
        confirmLabel="ไปดูบันทึกระบบ"
        cancelLabel="รับทราบ"
        onCancel={acknowledgeCriticalSecurity}
        onConfirm={() => {
          acknowledgeCriticalSecurity();
          router.replace("/admin?view=audit");
        }}
      />

      {activeView === "dashboard" && serverError ? <InlineAlert className="mb-6 rounded-2xl p-4">{serverError}</InlineAlert> : null}

      {activeView === "dashboard" && !initialDashboardReady ? (
        <InlineLoader variant="dashboard" label="กำลังโหลดแดชบอร์ดผู้ดูแลระบบ" />
      ) : (
        <>
          {activeView === "dashboard" && loadingData && <LoadingStatus />}
          {activeView === "dashboard" && staffPreviewError && (
            <InlineAlert className="p-4">
              {staffPreviewError} <button type="button" className="font-semibold underline" onClick={refreshStaffPreview}>ลองใหม่</button>
            </InlineAlert>
          )}
          {activeView === "dashboard" && (
            <DashboardView
              activeStudentsCount={rosterSummary.activeStudents}
              formatThaiDateTime={formatThaiDateTime}
              getAuditActionLabel={getAuditActionLabel}
              getAuditActorName={getAuditActorName}
              getSecurityAlertBadge={getSecurityAlertBadge}
              getAuditTargetLabel={getAuditTargetLabel}
              latestAuditLogs={latestAuditLogs}
              quickStats={quickStats}
              roleBadgeMap={roleBadgeMap}
              roleLabelMap={roleLabelMap}
              staffCount={rosterSummary.staff}
              staffPreview={staffPreview}
              systemHealth={systemHealth}
            />
          )}
          {activeView === "audit" && (
            <AuditLogView
              auditCurrentPage={auditPagination.currentPage}
              auditEndItemIndex={auditPagination.rangeEnd}
              auditError={auditError}
              auditFromDate={auditFromDate}
              auditLoading={auditLoading}
              showAuditPreview={auditLoading && requestedAuditQuery !== loadedAuditQuery}
              auditStartItemIndex={auditPagination.rangeStart}
              auditStatusFilter={auditStatusFilter}
              auditToDate={auditToDate}
              canGoNextAudit={auditPagination.canGoNext}
              canGoPrevAudit={auditPagination.canGoPrev}
              filteredAuditLogs={filteredAuditLogs}
              formatThaiDate={formatThaiDate}
              formatThaiTime={formatThaiTime}
              getAuditActionLabel={getAuditActionLabel}
              getAuditActorName={getAuditActorName}
              getAuditIpLabel={getAuditIpLabel}
              getAuditLogRef={getAuditLogRef}
              getAuditStatus={getAuditStatus}
              getAuditStatusClassName={getAuditDisplayStatusClassName}
              getAuditStatusLabel={getAuditStatusLabel}
              getAuditTargetLabel={getAuditTargetLabel}
              getAuditTargetReference={getAuditTargetReference}
              getResolvedAuditActionDetail={getResolvedAuditActionDetail}
              onAuditFromDateChange={setAuditFromDate}
              onAuditStatusFilterChange={setAuditStatusFilter}
              onAuditToDateChange={setAuditToDate}
              onExport={exportAuditLogsCsv}
              onNextPage={() => auditPagination.setCurrentPage(auditPagination.currentPage + 1)}
              onPrevPage={() => auditPagination.setCurrentPage(auditPagination.currentPage - 1)}
              onReloadAudit={() => {
                void loadAuditLogs();
              }}
              onSearchQueryChange={setSearchQuery}
              paginatedAuditLogs={auditPagination.pageItems}
              roleLabelMap={roleLabelMap}
              searchQuery={searchQuery}
            />
          )}
          {activeView === "reports" && (
            <ReportsView
              error={reportsError}
              loading={reportsLoading}
              onOpenAudit={() => router.push("/admin?view=audit")}
              summary={reportsSummary}
            />
          )}
          {activeView === "settings" && <SettingsView />}
          {activeView === "profile" && <AccountProfileSettings />}
        </>
      )}
    </AdminShell>
  );
}

export default function AdminDashboardPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <AdminDashboardContent />
    </Suspense>
  );
}

